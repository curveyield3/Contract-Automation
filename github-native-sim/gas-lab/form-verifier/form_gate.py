"""Form-only validation. Never open, fetch or evaluate a submitted evidence reference."""
import argparse
import hashlib
import json
import re
from pathlib import Path

import check_completion as approved

VERSION = "curveyield-gas-lab-form/v1"
STEP_LABELS = json.loads(Path(__file__).with_name("step_labels.json").read_text(encoding="utf-8"))
MAX_BYTES = 4 * 1024 * 1024
LIMIT_ROWS = 35_000
MAX_PAIR_WORK = 8_000_000
EXPECTED = {"steps":list,"units":list,"families":list,"coverage":list,"candidates":list,
            "tests":list,"combinations":list,"winner_candidate_ids":list,"functions":list,
            "flows":list,"bytecode":list,"runtime_totals":dict,"deliverables":dict}

class ParseFailure(ValueError):
    pass

def pairs(items):
    out={}
    for k,v in items:
        if k in out:
            raise ParseFailure("JSON contains a duplicate object key")
        out[k]=v
    return out

def reject_constant(_):
    raise ParseFailure("Use standard JSON numeric values")

def receipt(status, issues, raw=None):
    return {"schema":VERSION,"status":status,"validation":"FORM_PARAMETERS_ONLY",
            "evidence_reviewed":False,"audit_completion_certified":False,
            "input_sha256":hashlib.sha256(raw).hexdigest() if raw is not None else None,
            "input_bytes":len(raw) if raw is not None else None,
            "issues":issues}

def issue(field, action, reason=None):
    return {"field":field,"reason":reason or "The submission does not meet this field’s approved parameters.", "next_action":action, "action":action}

def preflight(p):
    missing=[]
    def add(f,a):missing.append(issue(f,a))
    if p.get("verdict") not in ("COMPLETE_WITH_WINNER","COMPLETE_NO_PROVEN_WINNER"):
        add("verdict","Choose an approved completed-form verdict.")
    if type(p.get("threshold_gas")) is not int or p["threshold_gas"]!=100:
        add("threshold_gas","Enter the integer 100.")
    for k,t in EXPECTED.items():
        if type(p.get(k)) is not t:
            add(k,"Supply this section with the approved JSON type.")
    if isinstance(p.get("steps"),list):
        by_id = {}
        invalid = False
        for s in p["steps"]:
            if not isinstance(s,dict) or not isinstance(s.get("id"),str) or s["id"] not in approved.STEPS:
                invalid=True
                continue
            by_id.setdefault(s["id"],[]).append(s)
        if invalid:
            add("steps","Use only the approved step IDs S01 through S37.")
        for k in sorted(approved.STEPS):
            ls=by_id.get(k,[])
            label=STEP_LABELS[k]
            if len(ls)!=1:
                missing.append(issue("steps."+k,f"Complete this step and add its status, observation and reference: {label}" if not ls else "Keep one row and remove the duplicates.", "Step is missing." if not ls else "Step is duplicated."))
            else:
                row=ls[0]
                if row.get("status")!="PASS":
                    missing.append(issue("steps."+k+".status",f"Finish this step and submit PASS only after completion: {label}","Status is not PASS."))
                if not approved.label(row.get("observed")):
                    missing.append(issue("steps."+k+".observed",f"Record the observed result for this step: {label}","Observed result is blank or not text."))
                if not approved.refs(row):
                    missing.append(issue("steps."+k+".evidence",f"Add at least one reference for this step: {label}","Evidence references are missing or not a nonempty list of text."))
    if isinstance(p.get("deliverables"),dict):
        for k in sorted(approved.DELIVERABLES):
            if not approved.label(p["deliverables"].get(k)):
                missing.append(issue("deliverables."+k,"Add the reference in this field before resubmitting.","The required deliverable reference is missing or blank."))
    return missing

