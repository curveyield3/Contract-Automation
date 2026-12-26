// Source-level formal checks only. Do not run user scripts or emit deployable bytecode.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { resolveCompiledSourceFile } from './phase0-compiled-source-resolve-v1.mjs';
import { sourceIsInScope } from './phase0-audit-scope-v1.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const library = '/opt/phase0-solvers/z3/lib';
const bounds = { totalMs: 115_000, perContractMs: 34_000, maxWorkers: 4, perQueryMs: 10_000, canaryQueryMs: 4_500, canaryWallMs: 15_000 };
const targets = ['assert','underflow','overflow','divByZero','popEmptyArray','outOfBounds','balance'];
const solverOptions = { engine:'chc',solvers:['z3'],showProvedSafe:true,showUnproved:true,showUnsupported:true };
const makeInput = (sources, settings, modelChecker) => ({
  language:'Solidity',sources,settings:{...settings,outputSelection:{'*':{'*':[]}},modelChecker},
});
const preview = v => String(v??'').slice(0,240).replace(/[\r\n]+/g,' ');
function run(bin,input,timeout,solverLibrary) {
  return new Promise(resolve=>{
    const child=execFile(bin,['--standard-json','--no-import-callback'],{
      encoding:'utf8',timeout,killSignal:'SIGKILL',maxBuffer:24*1024*1024,
      cwd:os.tmpdir(),env:{PATH:'/usr/bin:/bin',HOME:os.tmpdir(),LD_LIBRARY_PATH:solverLibrary,LANG:'C'},
    },(error,stdout)=>{
      if(error?.killed&&error.signal==='SIGKILL'&&error.code==null)
        return resolve({state:'TIMED_OUT',reason:'COMPILER_WALL_TIMEOUT',exitCode:null,signal:error.signal});
      if(error)return resolve({state:'FAILED',reason:typeof error.code==='string'?error.code:'COMPILER_EXIT',
        exitCode:typeof error.code==='number'?error.code:null,signal:error.signal??null});
      try{const output=JSON.parse(stdout);resolve({state:'OUTPUT',exitCode:0,diagnostics:output.errors??[]});}
      catch{resolve({state:'FAILED',reason:'INVALID_COMPILER_JSON',exitCode:0});}
    });
    child.stdin.on('error',()=>{}); // Exit/timeout is reported through execFile, not an unhandled EPIPE.
    child.stdin.end(JSON.stringify(input));
  });
}
const outcomeKind = d => {
  const m=d.message??'';
  if(d.severity==='error')return 'COMPILER_ERROR';
  if(/solver.+(?:not available|not found)|no Horn solver|analysis was not possible/i.test(m))return 'SOLVER_UNAVAILABLE';
  if(/is safe!?$/i.test(m))return 'PROVED';
  if(/might happen|could not prove|unproved|unknown|timed out|timeout/i.test(m))return 'UNRESOLVED';
  if(/happens here|violation found/i.test(m))return 'POSSIBLE_VIOLATION';
  if(d.severity==='warning'&&(/^(?:7737|8364|5188)$/.test(String(d.errorCode??''))||/not supported|unsupported|not implemented|does not (?:yet )?implement|assembly makes.*(?:spurious|unsupported)/i.test(m)))return 'MODEL_LIMITATION';
  return 'OTHER';
};
// Persist locations and result classes, not generated operational counterexample traces.
const limitedDiagnostic = (d, outcome) => ({outcome,code:d.errorCode??null,severity:d.severity??null,
  sourceLocation:d.sourceLocation??null,message:preview(String(d.message??'').split(/Counterexample|Transaction trace/i)[0])});
