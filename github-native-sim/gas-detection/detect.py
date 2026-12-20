#!/usr/bin/env python3
"""Solidity gas signals; neither a security scan nor a gas benchmark."""
import concurrent.futures
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tempfile
import time
import zipfile

ROOT = Path(__file__).resolve().parent
RULES = {
    "slither": "cache-array-length costly-loop constable-states immutable-states unused-state dead-code",
    "solhint": "gas-calldata-parameters gas-custom-errors gas-increment-by-one gas-indexed-events gas-length-in-loops gas-multitoken1155 gas-named-return-values gas-small-strings gas-strict-inequalities gas-struct-packing",
    "wake": "unused-function unused-contract",
}
LOOPS = {"cache-array-length", "costly-loop", "gas-length-in-loops", "gas-increment-by-one"}
API = {"gas-indexed-events", "gas-multitoken1155"}
ERROR_TEXT = {"gas-custom-errors", "gas-small-strings"}
H = r"[0-9a-f]{64}"
SIGNIFICANCE = 100

def require(condition, error):
    if not condition:
        raise ValueError(error)

def digest(b):
    return hashlib.sha256(b).hexdigest()

def write(path, value):
    path.write_text(json.dumps(value, sort_keys=True, indent=2) + "\n")

def run_command(args, cwd, raw, name, seconds=45, data=None, env=None):
    start = time.monotonic()
    with (raw / (name + ".stdout")).open("wb") as stdout, (raw / (name + ".stderr")).open("wb") as stderr:
        try:
            code = subprocess.run(args, cwd=cwd, input=data, stdout=stdout, stderr=stderr,
                                  timeout=seconds, check=False, env=env).returncode
        except subprocess.TimeoutExpired:
            code = 124
        except OSError as e:
            stderr.write(str(e).encode())
            code = 127
    write(raw / (name + ".exec.json"), {"command": args, "exit_code": code,
          "elapsed_seconds": round(time.monotonic() - start, 3), "budget_seconds": seconds})
    return code

