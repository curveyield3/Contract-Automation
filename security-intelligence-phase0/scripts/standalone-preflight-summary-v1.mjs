#!/usr/bin/env node
// Fresh standalone evidence summary; do not claim success from missing native evidence.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const [dir,requestFile]=process.argv.slice(2);
if(!dir||!requestFile)throw Error('usage: standalone-preflight-summary-v1.mjs evidence-dir request-json');
fs.mkdirSync(dir,{recursive:true});
const read=f=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch{return null;}};
const request=read(requestFile),build=read(path.join(dir,'BUILD_AND_SOURCE_IDENTITY_v1.json'));
const source=read(path.join(dir,'SOURCE_INTELLIGENCE_AUTOMATED_v1.json'));
const slither=read(path.join(dir,'SLITHER_v1.json'));
const wake=read(path.join(dir,'WAKE_v1.json'));
const mythril=read(path.join(dir,'MYTHRIL_v1.json'));
const smt=read(path.join(dir,'SMTCHECKER_v1.json'));
const semgrep=read(path.join(path.dirname(dir),'semgrep-review','SEMGREP_v1.json'));
const sbom=read(path.join(dir,'SBOM_v1.json'));
const mythrilComplete=mythril?.componentStatus==='COMPLETED' && mythril?.eligibleCount>0 &&
  Array.isArray(mythril?.contractResults) && mythril.contractResults.filter(r=>r.status==='COMPLETED').length===mythril.eligibleCount &&
  mythril.failedCount===0;
const mythrilNotApplicable=mythril?.componentStatus==='NOT_APPLICABLE' && mythril?.eligibleCount===0 &&
  Array.isArray(mythril?.contractResults) && mythril.contractResults.length===mythril.sourceArtifactCount;
const mythrilUnsupported=mythril?.componentStatus==='UNSUPPORTED_EVM_TARGET' &&
  mythril?.version==='0.24.8' && mythril.failedCount===0 &&
  Number.isSafeInteger(mythril.unsupportedCount) && mythril.unsupportedCount>0 &&
  mythril.completedCount+mythril.unsupportedCount===mythril.eligibleCount &&
  Array.isArray(mythril.contractResults) && mythril.contractResults.length===mythril.sourceArtifactCount &&
  mythril.contractResults.filter(r=>r.status==='COMPLETED').length===mythril.completedCount &&
  mythril.contractResults.filter(r=>r.status==='UNSUPPORTED_EVM_TARGET').length===mythril.unsupportedCount &&
  mythril.contractResults.every(r=>['COMPLETED','NOT_EXECUTABLE','UNLINKED_RUNTIME'].includes(r.status)||
    (r.status==='UNSUPPORTED_EVM_TARGET'&&['cancun','prague','osaka'].includes(r.evmTarget)&&
      r.reason==='MYTHRIL_0_24_8_CANCUN_OPCODE_SUPPORT_MISSING'));
const wakeComplete=wake?.componentStatus==='COMPLETED' && wake?.solidityUnitCount>0 &&
  Array.isArray(wake?.unitResults) && wake.unitResults.length===wake.solidityUnitCount &&
  wake.unitResults.every(unit=>unit.status==='COMPLETED');
const wakeNotApplicable=wake?.componentStatus==='NOT_APPLICABLE' && wake?.solidityUnitCount===0;
const wakeUnsupported=wake?.componentStatus==='UNSUPPORTED_COMPILER' &&
  wake?.version==='4.21.0' && wake?.solidityUnitCount>0 &&
  Array.isArray(wake?.unitResults) && wake.unitResults.length===wake.solidityUnitCount &&
  wake.unitResults.every(unit=>unit.status==='UNSUPPORTED_COMPILER' &&
    unit.exitCode===1 && unit.supportedMinimum==='0.6.2' &&
    unit.unsupportedReason==='WAKE_HARD_MIN_SOLC_0.6.2' &&
    /Target configured version\s+\S+\s+is lower than minimum\s+supported version\s+0\.6\.2/.test(unit.stderr??''));
