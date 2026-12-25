import importlib.util, json, tempfile, unittest
from pathlib import Path
import report

H='a'*64; T='0x'+'b'*64

def fixture():
    return {'schema':report.SCHEMA,'run':{'purpose':'ORDINARY_AUTHORIZED_FUNCTIONAL_QA','environment':'LOCAL_FIXTURE','chain_id':1,'origin_run_id':'fixture','origin_attempt':1,'source':{'archive_sha256':H,'build_identity':'fixture-build','compiler_profile':'fixture compiler'}},'contracts':[{'id':'vault','address':'0x'+'1'*40,'runtime_bytes':1200}],'inventory':[{'contract':'vault','signature':'deposit(uint256)','eligible':True},{'contract':'vault','signature':'balanceOf(address)','eligible':True},{'contract':'vault','signature':'withdraw(uint256)','eligible':True},{'contract':'vault','signature':'owner()','eligible':False,'reason':'outside declared test scenario'}],'operations':[{'id':'op1','sequence':1,'kind':'transaction','contract':'vault','signature':'deposit(uint256)','actor_role':'user','inputs':[{'type':'uint256','value':'100','unit':'base units'}],'expected':{'outcome':'success'},'observed':{'outcome':'success','tx_hash':T,'receipt_status':1,'gas_used':'12345','events':[{'event':'Deposit'}]},'before':{'assets':'0'},'after':{'assets':'100'},'checks':[{'label':'asset delta','expected':'100','observed':'100'}]}, {'id':'op2','sequence':2,'kind':'read','contract':'vault','signature':'balanceOf(address)','actor_role':'user','inputs':[{'type':'address','value':'0x'+'1'*40}],'expected':{'outcome':'success','return':'100'},'observed':{'outcome':'success','return':'100'},'checks':[]}, {'id':'op3','sequence':3,'kind':'preflight','contract':'vault','signature':'withdraw(uint256)','actor_role':'user','inputs':[{'type':'uint256','value':'101'}],'expected':{'outcome':'revert','error':'InsufficientBalance'},'observed':{'outcome':'revert','error':'InsufficientBalance'},'checks':[]}]}

def encode(x): return json.dumps(x).encode()
class ReportTests(unittest.TestCase):
    def test_ordinary_functional_results(self):
        f=fixture();r=report.run_report(encode(f));self.assertEqual(r['counts'],{'SUCCESS':2,'EXPECTED_REJECTION':1,'UNEXPECTED_FAILURE':0,'INCOMPLETE':0,'NOT_EXECUTED':0});self.assertEqual(r['coverage']['tested_eligible_functions'],3);self.assertEqual(r['coverage']['eligible_functions'],3);self.assertEqual(r['operations'][0]['before']['assets'],'0');self.assertEqual(r['operations'][1]['observed']['return'],'100')
    def test_unexpected_return_and_missing_reads(self):
        f=fixture();f['operations'][1]['observed']['return']='99';del f['operations'][0]['before'];r=report.run_report(encode(f));self.assertEqual(r['counts']['UNEXPECTED_FAILURE'],1);self.assertEqual(r['counts']['INCOMPLETE'],1)
    def test_rejection_error_not_matching(self):
        f=fixture();f['operations'][2]['observed']['error']='OtherError';self.assertEqual(report.run_report(encode(f))['counts']['UNEXPECTED_FAILURE'],1)
    def test_not_executed_not_counted(self):
        f=fixture();f['operations'][0]['kind']='planned';f['operations'][0]['observed']={'outcome':'not_executed'};r=report.run_report(encode(f));self.assertEqual(r['counts']['NOT_EXECUTED'],1);self.assertEqual(r['coverage']['untested_eligible_functions'],1)
    def test_duplicate_and_unknown_scope(self):
        f=fixture();f['operations'][1]['id']='op1';self.assertRaises(report.EvidenceError,report.run_report,encode(f));f=fixture();f['run']['environment']='PINNED_FORK';r=report.run_report(encode(f));self.assertIn('Pinned fork chain/block number/hash incomplete',r['limitations'])
    def test_legacy_partial_no_invented_coverage(self):
        r=report.run_report(encode({'rows':[{'status':'MINED','label':'deposit','hash':T}],'reads':[{'label':'pps','result':'10'}]}));self.assertEqual(r['operations_total'],2);self.assertEqual(r['counts']['INCOMPLETE'],2);self.assertIsNone(r['coverage']['eligible_functions']);self.assertEqual(r['input_format'],'legacy_partial')
    def test_reject_sensitive_input(self):
        f=fixture();f['operations'][0]['private_key']='arbitrary';self.assertRaises(report.EvidenceError,report.run_report,encode(f));self.assertRaises(report.EvidenceError,report.parse,b'{"a":1,"a":2}')
    def test_output_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);r=report.run_report(encode(fixture()));report.write_outputs(r,p);m=json.loads((p/'manifest.json').read_text());self.assertEqual(set(m['files']),{'normalized.json','operations.jsonl','coverage.csv','report.md'});self.assertEqual(len((p/'operations.jsonl').read_text().splitlines()),3)
            for fn,e in m['files'].items(): self.assertEqual(report.sha((p/fn).read_bytes()),e['sha256'])
if __name__=='__main__': unittest.main()
