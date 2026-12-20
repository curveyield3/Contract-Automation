import copy
import json
import tempfile
import unittest
from pathlib import Path

import form_gate
import intake

FAMILIES = ["CALL","STORAGE","LOGIC","SYSTEM","DATA","LAYOUT","COMPILER","TRACE"]
KEYS = ["report","baseline_run","final_run","final_source","source_digest",
    "patch_or_unchanged_proof","all_candidates","all_tests","combination_report",
    "per_function_gas","per_flow_gas","bytecode_totals","preservation_receipt",
    "final_detection_receipt","search_evidence_plan","independent_search_review","manual_exploration_receipt"]

def sample():
    # This is synthetic form data, not proof of work. No actual evidence files or hosts exist.
    r = ["fixture-not-an-evidence-assertion"]
    ids = ["locker", "deposit", "deposit-flow"]
    return {
        "verdict":"COMPLETE_NO_PROVEN_WINNER","threshold_gas":100,
        "steps":[dict(id=f"S{i:02d}",status="PASS",evidence=r,observed="fixture") for i in range(1,38)],
        "units":[dict(id=i,kind=k,label=i,evidence=r,mutability="write") for k,i in zip(["contract","function","flow"],ids)],
        "families":FAMILIES[:],
        "coverage":[dict(unit_id=i,family=k,evidence=r,observed="fixture",status="NO_OPPORTUNITY",candidate_ids=[]) for i in ids for k in FAMILIES],
        "candidates":[],"tests":[],"combinations":[dict(id="none",status="NO_WINNER",scope="fixture",reason="fixture",evidence=r,candidate_ids=[],test_ids=[])],
        "winner_candidate_ids":[],"functions":[dict(id="deposit",before=2,after=2,savings=0,evidence=r,method="FORK_MINED")],
        "flows":[dict(id="deposit-flow",before=2,after=2,savings=0,evidence=r,method="FORK_MINED")],
        "bytecode":[dict(id="locker",before=2,after=2,savings=0,evidence=r)],
        "runtime_totals":dict(before=2,after=2,savings=0),
        "deliverables":{i:"fixture" for i in KEYS},
    }