const expected=request?.source?.archiveSha256??null;
const actual=build?.source?.archiveSha256Observed??null;
const sourceMatches=typeof expected==='string'&&expected===actual;
const warnings=[];
const warn=(code,field,ex,obs,fix)=>warnings.push({code,configurationField:field,expected:ex,observed:obs,requiredCorrection:fix});
if(!request)warn('REQUEST_UNAVAILABLE','request.json','valid admitted request','missing or malformed','Restore original admitted request');
if(!build)warn('BUILD_IDENTITY_MISSING','BUILD_AND_SOURCE_IDENTITY_v1.json','original build identity','unavailable','Investigate collector and compiler availability');
if(build&&!sourceMatches)warn('SOURCE_IDENTITY_MISMATCH','build.source.archiveSha256Observed',expected,actual,'Admit same original ZIP SHA');
if(!source)warn('SOURCE_INTELLIGENCE_MISSING','SOURCE_INTELLIGENCE_AUTOMATED_v1.json','compiled source inventory','unavailable','Inspect original compilation or extractor failure');
if(!slither||slither.componentStatus!=='COMPLETED')warn('SLITHER_INCOMPLETE','SLITHER_v1.json.componentStatus','COMPLETED',slither?.componentStatus??'missing','Inspect Slither native evidence and compiler settings');
if(wakeUnsupported)warn('WAKE_UNSUPPORTED_COMPILER','WAKE_v1.json.componentStatus','No Wake coverage for compiler versions below 0.6.2',wake?.componentStatus,'Wake 4.21.0 cannot compile authenticated legacy source; retain explicit coverage limitation');
else if(!wakeComplete&&!wakeNotApplicable)warn('WAKE_INCOMPLETE','WAKE_v1.json.componentStatus','COMPLETED or legitimate zero-Solidity NOT_APPLICABLE',wake?.componentStatus??'missing','Inspect Wake native detections, compiler cache and source unit failures');
if(mythrilUnsupported)warn('MYTHRIL_UNSUPPORTED_EVM_TARGET','MYTHRIL_v1.json.componentStatus','Complete symbolic coverage unavailable for selected EVM target',mythril.componentStatus,'Retain explicit unsupported-runtime coverage; do not claim symbolic analysis of these contracts');
else if(!mythrilComplete&&!mythrilNotApplicable)warn('MYTHRIL_INCOMPLETE','MYTHRIL_v1.json.componentStatus','COMPLETED or no executable in-scope runtime NOT_APPLICABLE',mythril?.componentStatus??'missing','Inspect Mythril contractResults, pinned bytecode and execution limits');
const maintenance={};
for(const [engine,file] of [['compilerBugs','SOLIDITY_COMPILER_BUGS_v1.json'],['solhint','SOLHINT_v1.json'],['openzeppelinUpgrades','OPENZEPPELIN_UPGRADES_v1.json']]){
  const r=read(path.join(dir,file));
  const bound=r?.reviewSourceIdentity?.repository===request?.source?.repository&&r?.reviewSourceIdentity?.commit===request?.source?.commit&&r?.reviewSourceIdentity?.requestId===request?.requestId&&r?.reviewSourceIdentity?.archiveSha256Observed===actual&&r?.reviewSourceIdentity?.buildConfigurationDigestSha256===build?.build?.buildConfigurationDigestSha256;
  const componentStatus=r&&sourceMatches&&bound?r.componentStatus:'UNVERIFIED_OR_MISSING';
  maintenance[engine]={file,componentStatus,findingCount:r&&bound&&sourceMatches?r.findingCount??null:null,version:r?.version??null};
  if(!['COMPLETED','NOT_APPLICABLE'].includes(componentStatus))warn('MAINTENANCE_CHECK_INCOMPLETE',file,'Source-bound COMPLETED or NOT_APPLICABLE',componentStatus,'Inspect independent report and its coverage limitations');
}
const sourceBound=r=>sourceMatches&&r?.source?.repository===request?.source?.repository&&
 r?.source?.commit===request?.source?.commit&&r?.source?.archiveSha256===actual;
