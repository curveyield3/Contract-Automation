"""Owner-authorized bytecode replay on Anvil only. JSON is data, not code for the host."""
import csv
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

HEX = re.compile(r"0x(?:[0-9a-fA-F]{2})*")
ADDR = re.compile(r"0x[0-9a-fA-F]{40}")
BLOCK = re.compile(r"0x[0-9a-fA-F]{64}")
SHA = re.compile(r"[0-9a-f]{64}")
LABEL = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.:/(),\[\]-]{0,159}")
FORKS = {"paris","shanghai","cancun","prague","osaka"}
DEFAULT_GAS = 12_000_000

class RpcError(Exception):
    def __init__(self, method, code, data=None):
        self.data = data
        super().__init__(f"{method}: RPC error {code}")

def need(value, message):
    if not value:
        raise ValueError(message)

def match(pat, value):
    return isinstance(value, str) and pat.fullmatch(value)

def size(raw):
    return (len(raw) - 2) // 2

def digest(raw):
    return hashlib.sha256(bytes.fromhex(raw[2:])).hexdigest()

def validate(q):
    need(q.get("schema") == "curveyield-gas-lab/v1" and type(q.get("chain_id")) is int and q["chain_id"] == 1, "Expected Ethereum mainnet v1 request")
    need(type(q.get("block")) is int and q["block"] > 0 and match(BLOCK,q.get("block_hash")), "Pinned block or hash missing")
    need(q.get("hardfork") in FORKS, "Explicit supported fork required")
    need(isinstance(q.get("variants"),dict) and set(q["variants"]) == {"baseline","candidate"}, "Expected two variants")
    for arm, v in q["variants"].items():
        need(match(SHA, v.get("source_sha256")), "Source digest missing")
        installs = v.get("runtime_overrides",{})
        need(isinstance(installs,dict) and len(installs)<=12, "Invalid runtime overrides")
        need(arm=="candidate" or not installs, "Baseline must be actual fork state or constructor deployment")
        for address, blob in installs.items():
            need(match(ADDR,address) and match(HEX,blob) and 0<size(blob)<=65_536, "Invalid override")
            need(address.lower() in q.get("live_code_sha256",{}), "Every override must bind original live bytecode")
    need(isinstance(q.get("live_code_sha256"),dict) and len(q["live_code_sha256"])<=20, "Invalid contract bindings")
    for address, fingerprint in q["live_code_sha256"].items():
        need(match(ADDR,address) and address.lower()==address and match(SHA,fingerprint), "Live binding must use lowercase address and SHA-256")
    cases=q.get("cases")
    need(isinstance(cases,list) and 0<len(cases)<=12, "Expected 1–12 cases per shard")
    seen=set()
    for case in cases:
        ident=case.get("id")
        need(match(LABEL,ident) and ident not in seen, "Invalid/duplicate case ID")
        seen.add(ident)
        steps=case.get("steps")
        need(isinstance(steps,list) and 0<len(steps)<=12, "Expected 1–12 operations per case")
        names=set()
        for t in steps:
            need(match(LABEL,t.get("id")) and t["id"] not in names and match(LABEL,t.get("function")), "Operation ID or signature missing")
            names.add(t["id"])
            need(t.get("kind") in {"write","read","deploy"} and t.get("payer") in {"user","keeper","setup","none"}, "Bad operation/payer")
            need(match(ADDR,t.get("from")), "An explicit sandbox caller is required")
            need(match(ADDR,t.get("to")) if t["kind"]!="deploy" else t.get("to") is None, "Bad call/deploy target")
            need(t["kind"]!="read" or t["payer"]=="none", "Read estimates are not paid")
            need(t["kind"]=="read" or t["payer"]!="none", "Mined operations need payer label")
            need(type(t.get("gas",DEFAULT_GAS)) is int and 21_000<=t.get("gas",DEFAULT_GAS)<=DEFAULT_GAS, "Bad gas limit")
            need(type(t.get("advance_seconds",1)) is int and 1<=t.get("advance_seconds",1)<=31_536_000, "Invalid deterministic time advance")
            need(type(t.get("value",0)) is int and 0<=t.get("value",0)<2**256, "Bad call value")
            for k in ("baseline","candidate"):
                data=t.get(k+"_data",t.get("data"))
                need(match(HEX,data) and size(data)<=131_072, "Bad operation calldata/initcode")
            if t["kind"] != "deploy":
                need(t.get("baseline_data",t.get("data")) == t.get("candidate_data",t.get("data")), "Call calldata must match both arms")
            need(t.get("expect") in {"success","revert"}, "Missing expected status")
            if t["kind"]=="read" or t["expect"]=="revert":
                need(match(HEX,t.get("output")), "Expected return/revert bytes required")
            for side in ("before","after"):
                checks=t.get(side,[])
                need(isinstance(checks,list) and len(checks)<=8, "Invalid state probes")
                need(t["kind"]=="read" or len(checks)>0, "Mined cases need explicit before and after observations")
                for probe in checks:
                    need(match(LABEL,probe.get("id")) and match(ADDR,probe.get("address")), "Bad probe ID/address")
                    need(probe.get("kind") in {"balance","call","storage"}, "Bad probe")
                    if probe["kind"]=="storage":
                        need(match(BLOCK,probe.get("slot")), "Bad storage slot")
                    if probe["kind"]=="call":
                        need(match(HEX,probe.get("data")) and size(probe["data"])<=4096, "Bad probe calldata")
            need(t["kind"]!="deploy" or t["expect"]!="success" or match(ADDR,t.get("expect_created")), "Bind successful CREATE address")
    return q