class FormTest(unittest.TestCase):
    def check(self, packet):
        return form_gate.inspect(json.dumps(packet).encode())

    def test_complete_structure_does_not_assert_evidence(self):
        r = self.check(sample())
        self.assertEqual(r["status"],"FORM_COMPLETE")
        self.assertFalse(r["evidence_reviewed"])

    def test_passes_without_reading_prose_or_resolving_any_reference(self):
        s = sample()
        s["steps"][0]["observed"] = "This sentence is not factual proof and will not be evaluated."
        s["steps"][0]["evidence"] = ["https://example.invalid/nonexistent"]
        self.assertEqual(self.check(s)["status"], "FORM_COMPLETE")

    def test_missing_steps_and_deliverables_are_returned_together(self):
        s = sample()
        s["steps"].pop()
        del s["deliverables"]["final_source"]
        r = self.check(s)
        self.assertEqual(r["status"],"FORM_INCOMPLETE")
        self.assertIn("steps.S37", str(r["issues"]))
        self.assertIn("deliverables.final_source", str(r["issues"]))
        step=next(x for x in r["issues"] if x["field"]=="steps.S37")
        self.assertIn("Deliver final contract and review packet", step["next_action"])

    def test_whitespace_required_text_is_rejected(self):
        s=sample();s["steps"][1]["observed"]=" \t "
        self.assertEqual(self.check(s)["status"],"FORM_INCOMPLETE")

    def test_a_blocked_step_cannot_pass_completion(self):
        s=sample();s["steps"][4]["status"]="BLOCKED"
        self.assertEqual(self.check(s)["status"],"FORM_INCOMPLETE")

    def test_duplicate_step_rejected(self):
        s=sample();s["steps"].append(copy.deepcopy(s["steps"][0]))
        self.assertEqual(self.check(s)["status"],"FORM_INCOMPLETE")

    def test_threshold_must_be_exact_integer(self):
        for x in (99, True, "100", 100.0):
            with self.subTest(x=x):
                s=sample();s["threshold_gas"]=x
                self.assertEqual(self.check(s)["status"],"FORM_INCOMPLETE")

    def test_missing_grid_and_bad_arithmetic(self):
        for k in ("coverage","functions","flows","bytecode","runtime_totals","combinations"):
            with self.subTest(k=k):
                s=sample();del s[k]
                self.assertEqual(self.check(s)["status"],"FORM_INCOMPLETE")
        s=sample();s["functions"][0]["savings"]=9
        self.assertEqual(self.check(s)["status"],"FORM_INCOMPLETE")

    def test_reject_bad_values_and_unknown_status(self):
        for field in ("verdict","units","coverage","candidates","tests","combinations","functions","flows","bytecode","deliverables"):
            for v in ({},[[]],None):
                with self.subTest(field=field,value=v):
                    s=sample();s[field]=v
                    self.assertEqual(self.check(s)["status"],"FORM_INCOMPLETE")

    def test_invalid_json_and_duplicate_keys_fail_closed(self):
        for data in (b"{", b'{"x": 1, "x": 2}',b'{"threshold_gas": NaN}',b"\xff"):
            self.assertEqual(form_gate.inspect(data)["status"],"INPUT_ERROR")

    def test_resource_cap_and_no_user_input_echo(self):
        self.assertEqual(form_gate.inspect(b' '* (form_gate.MAX_BYTES+1))["status"],"INPUT_ERROR")
        s=sample();s["units"][0]["id"]="DO_NOT_ECHO_THIS_USER_VALUE"
        self.assertNotIn("DO_NOT_ECHO_THIS_USER_VALUE",json.dumps(self.check(s)))

    def test_cli_uses_immutable_input_hash_and_nonzero_for_incomplete(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);f=p/"form.json";out=p/"receipt.json"
            f.write_text(json.dumps(sample()))
            self.assertEqual(form_gate.run(f,out),0)
            r=json.loads(out.read_text())
            self.assertRegex(r["input_sha256"],r"^[0-9a-f]{64}$")
            f.write_text("{}")
            self.assertEqual(form_gate.run(f,out),2)
            self.assertFalse(json.loads(out.read_text())["evidence_reviewed"])

class IntakeTest(unittest.TestCase):
    def test_command_must_pin_exact_head(self):
        head="a"*40
        self.assertEqual(intake.command("/gas-lab form "+head,head),head)
        for x in ("/gas-lab form "+"b"*40,"/gas-lab form "+head+"\necho", "/gas-lab run "+head):
            with self.assertRaises(intake.Rejected): intake.command(x,head)

    def test_path_must_be_single_approved_form(self):
        good="github-native-sim/gas-lab/forms/demo-1/completion-index.json"
        self.assertEqual(intake.changed_form([{"filename":good,"status":"added"}]),good)
        for bad in ([{"filename":good,"status":"renamed"}],
            [{"filename":"../completion-index.json","status":"added"}],
            [{"filename":good,"status":"added"},{"filename":"other","status":"added"}]):
            with self.assertRaises(intake.Rejected): intake.changed_form(bad)

    def test_inbox_identity_rejects_fork_and_outsider(self):
        repo="curveyield3/Contract-Automation";sha="b"*40
        ev={"comment":{"body":"/gas-lab form "+sha,"author_association":"MEMBER"},"issue":{"pull_request":{},"number":2}}
        pr={"state":"open","base":{"ref":"main","repo":{"full_name":repo}},"head":{"sha":sha,"repo":{"full_name":repo}}}
        self.assertEqual(intake.admission(ev,pr,repo),sha)
        other=copy.deepcopy(pr);other["head"]["repo"]["full_name"]="other/Contract-Automation"
        with self.assertRaises(intake.Rejected): intake.admission(ev,other,repo)
        ev["comment"]["author_association"]="NONE"
        with self.assertRaises(intake.Rejected): intake.admission(ev,pr,repo)

if __name__=="__main__":
    unittest.main()
