"""Structural lint for a Gas Lab optimization report. Never authenticates evidence."""
import argparse
import json
from pathlib import Path

STEPS = {f"S{i:02}" for i in range(1, 38)}
FAMILIES = {"CALL", "STORAGE", "LOGIC", "SYSTEM", "DATA", "LAYOUT", "COMPILER", "TRACE"}
COMPLETE = {"COMPLETE_WITH_WINNER", "COMPLETE_NO_PROVEN_WINNER"}
DELIVERABLES = {
    "report", "baseline_run", "final_run", "final_source", "source_digest",
    "patch_or_unchanged_proof", "all_candidates", "all_tests", "combination_report",
    "per_function_gas", "per_flow_gas", "bytecode_totals", "preservation_receipt",
    "final_detection_receipt", "search_evidence_plan", "independent_search_review", "manual_exploration_receipt",
}

def require(ok, message):
    if not ok:
        raise ValueError(message)

def label(x):
    return isinstance(x, str) and bool(x.strip())

def refs(row):
    x = row.get("evidence")
    return isinstance(x, list) and bool(x) and all(label(y) for y in x)

def count(x):
    return type(x) is int and x >= 0

def ids(values):
    return isinstance(values, list) and all(label(x) for x in values) and len(values) == len(set(values))

def indexed(packet, key, nonempty=True):
    rows = packet.get(key)
    require(isinstance(rows, list) and (rows or not nonempty), f"{key}: missing rows")
    result = {}
    for row in rows:
        require(isinstance(row, dict) and label(row.get("id")), f"{key}: missing ID")
        ident = row["id"]
        require(ident not in result, f"{key}: duplicated {ident}")
        result[ident] = row
    return result

