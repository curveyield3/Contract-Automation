#!/usr/bin/env python3
"""Read-only ordinary functional QA receipt reconciliation. Never executes tests or RPC calls."""
from __future__ import annotations
import argparse, csv, hashlib, json, re, sys
from collections import Counter
from pathlib import Path
from typing import Any

SCHEMA = 'curveyield-functional-qualification-input-v1'
REPORT = 'curveyield-functional-qualification-report-v1'
SCOPE = {'PINNED_FORK','LOCAL_FIXTURE','ACTUAL_CHAIN_OBSERVATION','HISTORICAL_OTHER_REVISION','UNVERIFIED'}
KINDS = {'transaction','read','preflight','planned'}
RESULTS = {'success','revert','error','not_executed','incomplete'}
CLASSES = ['SUCCESS','EXPECTED_REJECTION','UNEXPECTED_FAILURE','INCOMPLETE','NOT_EXECUTED']
HEX64 = re.compile(r'^(?:0x)?[a-fA-F0-9]{64}$')
MAX_INPUT = 40 * 1024 * 1024
# The public automation repository must not contain or echo private evidence or credentials.
PRIVATE_FIELD = re.compile(r'^(?:privatekey|mnemonic|seedphrase|password|accesstoken|apikey|authorization|credential|secret|rawtransaction|signedtransaction|rpcurl|rpcendpoint|sessioncookie|cookie|bearertoken)$', re.I)
PRIVATE_VALUE = re.compile(r'(?:github_pat_[A-Za-z0-9_]{15,}|gh[pousr]_[A-Za-z0-9]{15,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._\-]{12,}|https?://[^\s/]+:[^\s/]+@|[?&](?:api[_-]?key|token|secret|access_token)=[^\s&]+)',re.I)

class EvidenceError(Exception): pass

def require(x, msg):
    if not x: raise EvidenceError(msg)

def sha(data: bytes): return hashlib.sha256(data).hexdigest()
def json_bytes(x): return (json.dumps(x, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False)+'\n').encode()
def compact(x): return json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',', ':'),allow_nan=False)
def ishash(x): return isinstance(x,str) and bool(HEX64.fullmatch(x))
def nonempty(x): return x is not None and x != '' and x != [] and x != {}
def safe_tree(x,path='$'):
    if isinstance(x,dict):
        for k,v in x.items():
            require(not PRIVATE_FIELD.fullmatch(re.sub(r'[^a-zA-Z0-9]','',k)), 'Input contains a prohibited confidential field; remove it from the reporting bundle.')
            safe_tree(v, path+'.'+k)
    elif isinstance(x,list):
        for i,v in enumerate(x): safe_tree(v, f'{path}[{i}]')
    elif isinstance(x,str):
        require(not PRIVATE_VALUE.search(x), 'Input contains credential-like text; remove it from the reporting bundle.')

def pairs_no_duplicates(pairs):
    out={}
    for key,value in pairs:
        require(key not in out,'Input contains duplicate JSON keys')
        out[key]=value
    return out

def parse(data):
    require(len(data)<=MAX_INPUT,'Input exceeds 40 MiB private evidence bundle limit; split by existing run')
    obj=json.loads(data,object_pairs_hook=pairs_no_duplicates,parse_constant=lambda _: (_ for _ in ()).throw(EvidenceError('Invalid numeric constant')))
    require(isinstance(obj,dict),'Evidence root must be an object')
    safe_tree(obj)
    return obj

def legacy(root):
    """Generic compatibility for older report rows; never infer missing source/ABI or success."""
    items=[]
    # Rows are ordered outputs; existing reads/checks retain their own evidence kinds.
    for key in ('rows','receiptRows','transactions','reads','checks'):
        raw=root.get(key)
        if isinstance(raw,dict) and key=='transactions':
            raw=[{'id':i,'receipt_reference':v} for i,v in raw.items()]
        if not isinstance(raw,list): continue
        for i,val in enumerate(raw):
            x=val if isinstance(val,dict) else {'value':val}
            # A label or receipt reference alone cannot establish actual execution/result.
            items.append({'id':f'legacy-{key}-{i+1}','sequence':len(items)+1,'kind':'read' if key=='reads' else 'preflight', 'contract':x.get('contract'), 'signature':x.get('signature'), 'actor_role':x.get('actor_role'), 'inputs':x.get('inputs'), 'expected':None, 'observed':{'outcome':'incomplete','legacy_record':x, 'source_field':key}, 'before':x.get('before'),'after':x.get('after'),'checks':[], 'limitations':['Legacy record retained; exact execution class/expected outcome must be supplied using canonical schema.']})
    require(items,'No canonical operations or supported legacy receipt/read/check arrays')
    run=root.get('run') if isinstance(root.get('run'),dict) else {}
    return {**run,'environment':'UNVERIFIED','legacy_format':True},items,[],[]

