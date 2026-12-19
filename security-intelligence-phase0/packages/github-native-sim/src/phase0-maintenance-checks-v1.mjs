// Independent maintenance checks over the admitted build; not a security verdict.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {runProcess} from './execution.mjs';
import {sourceIsInScope} from './phase0-audit-scope-v1.mjs';
import {resolveCompiledSourceFile} from './phase0-compiled-source-resolve-v1.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const jsonDigest=v=>sha(JSON.stringify(v));
const toolsRoot='/opt/phase0-maintenance';
const arr=x=>Array.isArray(x)?x:[];
const ver=s=>String(s??'').match(/^(\d+\.\d+\.\d+)(?:\+|$)/)?.[1]??null;
function safeRel(s){return typeof s==='string'&&s.length>0&&!path.isAbsolute(s)&&!s.includes('\\')&&s.split('/').every(x=>x&&x!=='.'&&x!=='..');}
const limits={solhintWallMs:120000,upgradeWallMs:120000};
const pin={compilerDatabase:'v0.8.39',solhint:'6.2.5',upgradesCore:'1.46.0'};
function baseReport(engine,version,request,bundle){return {schemaVersion:'curveyield-phase0-maintenance-'+engine+'-v1',engine,version,source:request.source,reviewSourceIdentity:{repository:request.source.repository,commit:request.source.commit,requestId:request.requestId,archiveSha256Observed:request.source.archiveSha256,buildConfigurationDigestSha256:bundle.buildConfigurationDigestSha256},authoritativeFinding:false,componentStatus:'FAILED',findingCount:null,detectors:[],limitations:[]};}
async function reportFile(out,name,report){const temp=path.join(out,name+'.tmp');await fs.writeFile(temp,JSON.stringify(report,null,2)+'\n');await fs.rename(temp,path.join(out,name));}
async function checkCompilerDatabase(report,bundle){
  const raw=await fs.readFile(toolsRoot+'/bugs_by_version.json');
  const data=JSON.parse(raw);
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid official compiler-version catalogue');
  report.database={release:pin.compilerDatabase,revision:(await fs.readFile(toolsRoot+'/solidity-database-revision.txt','utf8')).trim(),sha256:sha(raw),source:'https://github.com/argotorg/solidity/tree/v0.8.39/docs'};
  const units=arr(bundle.buildIdentity?.compilationUnits).filter(u=>arr(u.sourceNames).some(s=>s.endsWith('.sol')));
  report.units=units.map(u=>{
    const version=ver(u.compilerVersion),entry=version?data[version]:null;
    const known=Array.isArray(entry?.bugs);
    const names=known?entry.bugs.filter(x=>typeof x==='string'):null;
    if(known&&names.length!==entry.bugs.length)throw Error('Invalid official catalogue entry '+version);
    return {unitId:u.unitId,compilerVersion:u.compilerVersion,lookupVersion:version,coverage:known?'KNOWN_VERSION':'VERSION_NOT_IN_CATALOGUE',advisoryCount:known?names.length:null,settings:u.settings??null,advisories:names};
  });
  report.detectors=report.units.flatMap(u=>arr(u.advisories).map(name=>({unitId:u.unitId,compilerVersion:u.lookupVersion,advisory:name,assessment:'VERSION_MATCH_ONLY_REVIEW_APPLICABILITY'})));
  report.findingCount=report.detectors.length;
  report.componentStatus=!units.length?'NOT_APPLICABLE':report.units.every(u=>u.coverage==='KNOWN_VERSION')?'COMPLETED':'PARTIAL';
  report.limitations.push('Version membership is advisory information, not proof that source or compiler settings trigger a bug.');
}
async function checkSolhint(report,{build,projectRoot,auditScope,out}){
  const stage=path.join(out,'work','maintenance-solhint');
  await fs.mkdir(stage,{recursive:true});
  const selected=new Map();
  for(const unit of arr(build.compilationUnits)){
    const names=new Set([...Object.keys(unit.sourceContents??{}),...Object.keys(unit.sourceAsts??{})]);
    for(const name of names){
      if(!name.endsWith('.sol')||!sourceIsInScope(name,auditScope))continue;
      if(!safeRel(name))throw Error('Unsupported source path');
      const bytes=typeof unit.sourceContents?.[name]==='string'?Buffer.from(unit.sourceContents[name]):await fs.readFile(await resolveCompiledSourceFile(projectRoot,name));
      const digest=sha(bytes);
      if(selected.has(name)){if(selected.get(name)!==digest)throw Error('Conflicting source bytes');continue;}
      selected.set(name,digest);
      const target=path.join(stage,name);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);
    }
  }
  report.sourceDigests=[...selected].sort(([a],[b])=>a.localeCompare(b)).map(([sourceName,sha256])=>({sourceName,sha256}));
  if(!selected.size){report.componentStatus='NOT_APPLICABLE';report.findingCount=0;return;}
  // Invoke the documented CLI with a trusted recommended config. One
  // invocation per admitted file records successful zero-message files too:
  // Solhint's JSON formatter itself only emits messages, not file coverage.
  const config=path.join(stage,'.solhint.json');
  await fs.writeFile(config,JSON.stringify({extends:'solhint:recommended'})+'\n');
  const cli=toolsRoot+'/node_modules/.bin/solhint';
  const env={...process.env,CI:'true',HOME:'/tmp'};
  const probe=await runProcess({command:cli,args:['--version'],cwd:stage,timeoutMs:10000,env});
  report.observedVersion=String(probe.stdout??'').trim();
  report.expectedSourceCount=selected.size;
  if(probe.exitCode!==0||report.observedVersion!==pin.solhint)throw Error('Solhint version verification failed: '+report.observedVersion);
  const deadline=Date.now()+limits.solhintWallMs;
  const covered=new Set();
  report.nativeReport=[];
  report.fileResults=[];
  for(const rel of [...selected.keys()].sort()){
    const row={filePath:rel,status:'FAILED',exitCode:null};
    report.fileResults.push(row);
    const remaining=deadline-Date.now();
    if(remaining<=0){row.status='TIME_BUDGET_EXHAUSTED';continue;}
    // The CLI accepts glob patterns. Refuse ambiguous glob syntax instead
    // of accidentally attributing another file's lint report to this file.
    if(/[\\*?[\]{}()!+]/.test(rel)){row.status='UNSUPPORTED_GLOB_PATH';continue;}
    const raw=await runProcess({command:cli,args:['--config',config,'--formatter','json','--disc','--noPoster','--','./'+rel],cwd:stage,timeoutMs:remaining,env});
    row.exitCode=raw.exitCode;
    row.timedOut=raw.timedOut===true;
    row.stderr=String(raw.stderr??'').slice(-4000);
    try{
      const native=JSON.parse(raw.stdout);
      if(!Array.isArray(native))throw Error('Expected native JSON message array');
      report.nativeReport.push({filePath:rel,messages:native});
      if(row.timedOut||![0,1].includes(raw.exitCode))throw Error('CLI execution incomplete');
      const messages=native.filter(m=>typeof m?.conclusion!=='string');
      if(messages.some(m=>typeof m?.filePath!=='string'||path.relative(stage,path.resolve(stage,m.filePath)).split(path.sep).join('/')!==rel||typeof m.message!=='string'))throw Error('Unexpected CLI message/file identity');
      const parseError=messages.some(m=>!m.ruleId&&String(m.message).startsWith('Parse error:'));
      for(const m of messages)report.detectors.push({sourceName:rel,sourceSha256:selected.get(rel),ruleId:m.ruleId??null,severity:m.severity??null,line:m.line??null,column:m.column??null,message:m.message});
      row.messageCount=messages.length;
      if(parseError){row.status='PARSE_ERROR';continue;}
      if(raw.exitCode===1&&!messages.length)throw Error('Nonzero lint exit without findings');
      row.status='COMPLETED';covered.add(rel);
    }catch(e){row.error=String(e?.message??e).slice(0,2000);}
  }
  report.scannedSourceCount=covered.size;
  report.findingCount=covered.size?report.detectors.length:null;
  report.componentStatus=covered.size===selected.size?'COMPLETED':'PARTIAL';
  if(covered.size!==selected.size)report.limitations.push('Not every source was successfully linted; inspect fileResults.');
}
async function checkUpgrades(report,{build,projectRoot,auditScope,out,bundle}){
  const root=await fs.realpath(projectRoot);
  const stage=path.join(out,'work','maintenance-upgrades');
  await fs.mkdir(stage,{recursive:true});
  const units=arr(bundle.buildIdentity?.compilationUnits).filter(u=>arr(u.sourceNames).some(s=>s.endsWith('.sol')));
  report.units=[];
  if(!units.length){report.componentStatus='NOT_APPLICABLE';report.findingCount=0;return;}
  const pairs=new Map(units.map(u=>[u.compilerInputSha256+':'+u.compilerOutputSha256,u]));
  const matched=new Map();
  const visit=async (dir,depth=0)=>{
    if(depth>10)return;
    for(const e of await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])){
      if(e.isSymbolicLink()||['node_modules','.git','vendor','lib'].includes(e.name))continue;
      const target=path.join(dir,e.name);
      if(e.isDirectory()){await visit(target,depth+1);continue;}
      if(!e.isFile()||!e.name.endsWith('.json')||!/(?:build-info|\.phase0-isolated-build-info-v1)(?:\/|$)/.test(target))continue;
      try{
        const real=await fs.realpath(target);if(!real.startsWith(root+path.sep))continue;
        if((await fs.stat(real)).size>150*1024*1024)continue;
        const bytes=await fs.readFile(real),d=JSON.parse(bytes);
        if(d?.input?.language!=='Solidity'||!d?.output?.contracts||!d?.output?.sources)continue;
        const key=jsonDigest(d.input)+':'+jsonDigest(d.output);
        const unit=pairs.get(key);if(!unit||matched.has(unit.unitId))continue;
        matched.set(unit.unitId,{bytes,sha256:sha(bytes)});
      }catch{}
    }
  };
  await visit(root);
  const deadline=Date.now()+limits.upgradeWallMs;
  for(const [i,u] of units.entries()){
    const row={unitId:u.unitId,compilerVersion:u.compilerVersion,status:'MISSING_EXACT_BUILD_INFO',storageComparison:'REFERENCE_DEPENDENT_SEE_NATIVE_REPORT',numTotal:null,numPassed:null};
    report.units.push(row);
    const match=matched.get(u.unitId);if(!match)continue;
    row.buildInfoSha256=match.sha256;
    let d=JSON.parse(match.bytes);
    let names=Object.entries(d.output.contracts).flatMap(([s,c])=>Object.keys(c??{}).map(n=>({s,n,raw:c[n]})));
    row.missingStorageLayoutCount=names.filter(x=>!x.raw.storageLayout).length;
    row.missingAstCount=names.filter(x=>!d.output.sources[x.s]?.ast).length;
    const hasFullLayoutSelection=input=>{
      const x=input?.settings?.outputSelection;
      return x && Object.keys(x).length>0 && Object.values(x).every(s=>s?.['*']?.includes('storageLayout'));
    };
    if(row.missingStorageLayoutCount||row.missingAstCount||!hasFullLayoutSelection(d.input)){
      // Scope and behavior stay tied to the admitted build. Only compiler output
      // selection changes, not codegen settings, sources, or the deployed artifact.
      row.status='VALIDATION_BUILD_INFO_REQUIRED';
      const remaining=Math.min(65_000,deadline-Date.now());
      if(remaining<1000){row.error='No bounded compilation budget remains.';continue;}
      const version=ver(u.compilerVersion);
      if(!version){row.error='Exact native compiler version is unavailable.';continue;}
      const bin=path.join(os.homedir(),'.svm',version,'solc-'+version);
      const input={...d.input,settings:{...d.input.settings,
        outputSelection:{'*':{'':['ast'],'*':['storageLayout','evm.bytecode.object','evm.bytecode.linkReferences','evm.deployedBytecode.object','evm.methodIdentifiers']}}}};
      // Do not mix formal solver queries or external import callbacks into this evidence build.
      delete input.settings.modelChecker;
      // Foundry build-info can carry CLI-only filesystem options. The
      // supplemental standard JSON input is source-complete and has no import callback.
      for(const key of ['allowPaths','basePath','includePaths']){
        delete input[key];
        delete input.settings[key];
      }
      const run=spawnSync(bin,['--standard-json','--no-import-callback'],{
        input:JSON.stringify(input),encoding:'utf8',timeout:remaining,killSignal:'SIGKILL',maxBuffer:40*1024*1024,
        cwd:os.tmpdir(),env:{PATH:'/usr/bin:/bin',HOME:os.tmpdir(),LANG:'C'}});
      row.validationInputSha256=jsonDigest(input);
      row.validationCompileExitCode=run.status;
      row.validationCompileError=run.error?.code??null;
      if(run.error||run.status!==0){row.error='Supplemental compiler did not complete; see exit and timeout fields.';continue;}
      let output;
      try{output=JSON.parse(run.stdout);}catch{row.error='Supplemental compiler emitted invalid JSON.';continue;}
      const errors=arr(output.errors).filter(e=>e.severity==='error');
      if(errors.length){row.error=String(errors[0].message??'Compiler error').slice(0,1000);continue;}
      row.validationOutputSha256=jsonDigest(output);
      const expected=arr(bundle.artifacts).filter(a=>a.compilationUnitId===u.unitId&&sourceIsInScope(a.sourceName,auditScope)&&
        String(a.deployedBytecode??'').length>2);
      row.runtimeMatches=0;
      for(const a of expected){
        const q=output.contracts?.[a.sourceName]?.[a.contractName];
        if(q&&'0x'+q.evm?.deployedBytecode?.object===a.deployedBytecode&&'0x'+q.evm?.bytecode?.object===a.bytecode)row.runtimeMatches++;
      }
      row.expectedRuntimeMatches=expected.length;
      if(!expected.length||row.runtimeMatches!==expected.length){row.error='Supplemental compiler could not match every admitted in-scope creation and runtime artifact.';continue;}
      d={...d,input,output};
      row.buildInfoMode='ADDITIONAL_OUTPUT_ONLY_RUNTIME_MATCHED';
      names=Object.entries(d.output.contracts).flatMap(([s,c])=>Object.keys(c??{}).map(n=>({s,n,raw:c[n]})));
      if(names.some(x=>!x.raw.storageLayout||!d.output.sources[x.s]?.ast)){row.error='Supplemental compiler still omitted layout or AST.';continue;}
    }else row.buildInfoMode='NATIVE_EXACT_BUILD_INFO';
    const targetDir=path.join(stage,'unit-'+i);await fs.mkdir(targetDir,{recursive:true});
    const validationBytes=row.buildInfoMode==='NATIVE_EXACT_BUILD_INFO'?match.bytes:Buffer.from(JSON.stringify(d));
    row.validationBuildInfoSha256=sha(validationBytes);
    await fs.writeFile(path.join(targetDir,'build-info.json'),validationBytes);
    try{
      // The official API consumes only exact retained compiler build info; do not rebuild,
      // invoke project scripts, guess references or bypass storage checks.
      const excluded=[...new Set(names.filter(x=>!sourceIsInScope(x.s,auditScope)).map(x=>x.s))];
      const remaining=deadline-Date.now();
      if(remaining<=0){row.status='TIME_BUDGET_EXHAUSTED';continue;}
      const program="const fs=require('node:fs');const core=require('/opt/phase0-maintenance/node_modules/@openzeppelin/upgrades-core');const [dir,excluded,file]=process.argv.slice(1);core.validateUpgradeSafety(dir,undefined,undefined,{},undefined,JSON.parse(excluded)).then(r=>fs.writeFileSync(file,JSON.stringify({ok:r.ok,numTotal:r.numTotal,numPassed:r.numPassed,report:r.explain(false)}))).catch(e=>{console.error(String(e.message||e));process.exitCode=1;});";
      const resultFile=path.join(stage,'result-'+i+'.json');
      const raw=await runProcess({command:process.execPath,args:['-e',program,targetDir,JSON.stringify(excluded),resultFile],cwd:stage,timeoutMs:remaining,env:{...process.env,CI:'true',HOME:'/tmp'}});
      if(raw.timedOut||raw.exitCode!==0)throw Error(raw.timedOut?'Upgrade check exceeded time budget':String(raw.stderr??'').slice(-2000));
      const r=JSON.parse(await fs.readFile(resultFile,'utf8'));
      if(typeof r.ok!=='boolean'||!Number.isSafeInteger(r.numTotal)||!Number.isSafeInteger(r.numPassed)||r.numPassed<0||r.numTotal<r.numPassed)throw Error('Unexpected upgrade report format');
      row.numTotal=r.numTotal;row.numPassed=r.numPassed;
      row.implementationSafety=r.numTotal===0?'NO_CANDIDATE':r.ok?'PASS':'HAS_DIAGNOSTICS';
      row.storageComparison='NO_STORAGE_COMPATIBILITY_CLAIM_WITHOUT_BOUND_PREDECESSOR';
      row.report=r.report;
      row.status=r.numTotal===0?'NO_UPGRADEABLE_CONTRACTS_DETECTED':'COMPLETED';
      if(r.ok===false)report.detectors.push({unitId:u.unitId,kind:'UPGRADE_VALIDATION_REPORT',message:row.report,failedContractCount:r.numTotal-r.numPassed});
    }catch(e){row.status='VALIDATION_UNAVAILABLE';row.error=String(e?.message??e).slice(0,2000);}
  }
  report.findingCount=report.detectors.length;
  report.componentStatus=report.units.every(u=>u.status==='NO_UPGRADEABLE_CONTRACTS_DETECTED')?'NOT_APPLICABLE':report.units.every(u=>['COMPLETED','NO_UPGRADEABLE_CONTRACTS_DETECTED'].includes(u.status))?'COMPLETED':'PARTIAL';
  report.limitations.push('Only explicitly supported upgradeable contracts are validated. A missing prior implementation/reference never establishes storage compatibility. Native or matched-output validation build info is required; unavailable units remain visible.');
}
export async function collectMaintenanceChecks({request,build,bundle,projectRoot,auditScope,out}){
  const context={request,build,bundle,projectRoot,auditScope,out};
  const entries=[
    ['SOLIDITY_COMPILER_BUGS_v1.json','compiler-bugs',pin.compilerDatabase,r=>checkCompilerDatabase(r,bundle)],
    ['SOLHINT_v1.json','solhint',pin.solhint,r=>checkSolhint(r,context)],
    ['OPENZEPPELIN_UPGRADES_v1.json','openzeppelin-upgrades',pin.upgradesCore,r=>checkUpgrades(r,context)]
  ];
  for(const [file,engine,version,run] of entries){
    const report=baseReport(engine,version,request,bundle);
    try{await run(report);}catch(e){report.componentStatus='PARTIAL';report.limitations.push(String(e?.message??e).slice(0,2000));}
    await reportFile(out,file,report);
    console.error('[phase0-maintenance] '+engine+' '+report.componentStatus);
  }
}