def rpc(url, method, args):
    payload=json.dumps({"jsonrpc":"2.0","id":1,"method":method,"params":args}).encode()
    req=urllib.request.Request(url,data=payload,headers={"Content-Type":"application/json"})
    try:
        with urllib.request.urlopen(req,timeout=9) as r:
            d=json.loads(r.read(4_000_000))
    except urllib.error.HTTPError as e:
        raise RpcError(method, e.code) from None
    except (OSError,ValueError):
        raise RpcError(method,"transport/decode") from None
    if "error" in d:
        err=d["error"]
        raise RpcError(method,err.get("code","unknown"),err.get("data"))
    if "result" not in d:
        raise RpcError(method,"missing result")
    return d["result"]

def pinned(call, number, block_hash):
    need(int(call("eth_chainId",[]),16)==1,"Wrong RPC chain ID")
    block=call("eth_getBlockByNumber",[hex(number),False])
    need(block and block["hash"].lower()==block_hash.lower(),"Fork block hash mismatch")

def observations(call, probes):
    out={}
    for p in probes:
        addr=p["address"]
        if p["kind"]=="call":
            v=call("eth_call",[{"to":addr,"data":p["data"]},"latest"])
        elif p["kind"]=="balance":
            v=call("eth_getBalance",[addr,"latest"])
        else:
            v=call("eth_getStorageAt",[addr,p["slot"],"latest"])
        need(p["id"] not in out,"Duplicate balance/slot observation")
        if "equals" in p:
            need(isinstance(p["equals"],str) and v.lower()==p["equals"].lower(),"State probe did not match expected value")
        out[p["id"]]=v
    return out

def dry_call(call, tx, t):
    try:
        result=call("eth_call",[tx,"latest"])
    except RpcError as e:
        if t["expect"]!="revert" or not isinstance(e.data,str):
            raise
        need(e.data.lower()==t["output"].lower(),"Revert bytes differ")
        return e.data.lower()
    need(t["expect"]=="success","Expected revert but call succeeded")
    if t["kind"]=="read":
        need(result.lower()==t["output"].lower(),"Read return bytes differ")
    return result.lower()