def identity_gaps(run):
    gaps=[]; source=run.get('source') if isinstance(run.get('source'),dict) else {}
    if not ishash(source.get('archive_sha256')): gaps.append('Exact source archive digest missing or invalid')
    if not nonempty(source.get('build_identity')): gaps.append('Build identity not supplied')
    if not nonempty(source.get('compiler_profile')): gaps.append('Compiler profile not supplied')
    env=run.get('environment');
    if env not in SCOPE or env=='UNVERIFIED': gaps.append('Execution environment unverified')
    if env=='PINNED_FORK':
        if not nonempty(run.get('chain_id')) or not nonempty(run.get('fork_block_number')) or not ishash(run.get('fork_block_hash')): gaps.append('Pinned fork chain/block number/hash incomplete')
    if not nonempty(run.get('origin_run_id')): gaps.append('Original execution run identity not supplied')
    if not nonempty(run.get('origin_attempt')): gaps.append('Original run attempt not supplied')
    return gaps

def signature_key(r):
    c=r.get('contract'); s=r.get('signature')
    return (c,s) if isinstance(c,str) and c and isinstance(s,str) and s else None

def classify(op,known_contracts):
    missing=[]; exp=op.get('expected'); obs=op.get('observed'); kind=op.get('kind')
    require(kind in KINDS,'Operation kind not recognized')
    if not signature_key(op): missing.append('contract/signature missing')
    elif known_contracts and op['contract'] not in known_contracts: missing.append('contract not in declared inventory')
    if not nonempty(op.get('actor_role')): missing.append('actor role missing')
    if not isinstance(op.get('inputs'),list): missing.append('typed inputs missing (use [] for no inputs)')
    if not isinstance(exp,dict) or exp.get('outcome') not in ('success','revert','error'): missing.append('expected outcome missing')
    if not isinstance(obs,dict) or obs.get('outcome') not in RESULTS: missing.append('observed outcome missing'); obs={}
    observed=obs.get('outcome')
    if kind=='planned' or observed=='not_executed': return 'NOT_EXECUTED',missing
    if observed in ('error','revert') and isinstance(exp,dict) and exp.get('outcome')=='success': return 'UNEXPECTED_FAILURE',missing
    if kind=='transaction':
        if not ishash(obs.get('tx_hash')): missing.append('actual transaction hash missing')
        if 'receipt_status' not in obs or obs.get('receipt_status') not in (0,1,'0x0','0x1'): missing.append('actual receipt status missing')
        else:
            status=obs['receipt_status'] in (1,'0x1')
            if observed=='success' and not status or observed=='revert' and status: return 'UNEXPECTED_FAILURE',missing+['receipt status conflicts with reported outcome']
        if not isinstance(op.get('before'),dict) or not isinstance(op.get('after'),dict): missing.append('before/after state or balances missing')
        if 'gas_used' not in obs: missing.append('measured gas missing')
        if not isinstance(obs.get('events'),list): missing.append('actual events (possibly empty) missing')
    if kind in ('read','preflight') and observed=='success' and 'return' not in obs: missing.append('actual returned value missing')
    if observed in ('revert','error') and not nonempty(obs.get('error')): missing.append('actual error output missing')
    checks=op.get('checks')
    if not isinstance(checks,list): missing.append('assertion observations missing')
    else:
        for item in checks:
            if not isinstance(item,dict) or 'expected' not in item or 'observed' not in item: missing.append('incomplete assertion row');continue
            # JSON exact typed comparison; no guessing numerical scaling or coercion.
            if compact(item['expected'])!=compact(item['observed']): return 'UNEXPECTED_FAILURE',missing+['expected vs observed assertion differs']
    if isinstance(exp,dict) and 'return' in exp and ('return' not in obs or compact(exp['return'])!=compact(obs['return'])):
        if 'return' in obs: return 'UNEXPECTED_FAILURE',missing+['expected vs observed return differs']
        missing.append('expected return not compared')
    if isinstance(exp,dict) and 'error' in exp:
        if 'error' not in obs: missing.append('expected error not compared')
        elif compact(exp['error'])!=compact(obs['error']): return 'UNEXPECTED_FAILURE',missing+['expected vs observed error differs']
    if isinstance(exp,dict) and observed in RESULTS and observed not in ('incomplete','not_executed') and observed!=exp.get('outcome'): return 'UNEXPECTED_FAILURE',missing
    if observed in ('revert','error') and isinstance(exp,dict) and 'error' not in exp: missing.append('expected error identity absent')
    if missing or observed in (None,'incomplete'): return 'INCOMPLETE',missing
    return ('SUCCESS' if observed=='success' else 'EXPECTED_REJECTION'),missing