export async function collectSmtChecker({ request,build,bundle,projectRoot,auditScope,out },
  {compilerRoot=path.join(os.homedir(),'.svm'),solverLibrary=library}={}) {
  const started=Date.now();
  const report={schemaVersion:'curveyield-phase0-smtchecker-v1',engine:'SMTChecker',solver:'Z3 4.12.2',
    requiredByDefault:true,source:request.source,authoritativeFinding:false,
    reviewSourceIdentity:{repository:request.source.repository,commit:request.source.commit,requestId:request.requestId,
      archiveSha256Observed:request.source.archiveSha256,buildConfigurationDigestSha256:bundle.buildConfigurationDigestSha256},
    bounds,targets,componentStatus:'FAILED',findingCount:null,unitResults:[],
    limitations:['Only existing assertions and compiler verification targets. External calls are not trusted and CurveYield-specific invariants are not inferred.',
      'SMT result applies to a source model, not deployed bytecode; unsupported modeling and timeouts are reported as unresolved.']};
  const reportFile=path.join(out,'SMTCHECKER_v1.json');
  let persistQueue=Promise.resolve();
  const persist=()=>{
    // Capture a point-in-time snapshot and serialize writes from concurrent completions.
    const bytes=JSON.stringify({...report,elapsedMs:report.elapsedMs??(Date.now()-started)},null,2)+'\n';
    persistQueue=persistQueue.then(async()=>{await fs.writeFile(reportFile+'.tmp',bytes);await fs.rename(reportFile+'.tmp',reportFile);});
    return persistQueue;
  };
  try {
    if(build.status!=='completed'||!build.compilationUnits?.length)throw Error('ADMITTED_COMPILATION_UNITS_UNAVAILABLE');
    const probes=new Map();
    for(const [index,unit] of build.compilationUnits.entries()){
      const unitId=unit.unitId??'unit-'+(index+1);
      const r={unitId,compilerVersion:unit.compilerVersion??build.compilerVersion,compilerInputSha256:unit.compilerInputSha256??null,
        status:'FAILED',reason:null,sourceDigests:[],contracts:{},diagnostics:[],safetyCounts:{proved:0,possibleViolation:0,unresolved:0,modelLimitations:0}};
      report.unitResults.push(r);
      const unitStart=Date.now();
      try{
        const names=[...new Set([...Object.keys(unit.sourceAsts??{}),...Object.keys(unit.sourceContents??{}),...(unit.artifacts??[]).map(a=>a.sourceName)])].filter(Boolean).sort();
        const solidity=names.filter(n=>n.endsWith('.sol'));
        if(!solidity.length){
          if(!names.length){r.reason='UNIT_SOURCE_INVENTORY_UNAVAILABLE';continue;}
          r.status='NOT_APPLICABLE';r.reason='NO_SOLIDITY_SOURCE_IN_UNIT';continue;
        }
        for(const artifact of unit.artifacts??[]){
          const n=artifact.sourceName;
          if(n?.endsWith('.sol')&&sourceIsInScope(n,auditScope)&&typeof artifact.deployedBytecode==='string'&&/^0x[0-9a-fA-F_\$]{2,}$/.test(artifact.deployedBytecode)){
            const list=r.contracts[n]??(r.contracts[n]=[]);
            if(!list.includes(artifact.contractName))list.push(artifact.contractName);
          }
        }
        if(!Object.keys(r.contracts).length){
          if(!(unit.artifacts?.length)){r.reason='UNIT_CONTRACT_INVENTORY_UNAVAILABLE';continue;}
          r.status='NOT_APPLICABLE';r.reason='NO_IN_SCOPE_EXECUTABLE_SOLIDITY';continue;
        }
        const timeLeft=()=>bounds.totalMs-(Date.now()-started);
        if(timeLeft()<1000){r.status='TIMED_OUT';r.reason='TOTAL_ANALYZER_BUDGET_EXHAUSTED';continue;}
        const exact=/^v?(\d+\.\d+\.\d+)(?:\+commit\.[0-9a-f]{8}.*)?$/i.exec(String(r.compilerVersion??''));
        if(!exact){r.reason='EXACT_SOLIDITY_VERSION_UNAVAILABLE';continue;}
        const ver=exact[1],bin=path.join(compilerRoot,ver,'solc-'+ver);
        // Confirm an actual theorem was discharged with this compiler and solver;
        // a zero-exit CLI or empty diagnostics alone is never accepted as a scan.
        if(!probes.has(bin)){
          const canary=makeInput({'Phase0SolverCanary.sol':{content:'// SPDX-License-Identifier: MIT\npragma solidity ='+ver+'; contract Phase0SolverCanary { function f(uint x) external pure { require(x < 100); assert(x <= 100); } }'}},{},{...solverOptions,targets:['assert'],timeout:bounds.canaryQueryMs});
          const probe=await run(bin,canary,Math.min(bounds.canaryWallMs,timeLeft()),solverLibrary);
          probes.set(bin,{status:probe.state,reason:probe.reason??null,proved:probe.diagnostics?.some(d=>outcomeKind(d)==='PROVED')??false,
            diagnosticCodes:(probe.diagnostics??[]).map(d=>d.errorCode??null),exitCode:probe.exitCode??null});
        }
        r.solverCanary=probes.get(bin);
        if(!r.solverCanary.proved){r.reason='EXACT_COMPILER_SOLVER_CANARY_DID_NOT_PROVE';continue;}
        const sources=Object.create(null);
        for(const n of solidity){
          const content=typeof unit.sourceContents?.[n]==='string'?unit.sourceContents[n]:await fs.readFile(await resolveCompiledSourceFile(projectRoot,n),'utf8');
          sources[n]={content};r.sourceDigests.push({sourceName:n,sha256:digest(content)});
        }
        const settings={};
        for(const k of ['evmVersion','remappings','viaIR','optimizer','libraries','metadata'])if(unit.settings?.[k]!==undefined)settings[k]=unit.settings[k];

        r.contractResults=Object.entries(r.contracts).flatMap(([file,names])=>names.map(name=>({
          file,name,status:'PENDING',reason:null,diagnostics:[],attempts:[],
          safetyCounts:{proved:0,possibleViolation:0,unresolved:0,modelLimitations:0}
        })));
        report.componentStatus='IN_PROGRESS';
        await persist();
        let next=0;
        const work=async()=>{
          while(next<r.contractResults.length){
          const contractIndex=next++;
          const c=r.contractResults[contractIndex],{file,name}=c;
          const t=Date.now();
          c.status='FAILED';
          try{
            if(timeLeft()<1000){c.status='TIMED_OUT';c.reason='TOTAL_ANALYZER_BUDGET_EXHAUSTED';continue;}
            const modelChecker={...solverOptions,targets,timeout:bounds.perQueryMs,contracts:{[file]:[name]},extCalls:'untrusted'};
            const input=makeInput(sources,settings,modelChecker);
            c.analysisInputSha256=digest(JSON.stringify(input));
            const runAttempt=async cap=>{
              const began=Date.now(), limitMs=Math.min(cap,timeLeft());
              const tag=`unit=${index+1} contract=${contractIndex+1} attempt=1`;
              console.error(`[phase0-smt-progress] START ${tag} wall_ms=${limitMs}`);
              const tried=await run(bin,input,limitMs,solverLibrary);
              const elapsedMs=Date.now()-began;
              console.error(`[phase0-smt-progress] DONE ${tag} status=${tried.state} elapsed_ms=${elapsedMs}`);
              c.attempts.push({limitMs,elapsedMs,status:tried.state,reason:tried.reason??null,
                exitCode:tried.exitCode??null,signal:tried.signal??null});
              return tried;
            };
            const result=await runAttempt(bounds.perContractMs);
            c.exitCode=result.exitCode??null;c.signal=result.signal??null;
            if(result.state!=='OUTPUT'){c.status=result.state;c.reason=result.reason;continue;}
            c.diagnostics=result.diagnostics.map(d=>limitedDiagnostic(d,outcomeKind(d))).filter(d=>d.outcome!=='OTHER');
            for(const d of c.diagnostics){
              if(d.outcome==='PROVED')c.safetyCounts.proved++;
              if(d.outcome==='POSSIBLE_VIOLATION')c.safetyCounts.possibleViolation++;
              if(d.outcome==='UNRESOLVED')c.safetyCounts.unresolved++;
              if(d.outcome==='MODEL_LIMITATION')c.safetyCounts.modelLimitations++;
            }
            if(c.diagnostics.some(d=>['COMPILER_ERROR','SOLVER_UNAVAILABLE'].includes(d.outcome))){c.reason='SOURCE_MODEL_OR_SOLVER_FAILED';continue;}
            if(!c.safetyCounts.proved&&!c.safetyCounts.possibleViolation&&!c.safetyCounts.unresolved){
              c.status=c.safetyCounts.modelLimitations?'COMPLETED_WITH_LIMITATIONS':'NO_TARGET_RESULTS';
              c.reason=c.safetyCounts.modelLimitations?'MODEL_LIMITATIONS_WITHOUT_TARGET_RESULTS':'NO_PROOF_OR_TARGET_DIAGNOSTIC_EMITTED';continue;
            }
            c.status=(c.safetyCounts.unresolved||c.safetyCounts.modelLimitations)?'COMPLETED_WITH_LIMITATIONS':'COMPLETED';
            c.reason=c.status==='COMPLETED'?null:'UNRESOLVED_OR_ABSTRACTED_TARGETS';
          }finally {
            c.elapsedMs=Date.now()-t;
            for(const k of Object.keys(r.safetyCounts))r.safetyCounts[k]+=c.safetyCounts[k];
            await persist();
          }
          }
        };
        await Promise.all(Array.from({length:Math.min(bounds.maxWorkers,r.contractResults.length)},work));
        const states=r.contractResults.map(c=>c.status);
        r.status=states.every(x=>x==='COMPLETED')?'COMPLETED':
          states.every(x=>x.startsWith('COMPLETED'))?'COMPLETED_WITH_LIMITATIONS':
          states.some(x=>x.startsWith('COMPLETED'))?'PARTIAL':'INCOMPLETE';
        if(r.status!=='COMPLETED')r.reason='SEE_PER_CONTRACT_RESULTS';

      }catch(e){r.status='FAILED';r.reason='SOURCE_MODEL_INPUT_ERROR';r.error=preview(e.message);}
      finally {r.elapsedMs=Date.now()-unitStart;}
    }
    const states=report.unitResults.map(u=>u.status);
    report.componentStatus=states.every(x=>x==='NOT_APPLICABLE')?'NOT_APPLICABLE':
      states.every(x=>['COMPLETED','NOT_APPLICABLE'].includes(x))?'COMPLETED':
      states.every(x=>['COMPLETED','COMPLETED_WITH_LIMITATIONS','NOT_APPLICABLE'].includes(x))?'COMPLETED_WITH_LIMITATIONS':
      states.some(x=>x.startsWith('COMPLETED')||x==='PARTIAL')?'PARTIAL':'INCOMPLETE';
    const observed=report.unitResults.filter(r=>r.status.startsWith('COMPLETED')||r.status==='PARTIAL');
    report.findingCount=observed.length?observed.reduce((a,r)=>a+r.safetyCounts.possibleViolation,0):null;
  }catch(e){report.error=preview(e.message);}
  report.elapsedMs=Date.now()-started;
  await persist();
  return report;
}