const smtBound=sourceBound(smt)&&smt?.requiredByDefault===true&&
 smt?.reviewSourceIdentity?.requestId===request?.requestId&&
 smt?.reviewSourceIdentity?.buildConfigurationDigestSha256===build?.build?.buildConfigurationDigestSha256&&Array.isArray(smt?.unitResults);
const smtStatus=smtBound?smt.componentStatus:'UNVERIFIED_OR_MISSING';
const semgrepStatus=sourceBound(semgrep)?semgrep.status:'UNVERIFIED_OR_MISSING';
const sbomStatus=sourceBound(sbom)&&Array.isArray(sbom?.sourceFiles)?'COMPLETED':'UNVERIFIED_OR_MISSING';
function reportCoverage(status, artifact, count, detail) {
 return {status:status??'UNVERIFIED_OR_MISSING',artifact,count:count??null,reason:detail??null};
}
const coverage={
 slither:reportCoverage(slither?.componentStatus,'SLITHER_v1.json',slither?.componentStatus==='COMPLETED'?slither.findingCount:null,slither?.componentStatus==='COMPLETED'?null:slither?.limitations?.[0]??'Native Slither result incomplete or absent.'),
 wake:reportCoverage(wake?.componentStatus,'WAKE_v1.json',wakeComplete?wake?.findingCount:null,wakeComplete?null:wake?.unitResults?.[0]?.unsupportedReason??'See Wake unit coverage or missing report.'),
 mythril:reportCoverage(mythril?.componentStatus,'MYTHRIL_v1.json',mythrilComplete?mythril?.findingCount:null,mythrilComplete?null:mythril?.contractResults?.find(x=>x.status==='UNSUPPORTED_EVM_TARGET')?.reason??'See runtime eligibility or missing report.'),
 semgrep:reportCoverage(semgrepStatus,'semgrep-review/SEMGREP_v1.json',semgrepStatus==='COMPLETED'?semgrep?.findingCount:null,semgrepStatus==='COMPLETED'?null:semgrep?.error??semgrep?.reason??'No source-bound Semgrep completion; check eligible file inventory.'),
 solhint:reportCoverage(maintenance.solhint.componentStatus,maintenance.solhint.file,maintenance.solhint.findingCount,maintenance.solhint.componentStatus==='COMPLETED'?null:'Check admitted-source lint report and its diagnostics.'),
 compilerAdvisories:reportCoverage(maintenance.compilerBugs.componentStatus,maintenance.compilerBugs.file,maintenance.compilerBugs.findingCount,'Version matches, not proved applicability.'),
 openzeppelinUpgrades:reportCoverage(maintenance.openzeppelinUpgrades.componentStatus,maintenance.openzeppelinUpgrades.file,maintenance.openzeppelinUpgrades.findingCount,maintenance.openzeppelinUpgrades.componentStatus==='COMPLETED'?'Implementation safety checked; storage compatibility requires an exact predecessor.':'See implementation-safety and predecessor/input evidence.'),
 sbom:reportCoverage(sbomStatus,'SBOM_v1.json',null,'Inventory, not a detector.'),
 smtchecker:reportCoverage(smtStatus,'SMTCHECKER_v1.json',smtBound?smt.findingCount:null,smtStatus==='COMPLETED'?null:smt?.error??'See version-pinned solver canary and per-contract outcomes; no proof inferred from a skip.')
};
for(const [name,row] of Object.entries({smtchecker:coverage.smtchecker,semgrep:coverage.semgrep,sbom:coverage.sbom}))
 if(!['COMPLETED','NOT_APPLICABLE'].includes(row.status))warn('DETECTOR_COVERAGE_LIMITATION',row.artifact,'Source-bound completed attempt or explicit ineligibility',row.status,name+': '+row.reason);
const nativeReady=sourceMatches&&source&&build?.build?.status==='completed'&&slither?.componentStatus==='COMPLETED'&&
  (wakeComplete||wakeNotApplicable||wakeUnsupported)&&(mythrilComplete||mythrilNotApplicable||mythrilUnsupported);