def run_report(data:bytes):
    obj=parse(data); canonical=obj.get('schema')==SCHEMA
    if canonical:
        run=obj.get('run'); ops=obj.get('operations'); inv=obj.get('inventory'); contracts=obj.get('contracts',[])
        require(isinstance(run,dict) and isinstance(ops,list) and isinstance(inv,list) and isinstance(contracts,list),'Canonical input requires run, operations, inventory, and optional contracts')
        require(run.get('purpose')=='ORDINARY_AUTHORIZED_FUNCTIONAL_QA','Input purpose must be ordinary authorized functional QA')
    else: run,ops,inv,contracts=legacy(obj)
    gaps=identity_gaps(run); require(bool(ops) or canonical,'No operation data'); require(len(ops)<=150000,'Operation count exceeds limit')
    seen=set(); seq_seen=set(); inventory={};names=set()
    for c in contracts:
        require(isinstance(c,dict) and isinstance(c.get('id'),str) and c['id'] and c['id'] not in names,'Invalid/duplicate contract inventory identity');names.add(c['id'])
    for rec in inv:
        require(isinstance(rec,dict),'Invalid inventory entry'); k=signature_key(rec);require(k is not None and k not in inventory,'Invalid/duplicate function inventory identity');require(isinstance(rec.get('eligible'),bool),'Inventory eligibility must be explicit true/false');require(rec['eligible'] or nonempty(rec.get('reason')),'Excluded function requires reason');inventory[k]=rec
    rows=[]; counts=Counter(); kinds=Counter(); tested=set(); relevant_results={};
    for op in ops:
        require(isinstance(op,dict),'Operation entry must be object'); oid=op.get('id'); seq=op.get('sequence');require(isinstance(oid,str) and oid and oid not in seen,'Duplicate/missing operation ID');require(isinstance(seq,int) and not isinstance(seq,bool) and seq>=0 and seq not in seq_seen,'Missing/duplicate operation sequence');seen.add(oid);seq_seen.add(seq)
        category,missing=classify(op,names); k=signature_key(op); counts[category]+=1;kinds[op['kind']]+=1
        # Tested means an actually observed ordinary outcome, whether expected or not; incomplete not counted.
        obs=op.get('observed') if isinstance(op.get('observed'),dict) else {}
        actual_invocation=(op['kind']=='transaction' and ishash(obs.get('tx_hash')) and obs.get('receipt_status') in (0,1,'0x0','0x1')) or (op['kind'] in ('read','preflight') and ((obs.get('outcome')=='success' and 'return' in obs) or (obs.get('outcome')=='revert' and nonempty(obs.get('error')))))
        if k is not None and actual_invocation and category in ('SUCCESS','EXPECTED_REJECTION','UNEXPECTED_FAILURE'): tested.add(k);relevant_results.setdefault(k,Counter())[category]+=1
        rows.append({**op,'report_classification':category,'evidence_gaps':missing})
    rows.sort(key=lambda x:x['sequence'])
    eligible={k for k,v in inventory.items() if v['eligible']}; unknown_scope=tested-set(inventory); coverage=[]
    for k in sorted(set(inventory)|tested):
        record=inventory.get(k,{}); observed=relevant_results.get(k,Counter());coverage.append({'contract':k[0],'signature':k[1],'eligible':record.get('eligible'),'reason':record.get('reason'),'tested':k in tested,'observed_class_counts':dict(observed)})
    if not inv: gaps.append('No eligible function denominator supplied; no coverage percentage inferred')
    if not canonical: gaps.append('Legacy arrays are retained as raw observation rows, potentially overlapping; operation total is not a distinct transaction or tested-function count.')
    if unknown_scope: gaps.append('Observed function identities not present in declared inventory')
    if counts['INCOMPLETE']: gaps.append('Some operation rows lack evidence required for a conclusive functional result')
    if counts['UNEXPECTED_FAILURE']: gaps.append('Unexpected functional failures remain in operation records')
    result={'schema':REPORT,'input_sha256':sha(data),'input_format':'canonical' if canonical else 'legacy_partial','run':run,'contracts':contracts,'counts':{k:counts[k] for k in CLASSES},'operation_kind_counts':dict(kinds),'operations_total':len(rows),'coverage':{'eligible_functions':len(eligible) if inv else None,'tested_eligible_functions':len(tested&eligible) if inv else None,'untested_eligible_functions':len(eligible-tested) if inv else None,'tested_outside_inventory':len(unknown_scope),'distinct_tested_functions':len(tested)},'function_coverage':coverage,'limitations':gaps,'scope_statement':'Functional evidence summary only; no source-security, readiness, deployment or independent-assurance verdict.','operations':rows}
    return result