def run_op(call, t, arm, base_fee):
    data=t.get(arm+"_data",t.get("data"))
    tx={"from":t["from"],"value":hex(t.get("value",0)),"gas":hex(t.get("gas",DEFAULT_GAS)),"data":data}
    if t["kind"]!="deploy":
        tx["to"]=t["to"]
    tx["gasPrice"]=hex(base_fee+1_000_000_000)
    before=observations(call,t.get("before",[]))
    output=dry_call(call,tx,t)
    row={"op":t["id"],"function":t["function"],"kind":t["kind"],"payer":t["payer"],"before":before,"output":output,"expect":t["expect"]}
    if t["kind"]=="read":
        row.update(method="READ_ESTIMATE" if t["expect"]=="success" else "REVERT_READ_NO_GAS",
                   gas=int(call("eth_estimateGas",[tx]),16) if t["expect"]=="success" else None)
    else:
        call("anvil_impersonateAccount",[t["from"]])
        latest=call("eth_getBlockByNumber",["latest",False])
        scheduled=int(latest["timestamp"],16)+t.get("advance_seconds",1)
        call("evm_setNextBlockTimestamp",[scheduled])
        call("anvil_setNextBlockBaseFeePerGas",[hex(base_fee)])
        txhash=call("eth_sendTransaction",[tx])
        for _ in range(15):
            receipt=call("eth_getTransactionReceipt",[txhash])
            if receipt is not None:break
            time.sleep(0.12)
        need(receipt is not None,"Mined receipt missing")
        need((int(receipt["status"],16)==1)==(t["expect"]=="success"),"Mined status differs")
        code=receipt.get("contractAddress")
        mined=call("eth_getBlockByNumber",[receipt["blockNumber"],False])
        need(int(mined["timestamp"],16)==scheduled,"Mined timestamp differs")
        row["mined_timestamp"]=scheduled
        row.update(method="FORK_MINED",gas=int(receipt["gasUsed"],16),receipt=receipt,receipt_id=txhash,
                   logs=[{k:l[k] for k in ("address","topics","data")} for l in receipt["logs"]])
        if t["kind"]=="deploy" and t["expect"]=="success":
            need(code and code.lower()==t["expect_created"].lower(),"CREATE address differs")
            raw=call("eth_getCode",[code,"latest"])
            row.update(initcode_bytes=size(data),runtime_bytes=size(raw),runtime_sha256=digest(raw))
        call("anvil_stopImpersonatingAccount",[t["from"]])
    row["after"]=observations(call,t.get("after",[]))
    return row

def compare(call, q, emit):
    total=[]
    base_fee=int(call("eth_getBlockByNumber",["latest",False]).get("baseFeePerGas","0x0"),16)
    live={}
    for addr, fingerprint in q["live_code_sha256"].items():
        code=call("eth_getCode",[addr,"latest"])
        need(size(code)>0 and digest(code)==fingerprint,"Live baseline runtime SHA-256 differs")
        live[addr]=size(code)
    needed={addr.lower() for addr in q["variants"]["candidate"].get("runtime_overrides",{})}
    need(needed<=set(live),"Live runtime missing")
    emit({"identity":{"live_runtime_bytes":live,"source_sha256":{k:v["source_sha256"] for k,v in q["variants"].items()},
                      "candidate_override_runtime_bytes":{a:size(b) for a,b in q["variants"]["candidate"].get("runtime_overrides",{}).items()}}})
    for case in q["cases"]:
        observed={}
        for arm, variant in q["variants"].items():
            checkpoint=call("evm_snapshot",[])
            try:
                for address, code in variant.get("runtime_overrides",{}).items():
                    call("anvil_setCode",[address,code])
                    need(call("eth_getCode",[address,"latest"]).lower()==code.lower(),"Candidate runtime not installed exactly")
                rows=[]
                for step in case["steps"]:
                    print(f"{case['id']} {arm} {step['id']}",flush=True)
                    row=run_op(call,step,arm,base_fee)
                    emit({"case":case["id"],"arm":arm,"row":row})
                    rows.append(row)
                observed[arm]=rows
            finally:
                need(call("evm_revert",[checkpoint]) is True,"Snapshot restore failed")
        for a,b in zip(observed["baseline"],observed["candidate"]):
            for field in ("before","after","logs","mined_timestamp"):
                need(a.get(field)==b.get(field),f"{case['id']} {a['op']}: changed {field}")
            if a["kind"] != "deploy" or a["expect"] == "revert":
                need(a["output"]==b["output"],f"{case['id']} {a['op']}: changed return or error bytes")
            total.append({"case":case["id"],"operation":a["op"],"function":a["function"],"payer":a["payer"],
                          "kind":a["kind"],"expect":a["expect"],"method":a["method"],"baseline_gas":a["gas"],"candidate_gas":b["gas"],
                          "gas_saved":None if a["gas"] is None else a["gas"]-b["gas"],
                          "baseline_runtime_bytes":a.get("runtime_bytes"),"candidate_runtime_bytes":b.get("runtime_bytes")})
    return total

