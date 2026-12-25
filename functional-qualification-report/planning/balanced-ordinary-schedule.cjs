'use strict';
// Data-only planner for explicitly approved, fixture-only ordinary QA scenarios.
// No ABI introspection, RPC, executable code, arbitrary addresses, or runner activation.
const assert = require('node:assert/strict');
const clone = value => JSON.parse(JSON.stringify(value));
function seeded(seed) {
  assert(Number.isSafeInteger(seed), 'seed must be a safe integer');
  let state = (seed >>> 0) || 1;
  return n => { assert(Number.isSafeInteger(n) && n>0); state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state>>>0) % n; };
}
function shuffled(xs, rnd) {
  const out = [...xs]; for (let i=out.length-1;i>0;i--) {const j=rnd(i+1);[out[i],out[j]]=[out[j],out[i]];} return out;
}
const nonempty = x => typeof x === 'string' && x.trim().length>0;
function validateInputSet(set) {
  assert(Array.isArray(set), 'approved input variants must be whole tuples');
  // Values are literal JSON or a named, explicitly bounded integer range.
  // Correlated values must be supplied together as explicit approved tuples.
  for (const arg of set) {
    if (arg && typeof arg==='object' && !Array.isArray(arg) && Object.hasOwn(arg,'approvedIntegerRange')) {
      const r=arg.approvedIntegerRange; assert(r && Object.keys(arg).length===1);
      for(const k of ['min','max','step']) assert(typeof r[k]==='string' && /^-?\d+$/.test(r[k]), 'integer range uses exact decimal strings');
      const min=BigInt(r.min),max=BigInt(r.max),step=BigInt(r.step); assert(min<=max && step>0n);
      assert(nonempty(r.basis), 'range requires a documented ordinary-domain basis');
      assert((max-min)/step < 0xffffffffn, 'explicit interval too large: use narrower approved ranges');
    }
  }
}
function materialize(tuple, rnd) {
  return tuple.map(arg => {
    if(arg && typeof arg==='object' && !Array.isArray(arg) && Object.hasOwn(arg,'approvedIntegerRange')) {
      const r=arg.approvedIntegerRange, min=BigInt(r.min),step=BigInt(r.step),n=Number((BigInt(r.max)-min)/step+1n);
      return String(min + BigInt(rnd(n))*step);
    }
    return clone(arg);
  });
}
// A context read is approved metadata belonging to one particular transaction.
// Its values are copied, not sampled or executed. For transaction-specific
// arguments, use literal JSON or an explicit symbolic transaction reference.
// The future runner is responsible for resolving any references and confirming
// actual preconditions before executing the authorized fixture transaction.
function validateContextReads(s) {
  if(s.contextReads===undefined)return {preflight:[],readback:[]};
  assert(s.kind==='transaction',`context reads belong to a transaction: ${s.id}`);
  const m=s.contextReads;
  assert(m && !Array.isArray(m) && Array.isArray(m.preflight) && Array.isArray(m.readback),`contextReads requires preflight/readback arrays: ${s.id}`);
  const ids=new Set();
  for(const phase of ['preflight','readback'])for(const read of m[phase]){
    assert(read && read.approved===true && nonempty(read.id)&&!ids.has(read.id)&&nonempty(read.functionId)&&nonempty(read.actorRole)&&nonempty(read.purpose)&&Array.isArray(read.inputs),`unapproved/incomplete/duplicate ${phase} context read: ${s.id}`);
    ids.add(read.id);
    assert(!read.inputs.some(arg=>arg&&typeof arg==='object'&&Object.hasOwn(arg,'approvedIntegerRange')),`context reads must preserve exact approved inputs, not randomized ranges: ${s.id}/${read.id}`);
  }
  return clone(m);
}
function standaloneReadReason(s){
  if(s.kind!=='read')return null;
  if(!['one_time_fixture_initialization','one_time_fixture_metadata'].includes(s.readPolicy)||!nonempty(s.readPurpose))return 'context-free read: attach approved preflight/readback to its neighboring transaction, or declare one-time fixture initialization/metadata and purpose';
  if(s.inputVariants.length!==1||s.inputVariants[0].some(arg=>arg&&typeof arg==='object'&&Object.hasOwn(arg,'approvedIntegerRange')))return 'one-time fixture initialization/metadata read requires one fixed approved input tuple; no randomized arguments';
  if(s.expectedOutcome!=='success')return 'one-time fixture initialization/metadata read must declare successful ordinary metadata observation';
  return null;
}
function plan(input, {seed=20261225,target=1000}={}) {
  assert(input.schema==='ordinary-fixture-scenarios-v1' && input.scope==='ISOLATED_FIXTURE_ONLY', 'explicit fixture-only manifest required');
  assert(Number.isSafeInteger(target)&&target>=1000&&target<=5000, 'transaction target must be 1000–5000');
  assert(Array.isArray(input.scenarios)); const rnd=seeded(seed), source=[...input.scenarios];
  const byId=new Map(); for(const s of source){assert(nonempty(s.id)&&!byId.has(s.id),'missing or duplicate scenario ID');assert(Number.isSafeInteger(s.stage)&&s.stage>=0,'explicit lifecycle stage required');assert(Array.isArray(s.dependsOn??[])&&Array.isArray(s.repeatDependsOn??[]));byId.set(s.id,s);}
  const skipped=new Map(), eligible=[];
  for(const s of source){
    const reason=s.approved!==true?'not explicitly approved':s.scope!=='ISOLATED_FIXTURE_ONLY'?'not fixture-only':s.executable!==true?(s.reason||'not executable'):!nonempty(s.functionId)||!nonempty(s.actorRole)?'missing explicit operation or authorized role':!Array.isArray(s.inputVariants)||s.inputVariants.length===0?'no approved input tuple':!Array.isArray(s.preconditions)||s.preconditions.length===0?'no declared preconditions':!['success','expected_rejection'].includes(s.expectedOutcome)?'no supported ordinary outcome':!['transaction','read'].includes(s.kind)?'no declared operation kind':standaloneReadReason(s);
    if(reason){skipped.set(s.id,reason);continue;}
    for(const variant of s.inputVariants)validateInputSet(variant);
    validateContextReads(s);
    for(const depId of s.dependsOn??[]){const dep=byId.get(depId);assert(dep,`unknown dependency ${depId}`);assert(dep.stage<=s.stage,`dependency ${depId} occurs in a later stage`);}
    eligible.push(s);
  }
  let changed=true;while(changed){changed=false;for(const s of eligible){if(skipped.has(s.id))continue;const dep=(s.dependsOn??[]).find(d=>skipped.has(d));if(dep){skipped.set(s.id,`prerequisite ${dep} skipped`);changed=true;}}}
  const accepted=eligible.filter(s=>!skipped.has(s.id));
  let repeatable=accepted.filter(s=>s.kind==='transaction'&&s.expectedOutcome==='success'&&s.repeatable===true&&nonempty(s.repeatabilityBasis));
  let removed=true;while(removed){removed=false;const ids=new Set(repeatable.map(s=>s.id));repeatable=repeatable.filter(s=>{for(const d of s.repeatDependsOn??[]){const dep=byId.get(d);assert(dep&&dep.stage===s.stage,`same-round dependency ${d} must be in the same lifecycle stage`);if(!ids.has(d)){removed=true;return false;}}return true;});}
  const baselineTx=accepted.filter(s=>s.kind==='transaction').length,min=baselineTx+repeatable.length*4,max=baselineTx+repeatable.length*5;
  const desired5=Math.min(repeatable.length,Math.max(0,target-min));
  const extra5=new Set();while(extra5.size<desired5){const ready=repeatable.filter(s=>!extra5.has(s.id)&&(s.repeatDependsOn??[]).every(d=>extra5.has(d)));if(!ready.length)break;extra5.add(ready[rnd(ready.length)].id);}
  const repeatsById=new Map(repeatable.map(s=>[s.id,extra5.has(s.id)?5:4]));
  const rows=[], done=new Set(), scenarioCounts={},functionCounts={};
  function emit(remaining,round){
    let pending=[...remaining];
    while(pending.length){
      const ids=new Set(pending.map(s=>s.id));
      const ready=pending.filter(s=>(s.dependsOn??[]).every(d=>done.has(`${d}/0`)&&(!ids.has(d)||done.has(`${d}/${round}`)))&&(round===0||(s.repeatDependsOn??[]).every(d=>done.has(`${d}/${round}`))));
      if(!ready.length)throw Error(`cyclic or unsatisfied declared dependencies in stage ${pending[0].stage}, round ${round}`);
      const metadataReady=ready.filter(s=>s.kind==='read').sort((a,b)=>a.id.localeCompare(b.id));
      const s=metadataReady[0]??ready[rnd(ready.length)];pending=pending.filter(t=>t.id!==s.id);
      const row={id:`${s.id}/${round}`,scenarioId:s.id,functionId:s.functionId,actorRole:s.actorRole,stage:s.stage,round,kind:s.kind,expectedOutcome:s.expectedOutcome,inputs:s.kind==='read'?clone(s.inputVariants[0]):materialize(s.inputVariants[rnd(s.inputVariants.length)],rnd),...(s.kind==='transaction'?{contextReads:validateContextReads(s)}:{readPolicy:s.readPolicy,readPurpose:s.readPurpose}),preconditions:clone(s.preconditions),requires:[...(s.dependsOn??[]).map(d=>`${d}/0`),...(round>0?[`${s.id}/${round-1}`,...(s.repeatDependsOn??[]).map(d=>`${d}/${round}`),...(s.dependsOn??[]).filter(d=>accepted.find(t=>t.id===d)?.stage===s.stage&&(repeatsById.get(d)??0)>=round).map(d=>`${d}/${round}`)]:[])], status:'PLANNED_NOT_EXECUTED'};
      assert(row.requires.every(d=>done.has(d)),`dependency must precede row ${row.id}`); rows.push(row);done.add(row.id);
      for(const [counts,k] of [[scenarioCounts,s.id],[functionCounts,s.functionId]]){counts[k]??={directed:0,randomized:0,transactions:0,reads:0};counts[k][round?'randomized':'directed']++;counts[k][s.kind==='transaction'?'transactions':'reads']++;}
    }
  }
  for(const stage of [...new Set(accepted.map(s=>s.stage))].sort((a,b)=>a-b)){
    const group=accepted.filter(s=>s.stage===stage);emit(group,0);
    for(let round=1;round<=5;round++)emit(group.filter(s=>(repeatsById.get(s.id)??0)>=round),round);
  }
  const tx=rows.filter(r=>r.kind==='transaction').length,randomized=rows.filter(r=>r.kind==='transaction'&&r.round>0).length;
  const plannedContextualReads=rows.reduce((n,r)=>n+(r.contextReads?.preflight.length??0)+(r.contextReads?.readback.length??0),0);
  return {schema:'ordinary-fixture-schedule-v1',scope:input.scope,seed,target,summary:{scenariosProvided:source.length,eligibleScenarios:accepted.length,eligibleRepeatableTransactions:repeatable.length,skippedScenarios:skipped.size,baselineTransactions:baselineTx,randomizedTransactions:randomized,plannedTransactions:tx,plannedReads:rows.length-tx,plannedStandaloneMetadataReads:rows.length-tx,plannedContextualReads,plannedReadMetadataTotal:rows.length-tx+plannedContextualReads,randomizedFraction:tx?randomized/tx:0,minWith4Repetitions:min,maxWith5Repetitions:max,shortfallTo1000:Math.max(0,1000-tx),shortfallToTarget:Math.max(0,target-tx),excessOver5000:Math.max(0,tx-5000),targetDifference:tx-target,executedTransactions:0,nonRepeatedEligible:accepted.filter(s=>!repeatsById.has(s.id)).map(s=>({id:s.id,reason:s.kind==='read'?'explicit one-time fixture initialization/metadata; not counted toward transaction target':s.expectedOutcome!=='success'?'directed expected rejection only':s.repeatable!==true?'not approved as repeatable':!nonempty(s.repeatabilityBasis)?'repeatability basis missing':'same-round repeated prerequisite not eligible'}))},skipped:[...skipped].map(([scenarioId,reason])=>({scenarioId,reason})),distribution:{byScenario:scenarioCounts,byFunction:functionCounts},rows};
}
module.exports={plan};