def validate(packet):
    require(isinstance(packet, dict), "JSON object required")
    verdict = packet.get("verdict")
    require(verdict in COMPLETE, "Not a completed report; do not claim completion")
    require(type(packet.get("threshold_gas")) is int and packet["threshold_gas"] == 100, "Threshold must be 100")
    steps = indexed(packet, "steps")
    require(set(steps) == STEPS, "Require exactly S01–S37")
    for k, row in steps.items():
        require(row.get("status") == "PASS" and refs(row) and label(row.get("observed")), f"{k}: missing proof or PASS")

    units = indexed(packet, "units")
    function_units, contract_units, flow_units = set(), set(), set()
    for k, row in units.items():
        kind = row.get("kind")
        require(kind in {"contract", "function", "flow", "path"} and refs(row) and label(row.get("label")), f"{k}: invalid scope unit")
        if kind == "function": function_units.add(k)
        if kind == "contract": contract_units.add(k)
        if kind == "flow": flow_units.add(k)
    require(function_units and contract_units and flow_units, "Require contract, function, and flow scope")
    require(ids(packet.get("families")) and set(packet["families"]) == FAMILIES, "Missing or extra discovery family")
    coverage = packet.get("coverage")
    require(isinstance(coverage, list), "Missing discovery grid")
    seen, linked = set(), set()
    candidates = indexed(packet, "candidates", nonempty=False)
    for row in coverage:
        require(isinstance(row, dict), "Invalid discovery grid row")
        pair = (row.get("unit_id"), row.get("family"))
        require(pair[0] in units and pair[1] in FAMILIES and pair not in seen, f"Duplicate or invalid scope pair {pair}")
        seen.add(pair)
        state = row.get("status")
        cids = row.get("candidate_ids")
        require(refs(row) and label(row.get("observed")) and ids(cids), f"{pair}: missing inspection proof")
        require(state in {"CANDIDATES", "NO_OPPORTUNITY", "NOT_APPLICABLE"}, f"{pair}: unresolved discovery")
        require(bool(cids) == (state == "CANDIDATES") and set(cids) <= set(candidates), f"{pair}: incorrect candidate links")
        linked.update(cids)
    require(seen == {(u, f) for u in units for f in FAMILIES}, "Discovery grid omits unit/family intersections")
    require(linked == set(candidates), "Unmapped candidate in ledger")

    tests = indexed(packet, "tests", nonempty=False)
    for k, row in tests.items():
        members = row.get("candidate_ids")
        require(ids(members) and members and set(members) <= set(candidates), f"{k}: invalid tested IDs")
        require(refs(row) and label(row.get("outcome")), f"{k}: missing test evidence")
        require(row.get("kind") in {"isolated", "combination", "final"}, f"{k}: invalid test type")
        if row["kind"] == "isolated":
            require(len(members) == 1, f"{k}: cannot use a combined outcome as an isolated result")
        measured = row.get("status")
        require(measured in {"MEASURED", "FAILED_ATTEMPT"}, f"{k}: invalid execution state")
        if measured == "MEASURED":
            require(all(count(row.get(field)) for field in ("before_gas", "after_gas")), f"{k}: missing gas pair")

    for k,row in candidates.items():
        state=row.get("status")
        require(refs(row) and label(row.get("reason")), f"{k}: missing disposition proof")
        test_ids=row.get("test_ids")
        require(ids(test_ids) and set(test_ids) <= set(tests), f"{k}: invalid test references")
        for test in test_ids:
            require(k in tests[test]["candidate_ids"], f"{k}: unrelated test reference")
        for t, tr in tests.items():
            if k in tr["candidate_ids"]:
                require(t in test_ids, f"{k}: ledger omits attempt {t}")
        if state == "TESTED":
            require(any(tests[t]["status"] == "MEASURED" and tests[t]["kind"] == "isolated" for t in test_ids), f"{k}: no isolated measured result")
        elif state == "BOUNDED_BELOW_100":
            upper=row.get("max_savings_gas")
            require(count(upper) and upper<100 and label(row.get("bound_scope")), f"{k}: invalid skip bound")
        elif state == "DUPLICATE":
            target=row.get("canonical_id")
            require(target in candidates and target!=k and candidates[target].get("status")!="DUPLICATE", f"{k}: resolve directly to a canonical candidate")
        else:
            require(state in {"PROVEN_NO_OP", "OUT_OF_SCOPE_PARITY"}, f"{k}: unresolved candidate")

    combinations=indexed(packet,"combinations")
    winners=packet.get("winner_candidate_ids")
    require(ids(winners) and set(winners)<=set(candidates), "Invalid winner member IDs")
    require(all(candidates[k]["status"]=="TESTED" for k in winners), "Winner includes unmeasured member")
    final_rows=0
    for k,row in combinations.items():
        state=row.get("status")
        require(refs(row) and label(row.get("scope")) and label(row.get("reason")), f"{k}: missing combination closure")
        members=row.get("candidate_ids")
        require(ids(members) and set(members)<=set(candidates), f"{k}: invalid combination members")
        refs_test=row.get("test_ids")
        require(ids(refs_test) and set(refs_test)<=set(tests), f"{k}: invalid combination test references")
        require(state in {"TESTED","EXCLUDED_WITH_PROOF","WINNER","NO_WINNER"}, f"{k}: open combination")
        if state in {"TESTED","WINNER"}:
            require(bool(members) and any(set(tests[t]["candidate_ids"])==set(members) and tests[t]["status"]=="MEASURED" for t in refs_test), f"{k}: missing matched measured combination")
        if state=="WINNER":
            final_rows+=1
            require(verdict=="COMPLETE_WITH_WINNER" and set(members)==set(winners) and any(tests[t]["kind"]=="final" and tests[t]["status"]=="MEASURED" and set(tests[t]["candidate_ids"])==set(winners) for t in refs_test), f"{k}: missing final winner re-run")
        if state=="NO_WINNER":
            final_rows+=1
            require(verdict=="COMPLETE_NO_PROVEN_WINNER" and not winners and not members, f"{k}: contradicts winner verdict")
    require(final_rows==1, "Require a single final decision in combination ledger")

    for key,scope in (("functions",function_units),("flows",flow_units),("bytecode",contract_units)):
        result=indexed(packet,key)
        require(set(result)==scope, f"{key}: missing or extra final rows")
        for k,row in result.items():
            require(refs(row), f"{k}: missing final measurement evidence")
            require(all(count(row.get(x)) for x in ("before","after")), f"{k}: final measurements missing")
            require(type(row.get("savings")) is int and row["savings"]==row["before"]-row["after"], f"{k}: inconsistent final delta")
            if key=="functions":
                require(row.get("method") in {"FORK_MINED","READ_ESTIMATE","ONCHAIN_VIEW_HARNESS"}, f"{k}: unknown method")
                require(units[k].get("mutability") in {"read","write"}, f"{k}: unknown mutability")
                if units[k]["mutability"]=="write":
                    require(row["method"]=="FORK_MINED", f"{k}: write gas must be a mined fork receipt")
            if key=="flows":
                require(row.get("method")=="FORK_MINED", f"{k}: flow gas must use mined fork receipts")

    totals=packet.get("runtime_totals")
    require(isinstance(totals, dict), "Missing runtime totals")
    for key in ("before","after","savings"):
        require(type(totals.get(key)) is int and totals[key]==sum(row[key] for row in packet["bytecode"]), f"runtime_totals: {key} does not reconcile")
    d=packet.get("deliverables")
    require(isinstance(d,dict) and all(label(d.get(k)) for k in DELIVERABLES), "Missing final deliverable/evidence reference")
    return "STRUCTURAL_COMPLETENESS_ONLY: evidence references and ledgers present; underlying claims not verified"

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("index",type=Path)
    a=p.parse_args()
    try:
        print(validate(json.loads(a.index.read_text(encoding="utf-8"))))
    except (OSError, ValueError, TypeError) as exc:
        p.exit(1,f"{exc}\n")

if __name__=="__main__":
    main()