const status=!sourceMatches?'INCOMPLETE':!nativeReady?'PARTIAL':(Object.values(coverage).some(x=>!['COMPLETED','NOT_APPLICABLE'].includes(x.status)))?'COLLECTED_WITH_ANALYZER_LIMITATION':'COLLECTED';
// Correlation is derived evidence; its failure must not change native collection status.
let correlation=null;
try{
  const {publishFindingCorrelation}=await import('./phase0-finding-correlation-v1.mjs');
  correlation=publishFindingCorrelation(dir,request,build,source,{slither,wake,mythril});
}catch(e){
  fs.rmSync(path.join(dir,'PHASE0_FINDING_CORRELATION_v1.json'),{force:true});
  fs.rmSync(path.join(dir,'PHASE0_FINDING_CORRELATION_v1.json.tmp'),{force:true});
  warn('FINDING_CORRELATION_FAILED','PHASE0_FINDING_CORRELATION_v1.json','reversible native observation index',String(e?.message??e),'Inspect derived correlation; native reports remain authoritative');
}
const names=fs.readdirSync(dir).filter(x=>x.endsWith('.json')&&x!=='PREFLIGHT_MANIFEST_v1.json').sort();
const files=names.map(name=>{const raw=fs.readFileSync(path.join(dir,name));return {name,bytes:raw.length,sha256:crypto.createHash('sha256').update(raw).digest('hex')};});
if(semgrep){const raw=fs.readFileSync(path.join(path.dirname(dir),'semgrep-review','SEMGREP_v1.json'));files.push({name:'semgrep-review/SEMGREP_v1.json',bytes:raw.length,sha256:crypto.createHash('sha256').update(raw).digest('hex')});}
const manifest={schemaVersion:'curveyield-security-clean-preflight-v1',status,notSecurityVerdict:true,sourceAdmissionVerified:sourceMatches,sourceOnly:build?.build?.status!=='completed',source:{repository:request?.source?.repository??null,commit:request?.source?.commit??null,archivePath:request?.source?.archivePath??null,expectedSha256:expected,observedSha256:actual},buildStatus:build?.build?.status??null,slitherStatus:slither?.componentStatus??slither?.status??null,wakeStatus:wake?.componentStatus??wake?.status??null,wakeSolidityUnitCount:wake?.solidityUnitCount??null,wakeFindingCount:wake?.findingCount??null,mythrilStatus:mythril?.componentStatus??mythril?.status??null,mythrilEligibleCount:mythril?.eligibleCount??null,mythrilCompletedCount:mythril?.completedCount??null,mythrilUnsupportedCount:mythril?.unsupportedCount??0,mythrilFindingCount:mythril?.findingCount??null,maintenance,detectorCoverage:coverage,correlation,warnings,files};
fs.writeFileSync(path.join(dir,'PREFLIGHT_MANIFEST_v1.json'),JSON.stringify(manifest,null,2)+'\n');
const lines=['# Clean standalone Phase 0 evidence','','Status: **'+status+'**','','### Machine coverage','',...Object.entries(coverage).map(([name,r])=>'- '+name+': '+r.status+' ('+r.artifact+')'+(r.reason?' — '+r.reason:'')),'',...warnings.map(x=>'- '+x.code+': '+x.configurationField+' | expected: '+JSON.stringify(x.expected)+' | observed: '+JSON.stringify(x.observed)+' | correction: '+x.requiredCorrection),'','Not a deployed-fork proof or security verdict.'];
fs.writeFileSync(path.join(dir,'DISCOVERY_SUMMARY_v1.md'),lines.join('\n')+'\n');
for(const w of warnings)console.log('::warning title='+w.code+'::'+w.configurationField+' expected '+JSON.stringify(w.expected)+'; observed '+JSON.stringify(w.observed)+'; correction '+w.requiredCorrection);
console.log(JSON.stringify({status,sourceMatches,warnings:warnings.length,files:files.length}));
