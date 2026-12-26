"""Apply the verified ordinary reporting repair to fixed historic fixtures.
Only harness bookkeeping is changed; original contract source and positive
qualification inputs are preserved. Reject unexpected source patterns.
"""
import pathlib,sys,zipfile
case, directory, diagnostic_zip=sys.argv[1:]
d=pathlib.Path(directory)
if case not in {'51847429534','51851653409','51852409157','51853486143','51855852117','51856454302','51857615919','51860729441','51904402956'}:
 raise SystemExit('unknown fixed ordinary case')
with zipfile.ZipFile(diagnostic_zip) as z:
 for name in ('ordinary-error-report.cjs','ordinary-error-report.test.cjs'):
  (d/name).write_bytes(z.read(name))
def patch(file, pairs, prefix=''):
 p=d/file;s=p.read_text()
 for a,b in pairs:
  if s.count(a)!=1:raise SystemExit(f'{file}: expected one exact instrumentation anchor: {a[:45]}')
  s=s.replace(a,b,1)
 p.write_text(prefix+s)
patch('safe-core.cjs',[
 ('gas_used:String(rc.gasUsed),events:',"gas_used:String(rc.gasUsed),gas_limit:String(tx.gasLimit??''),events:"),
 ("if(rc.status!==1){row.observed.error='Parent receipt reverted';throw Error(id+' reverted')}",
 "if(rc.status!==1){row.observed.error='Parent receipt reverted';row.observed.failureDiagnostic=await ordinaryErrorReport.minedFailure(p,providerURL,rc.hash);save();throw Error(id+' reverted')}"),
 ("row.observed.error=String(err.shortMessage??err.message).slice(0,512);row.observed.errorCode=String(err.code??'');row.observed.rpcErrorCode=String(err.error?.code??err.info?.error?.code??'');row.observed.rpcErrorMessage=String(err.error?.message??err.info?.error?.message??'').replace(/https?:\\/\\/[^\\s]+/g,'[url redacted]').slice(0,240);",
 "const diagnostic=ordinaryErrorReport.caught(err);row.observed.harnessError=diagnostic.message;row.observed.error=row.observed.error??diagnostic.message;row.observed.errorCode=diagnostic.errorCode;row.observed.rpcErrorCode=diagnostic.rpcErrorCode;row.observed.rpcErrorMessage=diagnostic.rpcErrorMessage;row.observed.caughtDiagnostic=diagnostic.revert;"),
 ("if(row.observed.outcome==='incomplete')row.observed.outcome='error';row.after=await state(contract,signature,role,args);save();throw err",
 "if(row.observed.outcome==='incomplete')row.observed.outcome='error';try{row.after=await state(contract,signature,role,args)}catch(snapshotError){row.observed.secondarySnapshotError=ordinaryErrorReport.caught(snapshotError).message}save();throw err"),
 ("row.observed={outcome:'error',error:String(err.shortMessage??err.message).slice(0,512)};save();throw err",
 "const diagnostic=ordinaryErrorReport.caught(err);row.observed={outcome:'error',error:diagnostic.message,errorCode:diagnostic.errorCode,rpcErrorCode:diagnostic.rpcErrorCode,rpcErrorMessage:diagnostic.rpcErrorMessage,caughtDiagnostic:diagnostic.revert};save();throw err")
 ],prefix="const ordinaryErrorReport=require('./ordinary-error-report.cjs');\n")
if case=='51852409157':
 # Exact one-line harness correction found in subsequent successful R9.
 patch('ordinary-remaining-routes.cjs', [('const write=(id,t,f,params)=>','const write=(id,t,f,params=[])=>')])
if case=='51856454302':
 # Use the same verified FeeDistributor-admin read convention as R12.
 f=d/'revenue-depth.cjs';s=f.read_text()
 old='const {p,c,fd,ledger,v,governanceSafe,adminCall,record,readCheck}=ctx;'
 new='const {p,c,fd,ledger,v,governanceSafe,gov,adminCall,safeBatch,safeAction,record,readCheck}=ctx;\n  const fdAdmin=async(id,method,args)=>{assert.equal(String(await fd.admin()).toLowerCase(),governanceSafe.toLowerCase());return safeBatch(id,governanceSafe,gov,[safeAction(id,fd.target,fd.interface,method,args)]);};'
 assert s.count(old)==1
 s=s.replace(old,new,1)
 import re
 s,n=re.subn(r"adminCall\(('depth-[^']+'\+rate),fd,",r"fdAdmin(\1,",s)
 if n!=4:raise SystemExit(f'expected four historical distributor read-helper changes, got {n}')
 f.write_text(s)
print('Verified reporting overlay applied to fixed case',case)
