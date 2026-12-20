import copy
import unittest
from detect import validate_checklist, register, validate
from pathlib import Path
import tempfile
import json
import zipfile
import hashlib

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
    def test_raw_artifact_rejects_invented_gas(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            artifact=root/"evidence.zip"
            v=self.receipts["variant-a/f"]
            s={"baseline":"1"*64,"candidate":"2"*64}
            target="0x"+"3"*40
            rows=[{"fork":{"chain_id":1,"hash":"0x"+"4"*64,"number":23000000}},
                  {"identity":{"source_sha256":s}}]
            for arm,gas in [("baseline",100030),("candidate",100001)]:
                receipt={"to":target,"status":"0x1","gasUsed":hex(gas),"transactionHash":arm}
                rows.append({"case":"small","arm":arm,"row":{"op":"f","function":"f()",
                    "gas":gas,"method":"FORK_MINED","expect":"success","receipt":receipt,"receipt_id":arm}})
            with zipfile.ZipFile(artifact,"w") as z:
                z.writestr("status.json",json.dumps({"status":"MEASURED_SHARD"}))
                z.writestr("observations.jsonl","\n".join(map(json.dumps,rows)))
            v.update(artifact_path=artifact.name,artifact_sha256=hashlib.sha256(artifact.read_bytes()).hexdigest(),
                baseline_source_sha256=s["baseline"],candidate_source_sha256=s["candidate"],
                function="f()",target=target,fork_block=23000000,fork_hash="0x"+"4"*64,
                baseline_gas=100030,candidate_gas=100001)
            self.assertEqual(validate_checklist(self.src,self.rows,self.receipts,root)["signals"],2)
            v["candidate_gas"]=99999
            with self.assertRaisesRegex(ValueError,"Claimed gas differs"):
                validate_checklist(self.src,self.rows,self.receipts,root)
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