def canonical_issue(exc):
    # Canonical exceptions may quote submitted IDs. Never pass them through to public receipts.
    m=str(exc)
    known=(
        ("duplicated","ledgers","Remove the duplicate row in the identified ledger."),
        ("missing ID","ledgers","Supply one unique nonblank ID per row."),
        ("scope unit","units","Give every scope row a valid type, label and evidence reference."),
        ("flow scope","units","Include contract, function and flow scope rows."),
        ("discovery family","families","Provide the exact approved discovery families."),
        ("scope pair","coverage","Use a unique valid unit and family for every coverage row."),
        ("intersections","coverage","Fill every declared unit and cost-family intersection."),
        ("candidate link","coverage","Resolve every coverage candidate ID and keep statuses consistent."),
        ("Unmapped candidate","candidates","Link every candidate to the discovery grid."),
        ("final measurements","functions/flows/bytecode","Fill every required before/after measurement."),
        ("final delta","functions/flows/bytecode","Use baseline minus candidate for reported savings."),
        ("final rows","functions/flows/bytecode","Match one measurement to every corresponding scope row."),
        ("runtime_totals","runtime_totals","Reconcile the runtime totals to the component rows."),
        ("write gas","functions","Use FORK_MINED for write gas."),
        ("flow gas","flows","Use FORK_MINED for flow gas."),
        ("invalid tested IDs","tests.candidate_ids","Use a nonempty list of known, unique candidate IDs."),
        ("test evidence","tests.evidence","Provide an outcome and a nonempty evidence reference list."),
        ("invalid test type","tests.kind","Use isolated, combination, or final."),
        ("execution state","tests.status","Use MEASURED or FAILED_ATTEMPT."),
        ("gas pair","tests.before_gas/after_gas","Provide both gas measurements as nonnegative integers."),
        ("disposition proof","candidates","Provide a nonblank reason and a nonempty evidence reference list."),
        ("test references","ledgers.test_ids","Reference only known unique test IDs in the relevant candidate or combination row."),
        ("unrelated test","candidates.test_ids","Link only tests that actually list this candidate ID."),
        ("ledger omits attempt","candidates.test_ids","Add the missing test ID to the candidate row."),
        ("canonical candidate","candidates.canonical_id","For DUPLICATE, link directly to a different non-duplicate candidate."),
        ("unresolved candidate","candidates.status","Use an approved final disposition for each candidate."),
        ("unknown method","functions.method","Choose FORK_MINED, READ_ESTIMATE or ONCHAIN_VIEW_HARNESS."),
        ("unknown mutability","units.mutability","Specify read or write in every function scope row."),
        ("inspection proof","coverage","Provide the observation, evidence list and candidate-ID list for each cell."),
        ("unresolved discovery","coverage.status","Use CANDIDATES, NO_OPPORTUNITY or NOT_APPLICABLE."),
        ("invalid skip bound","candidates","Below-threshold dispositions require a nonnegative integer below 100 and a bound scope."),
        ("isolated","tests/candidates","Use isolated measured tests for TESTED candidates."),
        ("combination","combinations","Reconcile the combination ledger, measured tests and final decision."),
        ("winner","combinations","Provide exactly one consistent winner/no-winner decision and any required final replay."),
    )
    for needle,f,action in known:
        if needle in m:
            return issue(f,action,"The approved form rule for this section failed.")
    prefix=m.partition(":")[0]
    if prefix in EXPECTED:
        return issue(prefix,"Correct blank, duplicate, unrecognized or inconsistent rows in this section.","The section failed a required row or cross-reference check.")
    return issue("ledgers","Check allowed statuses, threshold bounds, unique IDs, measurements and cross-references against the approved schema.")

def inspect(raw):
    if len(raw)>MAX_BYTES:
        return receipt("INPUT_ERROR",[issue("input","Use a form JSON file no larger than 4 MiB.")])
    try:
        p=json.loads(raw.decode("utf-8"),object_pairs_hook=pairs,parse_constant=reject_constant)
    except (UnicodeError,ValueError,RecursionError) as e:
        message=str(e) if isinstance(e,ParseFailure) else "Provide valid UTF-8 JSON with a single top-level object."
        return receipt("INPUT_ERROR",[issue("input",message)],raw)
    if not isinstance(p,dict):
        return receipt("INPUT_ERROR",[issue("input","Provide one JSON object.")],raw)
    rows={k:len(p[k]) for k in EXPECTED if isinstance(p.get(k),list)}
    if sum(rows.values())>LIMIT_ROWS or rows.get("candidates",0)*rows.get("tests",0)>MAX_PAIR_WORK:
        return receipt("INPUT_ERROR",[issue("input","This packet exceeds the validation work limit. Submit one contract packet at a time.")],raw)
    missing=preflight(p)
    if missing:
        return receipt("FORM_INCOMPLETE",missing,raw)
    try:
        approved.validate(p)
    except (ValueError,TypeError,AttributeError,KeyError,RecursionError) as e:
        return receipt("FORM_INCOMPLETE",[canonical_issue(e)],raw)
    r=receipt("FORM_COMPLETE",[],raw)
    r["counts"]={k:len(p[k]) for k in ("steps","units","coverage","candidates","tests","combinations","functions","flows","bytecode","deliverables")}
    return r

def write(out, result):
    out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")

def run(source, out, provenance=None):
    try:
        with source.open("rb") as f:
            result=inspect(f.read(MAX_BYTES+1))
    except OSError:
        result=receipt("INPUT_ERROR",[issue("input","Form bytes were not available.")])
    if provenance is not None:
        result["submission"]=provenance
    write(out,result)
    return {"FORM_COMPLETE":0,"FORM_INCOMPLETE":2,"INPUT_ERROR":3}[result["status"]]

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("form",type=Path)
    cli.add_argument("receipt",type=Path)
    cli.add_argument("--provenance",type=Path)
    a=cli.parse_args()
    identity=json.loads(a.provenance.read_bytes()) if a.provenance else None
    raise SystemExit(run(a.form,a.receipt,identity))

if __name__=="__main__":
    main()
