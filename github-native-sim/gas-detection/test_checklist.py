import copy
import unittest
from detect import validate_checklist, register, validate
from pathlib import Path
import tempfile
import json

class Tests(unittest.TestCase):
    def setUp(self):
        self.src={"complete_scanner_coverage":True,"signals":[{"id":"A"},{"id":"B"}]}
        self.rows={"rows":[{"id":"A","decision":"BENCHMARK","affected_paths":["f()"],
            "proof":"repeated loads in trace","evidence":["trace-1"],"cases":["variant-a/f"]},
            {"id":"B","decision":"BELOW_THRESHOLD","affected_paths":["g()"],"proof":"bounded cost",
            "max_savings_gas":99,"evidence":["reviewed opcode cost"],"cases":["all states"]}]}
        self.receipts={"variant-a/f":{"signal_ids":["A"],"method":"FORK_MINED",
            "run_url":"https://github.com/curveyield3/Contract-Automation/actions/runs/1",
            "artifact_sha256":"a"*64,"operation":"f","case":"small"}}
    def test_valid(self):
        self.assertEqual(validate_checklist(self.src,self.rows,self.receipts)["signals"],2)
    def test_no_shortcuts(self):
        for label in ("partial", "missing", "duplicate", "unmapped", "hundred", "unknown",
                      "missing_receipt", "wrong_signal", "static_estimate", "cyclic"):
            with self.subTest(label=label):
                s,r,m=copy.deepcopy((self.src,self.rows,self.receipts))
                if label=="partial": s["complete_scanner_coverage"]=False
                if label=="missing": r["rows"].pop()
                if label=="duplicate": r["rows"][1]["id"]="A"
                if label=="unmapped": r["rows"][0]["affected_paths"]=[]
                if label=="hundred": r["rows"][1]["max_savings_gas"]=100
                if label=="unknown": r["rows"][0]["decision"]="OPEN"
                if label=="missing_receipt": m={}
                if label=="wrong_signal": m["variant-a/f"]["signal_ids"]=["B"]
                if label=="static_estimate": m["variant-a/f"]["method"]="COMPILER_ESTIMATE"
                if label=="cyclic":
                    for row,other in zip(r["rows"],["B","A"]):
                        row.update(decision="DUPLICATE",primary=other)
                with self.assertRaises(ValueError):
                    validate_checklist(s,r,m)
    def test_signal_kept_and_repeat_deduplicated(self):
        with tempfile.TemporaryDirectory() as d:
            w=Path(d)
            results={"slither":[("costly-loop","a",[("X.sol",4)]),
                 ("costly-loop","a",[("X.sol",4)]),("costly-loop","b",[("Outside.sol",5)])]}
            a,b=register(results,w,["X.sol"],"x")
            self.assertEqual((len(a),len(b)),(1,1))
            self.assertEqual(a[0]["default"],"MUST_TEST_UNLESS_PROVEN_EXCLUSION")
    def test_requests(self):
        q=json.loads(Path(__file__).with_name("fixture.json").read_text())
        validate(q)
        for path in ("../outside.sol","a/../Foo.sol","-foo.sol","/file.sol"):
            r=copy.deepcopy(q)
            r["sources"][path]=""
            with self.assertRaises(ValueError):
                validate(r)

if __name__=="__main__":
    unittest.main()