def esc_md(s: Any):
    # Report is trusted only as evidence; escape HTML/table/block syntax in inputs.
    v=str(s).replace('&','&amp;').replace('<','&lt;').replace('>','&gt;').replace('|','\\|').replace('\r','').replace('\n','<br>')
    return v

def write_outputs(result,out):
    out.mkdir(parents=True,exist_ok=True); rows=result['operations']; newline='\n';
    (out/'normalized.json').write_bytes(json_bytes(result));(out/'operations.jsonl').write_text(''.join(compact(r)+newline for r in rows),encoding='utf-8')
    with (out/'coverage.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=['contract','signature','eligible','reason','tested','observed_class_counts']);w.writeheader()
        for r in result['function_coverage']:
            # Prevent formula injection when opened in spreadsheet applications.
            def csvsafe(v):
                if isinstance(v,str) and v.startswith(('=','+','-','@','\t','\r')):return "'"+v
                return v
            w.writerow({k:csvsafe(compact(v) if isinstance(v,dict) else v) for k,v in r.items()})
    lines=['# Functional simulation qualification evidence','',result['scope_statement'],'','## Run and source identity','',f"- Exact input SHA-256: `{result['input_sha256']}`",f"- Format: {result['input_format']}",f"- Run metadata: {esc_md(compact(result['run']))}",'','## Functional coverage and outcomes','']
    for k,v in result['coverage'].items():lines.append(f'- {k}: {v if v is not None else "unknown"}')
    for k,v in result['counts'].items():lines.append(f'- {k}: {v}')
    lines+=['',f"- Total operation instances: {result['operations_total']}",f"- Operation kinds: {esc_md(compact(result['operation_kind_counts']))}",'','## Evidence limitations','']+(['- '+esc_md(x) for x in result['limitations']] or ['- No schema-level reconciliation gaps recorded; scope and measurements still limited to the evidence supplied.'])
    lines+=['','## Per-contract coverage','', '| Contract | Signature | Eligible | Tested | Actual outcomes | Exclusion reason |','|---|---|---|---|---|---|']
    for x in result['function_coverage']:lines.append('| '+' | '.join(esc_md(compact(x[k]) if isinstance(x[k],dict) else x[k]) for k in ['contract','signature','eligible','tested','observed_class_counts','reason'])+' |')
    lines+=['','## Detailed operation ledger','', 'Every operation is retained in `operations.jsonl`; the complete normalized record contains full typed inputs, expected and observed values, receipt/error/event evidence, before/after state and validation checks.']
    for i,x in enumerate(rows,1):
        lines+=['',f'### {i}. {esc_md(x["id"])} — {x["report_classification"]}',f'- Kind: {esc_md(x.get("kind"))}; contract: {esc_md(x.get("contract"))}; signature: {esc_md(x.get("signature"))}; actor role: {esc_md(x.get("actor_role"))}']
        for k in ['inputs','expected','observed','before','after','checks','accounting','limitations','evidence_gaps']:
            if k in x:lines.append(f'- {k}: {esc_md(compact(x[k]))}')
    (out/'report.md').write_text(newline.join(lines)+newline,encoding='utf-8')
    files={p.name:{'sha256':sha(p.read_bytes()),'bytes':p.stat().st_size} for p in sorted(out.iterdir()) if p.is_file() and p.name!='manifest.json'}
    (out/'manifest.json').write_bytes(json_bytes({'schema':REPORT,'input_sha256':result['input_sha256'],'scope_statement':result['scope_statement'],'operation_total':len(rows),'files':files}))

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--input',required=True,type=Path);ap.add_argument('--out',required=True,type=Path);a=ap.parse_args()
    try:
        require(not a.out.exists() or not any(a.out.iterdir()),'Output directory must be new or empty')
        result=run_report(a.input.read_bytes());write_outputs(result,a.out)
        # Deliberately no raw inputs, private hashes, names, values, or receipts in public logs.
        print('Evidence report generated. No raw receipt data emitted to console.')
    except (EvidenceError, ValueError, OSError, TypeError, RecursionError) as e:
        print('Evidence reporting did not complete; review input schema and private evidence locally.',file=sys.stderr);return 2
    return 0
if __name__=='__main__': sys.exit(main())