def run(path, directory):
    start=time.monotonic()
    directory.mkdir(parents=True,exist_ok=True)
    def status(state,reason):
        (directory/"status.json").write_text(json.dumps({"status":state,"reason":reason,"elapsed_seconds":round(time.monotonic()-start,3)},indent=2)+"\n")
    def emit(row):
        with (directory/"observations.jsonl").open("a") as a:
            a.write(json.dumps(row,separators=(",",":"))+"\n")
    proc=None
    try:
        q=validate(json.loads(path.read_text()))
        url=os.environ["ARCHIVE_RPC"]
        need(bool(url),"RPC_ETHEREUM archive secret is unavailable")
        pinned(lambda m,p:rpc(url,m,p),q["block"],q["block_hash"])
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        exe=shutil.which("anvil")
        need(bool(exe),"Pinned Anvil binary missing")
        proc=subprocess.Popen([exe,"--host","127.0.0.1","--port",str(port),"--chain-id","1",
             "--hardfork",q["hardfork"],"--fork-url",url,"--fork-block-number",str(q["block"]), "--silent"],
             stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        call=lambda m,p:rpc(f"http://127.0.0.1:{port}",m,p)
        for _ in range(20):
            need(proc.poll() is None,"Anvil exited during startup; verify supported hardfork and archive input")
            try:
                pinned(call,q["block"],q["block_hash"])
            except RpcError:
                time.sleep(0.25)
            else:break
        else:raise ValueError("Local Anvil did not become ready")
        emit({"fork":{"chain_id":1,"number":q["block"],"hash":q["block_hash"],"hardfork":q["hardfork"],
                    "client":call("web3_clientVersion",[]),"assertions":"declared fixtures only"}})
        rows=compare(call,q,emit)
        with (directory/"comparisons.csv").open("w",newline="") as stream:
            w=csv.DictWriter(stream,fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
        summaries={}
        for row in rows:
            if row["method"]!="FORK_MINED":
                continue
            key=f'{row["payer"]}:{row["expect"]}'
            group=summaries.setdefault(row["case"],{}).setdefault(key,{"baseline_gas":0,"candidate_gas":0,"gas_saved":0,"receipts_per_arm":0})
            for k in ("baseline_gas","candidate_gas","gas_saved"):
                group[k]+=row[k]
            group["receipts_per_arm"]+=1
        (directory/"payer-totals.json").write_text(json.dumps(summaries,indent=2)+"\n")
        status("MEASURED_SHARD","Pinned fork ran both arms; declared outcomes matched. Coverage and preservation proof still required.")
        return 0
    except (ValueError,TypeError,KeyError,AttributeError,OSError,RpcError) as e:
        # Avoid logging endpoint strings, submitted data, or uncaught tracebacks.
        reason=str(e) if isinstance(e,(RpcError,ValueError)) and not isinstance(e,json.JSONDecodeError) else type(e).__name__
        status("BLOCKED_OR_MISMATCH",reason if "://" not in reason else type(e).__name__)
        print(f"Gas Lab stopped: {type(e).__name__}; check status.json",flush=True)
        return 1
    finally:
        if proc:
            proc.terminate()
            try:proc.wait(timeout=3)
            except subprocess.TimeoutExpired:proc.kill()

if __name__ == "__main__":
    raise SystemExit(run(Path(sys.argv[1]),Path(sys.argv[2])))