def read_request():
    sha, name = os.getenv("SOURCE_COMMIT", ""), os.getenv("REQUEST_NAME", "")
    if not (sha or name):
        return (ROOT / "fixture.json").read_bytes(), os.getenv("GITHUB_SHA", "local-fixture"), True
    require(re.fullmatch(r"[0-9a-f]{40}", sha), "Supply an immutable 40-character source commit")
    require(re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", name), "Supply only a request slug")
    subprocess.run(["git", "fetch", "--no-tags", "--depth=1", "origin", sha],
                   check=True, timeout=12, stdout=subprocess.DEVNULL)
    path = "github-native-sim/gas-detection/requests/" + name + ".json"
    obj = sha + ":" + path
    require(int(subprocess.check_output(["git","cat-file","-s",obj], timeout=4)) <= 900000,
            "Request exceeds 900 KB")
    return subprocess.check_output(["git", "show", obj], timeout=5), sha, False

def valid_path(p):
    return (isinstance(p, str) and re.fullmatch(r"[A-Za-z0-9_@./-]{5,250}", p)
            and p.endswith(".sol") and not p.startswith(("/", "-", "."))
            and all(x not in ("", ".", "..") for x in p.split("/")))

def validate(q):
    require(set(q) <= {"schema","compiler","evm","optimizer","runs","via_ir","scope","sources","remappings"}
            and q["schema"] == "curveyield-gas-detection/v1","Unsupported request schema or field")
    require(re.fullmatch(r"0\.8\.[0-9]{1,2}", q["compiler"]),"Expected a pinned Solidity 0.8.x version")
    require(q["evm"] in {"paris","shanghai","cancun","prague"}, "Unsupported EVM target")
    require(type(q["optimizer"]) == type(q["via_ir"]) == bool and
            type(q["runs"]) == int and 0 <= q["runs"] <= 1000000,"Invalid compiler settings")
    require(0 < len(q["sources"]) <= 96 and all(valid_path(p) and isinstance(x,str)
            for p,x in q["sources"].items()),"Only safe .sol source keys are accepted (1–96)")
    require(0 < len(q["scope"]) <= 8 and len(set(q["scope"])) == len(q["scope"])
            and all(p in q["sources"] for p in q["scope"]),"Scope must name 1–8 distinct source files")
    require(len(q.get("remappings", [])) <= 24 and all(
        re.fullmatch(r"[@A-Za-z0-9_./-]+/=[@A-Za-z0-9_./-]+/", x) and
        all(part not in (".","..") for part in x.replace("=", "/").split("/")) and
        not x.startswith(("/", "-")) and "=/" not in x for x in q.get("remappings", [])
    ), "Unsupported remapping; use relative package/=relative/path/")

def initialize(out, work, q):
    for path, code in sorted(q["sources"].items()):
        target = work / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(code)
    (work / "solhint.json").write_text(json.dumps(
        {"rules": {rule:"warn" for rule in RULES["solhint"].split()}}))
    compiler = {"language":"Solidity","sources":{p:{"content":s} for p,s in q["sources"].items()},
        "settings":{"optimizer":{"enabled":q["optimizer"],"runs":q["runs"]},"evmVersion":q["evm"],
                    "viaIR":q["via_ir"],"remappings":q.get("remappings",[]),
                    "outputSelection":{"*":{"*":["abi","evm.methodIdentifiers","evm.deployedBytecode","storageLayout"]}}}}
    write(out / "compiler-input.json", compiler)
    os.environ["SOLC_VERSION"] = q["compiler"]
    code=run_command(["solc","--version"],work,out,"solc-cache-probe",4)
    if code != 0 or ("Version: "+q["compiler"]+"+") not in (out/"solc-cache-probe.stdout").read_text():
        require(run_command(["solc-select","install",q["compiler"]],work,out,"solc-install",22) == 0,
                "Pinned compiler installation failed; inspect solc-install.stderr")
    require(run_command(["solc","--version"],work,out,"solc-version",5) == 0 and
            ("Version: "+q["compiler"]+"+") in (out/"solc-version.stdout").read_text(),
            "Compiler version does not match the request")
    require(run_command(["solc","--standard-json"],work,out,"solc",24,(out/"compiler-input.json").read_bytes()) == 0,
            "Solidity compilation command failed")
    result = json.loads((out / "solc.stdout").read_text())
    require(not any(x.get("severity") == "error" for x in result.get("errors", []))
            and result.get("contracts"),"Solidity compilation failed; inspect solc.stdout")
    require(all(p in result["contracts"] for p in q["scope"]), "Compiled artifacts do not cover all scoped sources")
    write(out/"compiled-scope.json", {
        path: {name: {"runtime_bytes":len(code["evm"]["deployedBytecode"]["object"])//2,
          "runtime_object_sha256":digest(code["evm"]["deployedBytecode"]["object"].encode()),
          "link_references":code["evm"]["deployedBytecode"]["linkReferences"],
          "immutable_references":code["evm"]["deployedBytecode"]["immutableReferences"],
          "selectors":code["evm"]["methodIdentifiers"]} for name,code in result["contracts"][path].items()}
        for path in q["scope"]})

def find_detectors(tool, out, work, q):
    # Artifact is the raw source of truth; a missing or invalid report is not "zero".
    if tool == "slither":
        flags = ["--evm-version",q["evm"], "--optimize-runs",str(q["runs"])]
        if q["optimizer"]:
            flags += ["--optimize"]
        if q["via_ir"]:
            flags += ["--via-ir"]
        def scan(pair):
            i,p = pair
            name = "slither-" + str(i)
            report = out / (name + ".json")
            args = ["slither",p,"--compile-force-framework","solc","--detect",RULES[tool].replace(" ",","),
                    "--show-ignored-findings","--fail-none","--json",str(report),"--solc-args"," ".join(flags)]
            if q.get("remappings"):
                args += ["--solc-remaps", " ".join(q["remappings"])]
            require(run_command(args,work,out,name,24)==0, f"{name}: exit/timeout")
            r=json.loads(report.read_text())
            require(r.get("success") is True and isinstance(r["results"],dict),f"{name}: invalid JSON")
            findings=r["results"].get("detectors",[])
            require(isinstance(findings,list),f"{name}: invalid detector output")
            return [(x["check"],x["description"],[(e["source_mapping"]["filename_absolute"],
                      min(e["source_mapping"].get("lines") or [0])) for e in x["elements"]])
                    for x in findings]
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            return [r for rows in ex.map(scan,enumerate(q["scope"])) for r in rows]
    if tool == "solhint":
        args=["solhint","--disc","-c","solhint.json","-f","json","--max-warnings","100000",*q["scope"]]
        require(run_command(args,work,out,tool,22)==0,"Solhint exit/timeout; inspect stdout/stderr")
        r=json.loads((out/"solhint.stdout").read_text())
        require(isinstance(r,list) and not any(x.get("severity") == "Error" or x.get("fatal") for x in r),
                "Solhint did not parse sources successfully")
        return [(x["ruleId"],x["message"],[(x["filePath"],x["line"])]) for x in r if "ruleId" in x]
    args=["wake","detect","--export","sarif","--no-artifacts","--ignore-disable-overrides",
          "--no-exclude-known-contracts","--target-version",q["compiler"],"--evm-version",q["evm"],
          "--optimizer-enabled" if q["optimizer"] else "--no-optimizer-enabled","--optimizer-runs",str(q["runs"]),
          "--via-ir" if q["via_ir"] else "--no-via-ir"]
    for remap in q.get("remappings",[]):
        args += ["--remapping",remap]
    for rule in RULES[tool].split():
        args += ["--only",rule]
    require(run_command(args+["all"],work,out,tool,37,env={**os.environ,"GITHUB_WORKSPACE":str(work)}) in {0,3},"Wake exit/timeout; inspect Wake stdout/stderr")
    report=work/"wake-detections.sarif"
    (out/"wake.sarif").write_bytes(report.read_bytes())
    r=json.loads(report.read_text())
    require(r.get("version")=="2.1.0" and r.get("runs"),"Invalid Wake SARIF")
    findings=[]
    for run in r["runs"]:
        rules=run["tool"]["driver"].get("rules",[])
        active={d["id"] for component in [run["tool"]["driver"],*run["tool"].get("extensions",[])]
                for d in component.get("rules",[])}
        require(set(RULES[tool].split()) <= active,"Wake report does not declare the requested rules")
        for x in run.get("results",[]):
            rule=x.get("ruleId") or x.get("rule",{}).get("id")
            if rule is None:
                rule=rules[x["ruleIndex"]]["id"]
            locs=[y["physicalLocation"] for y in x.get("locations",[]) if "physicalLocation" in y]
            findings.append((rule,x["message"]["text"],[(y["artifactLocation"]["uri"],
                             y["region"]["startLine"]) for y in locs]))
    return findings

def register(results, work, scope, input_hash):
    signals={}
    dropped=[]
    for tool, rows in sorted(results.items()):
        for rule,message,locs in rows:
            require(rule in RULES[tool].split(),f"Unexpected active rule {tool}:{rule}")
            locs=sorted(set(((work / p).resolve().relative_to(work).as_posix(),n)
                            for p,n in locs if (work / p).resolve().is_relative_to(work)))
            hits=[(p,n) for p,n in locs if p in scope and isinstance(n,int) and n > 0]
            if not hits:
                if any(n > 0 for _,n in locs):
                    dropped.append({"tool":tool,"rule":rule,"locations":locs,"reason":"Outside explicit source scope"})
                    continue
                raise ValueError(f"{tool}:{rule} has no usable source anchor")
            key=(tool,rule,tuple(hits))
            if key in signals:
                if message not in signals[key]["messages"]:
                    signals[key]["messages"].append(message)
                continue
            reason=("Repeated work; prove trip bounds at observed and maximum sizes." if rule in LOOPS else
                    "Event/token semantics are protected; benchmark only a behavior-preserving candidate." if rule in API else
                    "Diagnostic wording may change; preserve failure condition and atomic rollback. Test rejection and runtime bytes." if rule in ERROR_TEXT else
                    "No quantitative bound from static output; identify affected paths from compiler/trace evidence.")
            cid="GD-"+digest(json.dumps([input_hash,key],sort_keys=True).encode())[:18]
            signals[key]={"id":cid,"tool":tool,"rule":rule,"locations":hits,"messages":[message],"triage_hint":reason,
                          "default":"MUST_TEST_UNLESS_PROVEN_EXCLUSION"}
    return sorted(signals.values(),key=lambda x:x["id"]),dropped

def run(out):
    report={"status":"BLOCKED","tools":{},"workflow_commit":os.getenv("GITHUB_SHA","local")}
    write(out/"status.json",report)
    failure=None
    try:
        data,commit,fixture=read_request()
        q=json.loads(data)
        validate(q)
        report.update(source_commit=commit,request_sha256=digest(data),fixture=fixture)
        (out/"request.json").write_bytes(data)
        write(out/"status.json",report)
        with tempfile.TemporaryDirectory(prefix="gasdet-") as d:
            work=Path(d)
            initialize(out,work,q)
            results={}
            with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
                tasks={ex.submit(find_detectors,t,out,work,q):t for t in RULES}
                for future in concurrent.futures.as_completed(tasks):
                    tool=tasks[future]
                    try:
                        results[tool]=future.result()
                        report["tools"][tool]={"status":"COMPLETE","raw_findings":len(results[tool]),
                            "rules":RULES[tool].split()}
                    except Exception as e:
                        report["tools"][tool]={"status":"BLOCKED","reason":str(e)}
                    write(out/"status.json",report)
            signals,excluded=register(results,work,q["scope"],report["request_sha256"])
            write(out/"candidate-register.json",{"schema":"curveyield-gas-detection-candidates/v1",
                        "source_commit":commit,"request_sha256":report["request_sha256"],
                        "threshold_gas":SIGNIFICANCE,"complete_scanner_coverage":len(results)==len(RULES),
                        "signals":signals,"out_of_scope":excluded})
            write(out/"triage-template.json",{"rows":[{"id":x["id"],"decision":"OPEN","affected_paths":[],
                "proof":"","evidence":[],"cases":[]} for x in signals]})
            report["candidate_count"]=len(signals)
            require(len(results)==len(RULES),"At least one detector did not finish; partial register retained")
            if fixture:
                require(set(RULES)=={s["tool"] for s in signals},"Fixture expected an anchored signal from each tool")
            report["status"]="DETECTED_NOT_BENCHMARKED"
    except Exception as e:
        failure=str(e)
        report["reason"]=failure
    write(out/"status.json",report)
    print(json.dumps(report))
    return 1 if failure else 0


def verify_measurement(v, index_root, cache):
    """Reconcile a cited candidate test with its archived paired fork artifact."""
    path=(index_root/v["artifact_path"]).resolve()
    require(path.is_relative_to(index_root) and path.is_file() and path.stat().st_size<=20_000_000,
            "Missing or out-of-bounds fork artifact")
    if path not in cache:
        raw=path.read_bytes()
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            names=z.namelist()
            require(len(names)==len(set(names)) and sum(x.file_size for x in z.infolist())<=25_000_000,
                    "Duplicate or oversized fork artifact")
            status=json.loads(z.read("status.json"))
            require(status["status"]=="MEASURED_SHARD","Fork artifact did not complete measurement")
            lines=[json.loads(x) for x in z.read("observations.jsonl").splitlines()]
            cache[path]=(digest(raw),lines)
    sha,lines=cache[path]
    require(sha==v["artifact_sha256"],"Fork artifact SHA-256 mismatch")
    forks=[x["fork"] for x in lines if "fork" in x]
    require(len(forks)==1 and forks[0]["chain_id"]==1 and forks[0]["hash"]==v["fork_hash"]
            and forks[0]["number"]==v["fork_block"],"Fork block/hash differs")
    identity=[x["identity"]["source_sha256"] for x in lines if "identity" in x]
    sources={k:v[k+"_source_sha256"] for k in ("baseline","candidate")}
    require(len(identity)==1 and identity[0]==sources and sources["baseline"]!=sources["candidate"]
            and all(re.fullmatch(H,x) for x in sources.values()),"Per-experiment source binding differs")
    arms=[x for x in lines if x.get("case")==v["case"] and x.get("row",{}).get("op")==v["operation"]]
    require(len(arms)==2 and {x["arm"] for x in arms}=={"baseline","candidate"},"Paired raw arms missing or duplicate")
    paired={x["arm"]:x["row"] for x in arms}
    for arm,row in paired.items():
        require(row["method"]==v["method"] and row["function"]==v["function"] and
                type(row["gas"]) is int and row["gas"]>=0 and row["expect"]=="success",
                "Wrong method, function or measurement status")
        if v["method"]=="FORK_MINED":
            receipt=row["receipt"]
            require(receipt["to"].lower()==v["target"].lower() and int(receipt["status"],16)==1
                    and int(receipt["gasUsed"],16)==row["gas"] and receipt["transactionHash"]==row["receipt_id"],
                    "Receipt target, status, identity or gas mismatch")
        else:
            require("receipt" not in row,"Read estimate cannot be represented as a mined receipt")
    a,b=paired["baseline"],paired["candidate"]
    require(all(a.get(field)==b.get(field) for field in ("before","after","output","logs","payer","mined_timestamp")),
            "Paired raw observations differ")
    require([a["gas"],b["gas"]]==[v["baseline_gas"],v["candidate_gas"]],"Claimed gas differs from raw arms")

def validate_checklist(source, dispositions, receipts, index_root=None):
    """Structural admission; authentic receipts and mathematical bounds need review."""
    require(source["complete_scanner_coverage"] is True, "Incomplete detector coverage")
    cache={}
    ids={x["id"] for x in source["signals"]}
    rows=dispositions["rows"]
    require(len(rows)==len(ids) and {x["id"] for x in rows}==ids,
            "Missing, duplicated or invented detection disposition")
    for r in rows:
        tag=r["id"]
        require(r.get("affected_paths") and isinstance(r.get("proof"),str) and r["proof"].strip(),
                f"{tag}: map impacted paths and explain the decision")
        ev=r.get("evidence") or []
        require(all(isinstance(x,str) and x.strip() for x in ev),f"{tag}: invalid evidence reference")
        decision=r["decision"]
        if decision=="BENCHMARK":
            require(ev and r.get("cases"),f"{tag}: missing baseline trace or required case IDs")
            declared=set(r["cases"])
            require(len(declared)==len(r["cases"]),f"{tag}: duplicated case")
            for ident in declared:
                v=receipts.get(ident,{})
                require(tag in v.get("signal_ids",[]) and v.get("method") in {"FORK_MINED","READ_ESTIMATE"}
                        and re.fullmatch(H,v.get("artifact_sha256","")) and v.get("run_url","").startswith(
                            "https://github.com/curveyield3/Contract-Automation/actions/runs/")
                        and v.get("operation") and v.get("case"),f"{tag}: missing matching fork measurement {ident}")
                if index_root is not None:
                    verify_measurement(v,index_root,cache)
        elif decision=="BELOW_THRESHOLD":
            bound=r.get("max_savings_gas")
            require(ev and type(bound) is int and 0 <= bound < SIGNIFICANCE
                    and r.get("cases"),f"{tag}: upper bound must be 0–99 with case/workload proof")
        elif decision in {"IDENTICAL_RUNTIME","PROTECTED_BEHAVIOR","DUPLICATE"}:
            require(ev, f"{tag}: missing reference supporting exclusion")
            if decision=="DUPLICATE":
                others={x["id"]:x for x in rows}
                primary=others.get(r.get("primary"),{})
                require(primary.get("id")!=tag and primary.get("decision") in {
                    "BENCHMARK","BELOW_THRESHOLD","IDENTICAL_RUNTIME","PROTECTED_BEHAVIOR"},
                    f"{tag}: duplicate does not resolve to a real tested or proven primary")
        else:
            raise ValueError(f"{tag}: unresolved; unknown savings require testing")
    return {"result":"ARTIFACT_BYTES_RECONCILED_REVIEW_COVERAGE_AND_PROVENANCE" if index_root else "CHECKLIST_SHAPE_PASSED_REVIEW_RAW_PROOF","signals":len(ids)}

if __name__=="__main__":
    if len(sys.argv)==3 and sys.argv[1]=="run":
        out=Path(sys.argv[2]).resolve()
        out.mkdir(parents=True,exist_ok=True)
        sys.exit(run(out))
    if len(sys.argv)==5 and sys.argv[1]=="check":
        try:
            print(json.dumps(validate_checklist(*(json.loads(Path(p).read_text()) for p in sys.argv[2:]), index_root=Path(sys.argv[4]).resolve().parent)))
        except (ValueError,KeyError,TypeError,OSError,zipfile.BadZipFile) as e:
            sys.exit(f"BLOCKED: {e}")
    else:
        sys.exit("Use: detect.py run OUTPUT or detect.py check REGISTER TRIAGE FORK-INDEX")
