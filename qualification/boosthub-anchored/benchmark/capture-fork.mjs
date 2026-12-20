import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {AbiCoder,Contract,ContractFactory,Interface,JsonRpcProvider,JsonRpcSigner,MaxUint256,ZeroAddress,dataSlice,getBytes,hexlify,id,keccak256,solidityPackedKeccak256,toBeHex} from 'ethers';

const port=Number(process.env.PORT), E=process.env.EVIDENCE;
assert.ok(port>0 && E && process.env.TEST_CHAIN==='ethereum');
const p=new JsonRpcProvider('http://127.0.0.1:'+port,undefined,{cacheTimeout:-1});p.pollingInterval=30;
const {forkConfig,fork_config}=await p.send('anvil_nodeInfo',[]);
assert.ok(forkConfig||fork_config,'local Anvil must be a fork');
assert.equal((await p.getNetwork()).chainId,1n);
const pin=await p.getBlock(Number(process.env.FORK_BLOCK));
assert.equal(pin.hash,process.env.FORK_HASH);
const [admin,alice,bob,keeper]=await Promise.all([0,1,2,3].map(i=>p.getSigner(i)));
const C=JSON.parse(fs.readFileSync('compiled.json')), [abi,bytecode]=fs.readFileSync('gauge.jsonl','utf8').trim().split('\n'), A=JSON.parse(abi);
const enc=AbiCoder.defaultAbiCoder(), gas={gasLimit:5_000_000}, DAY=86400, P=14*DAY;
const ga=new Contract(process.env.GAUGE,['function staking_token() view returns(address)','function reward_tokens(uint256) view returns(address)','function balanceOf(address) view returns(uint256)'],p);
const W=new Contract(await ga.staking_token(),['function balanceOf(address) view returns(uint256)','function transfer(address,uint256) returns(bool)','function approve(address,uint256) returns(bool)'],p);
const reward=await ga.reward_tokens(0), want= W.target;
const record=(f,o)=>fs.appendFileSync(E+'/'+f,JSON.stringify(o,(_,v)=>typeof v==='bigint'?v.toString():v)+'\n');
const wait=async tx=>{
  for(let i=0;i<12;i++){
    let r;
    try {r=(await p.send('eth_getBlockReceipts',['latest'])).find(x=>x.transactionHash===tx.hash);}
    catch {}
    if(r) return r;
    try {r=await p.send('eth_getTransactionReceipt',[tx.hash]); if(r)return r;} catch {}
    await new Promise(r=>setTimeout(r,300));
  }
  throw Error('No receipt for '+tx.hash);
};
const d=async (name,args=[],gauge=false)=>{
  const a=gauge?A:C[name].abi, code=gauge?bytecode:'0x'+C[name].evm.bytecode.object;
  const c=await new ContractFactory(a,code,admin).deploy(...args,gas);
  const r=await wait(c.deploymentTransaction());assert.equal(r.status,'0x1');
  record('mock-claim-deployments.jsonl',{name,target:c.target,hash:r.transactionHash,runtimeHash:keccak256(await p.getCode(c.target))});
  return c;
};
const UNIT=10n**BigInt(await new Contract(want,['function decimals() view returns(uint8)'],p).decimals());
const GROSS=100n*UNIT, PRINCIPAL=20n*UNIT, NEW_PRINCIPAL=10n*UNIT, BOUNTY=UNIT, FEE=10n*UNIT, NET=GROSS-2n*BOUNTY-FEE;
const candidates=new Set();
for(let from=pin.number-99;from<=pin.number;from+=10){
  const logs=await p.getLogs({address:want,fromBlock:from,toBlock:Math.min(pin.number,from+9),topics:[id('Transfer(address,address,uint256)')]});
  for(const log of logs){candidates.add(dataSlice(log.topics[1],12));candidates.add(dataSlice(log.topics[2],12));}
}
let donor;
for(const a of [...candidates].reverse()){
  if(a!==ZeroAddress && a.toLowerCase()!==ga.target.toLowerCase() && await W.balanceOf(a) >= GROSS+PRINCIPAL+NEW_PRINCIPAL+UNIT){donor=a;break;}
}
assert.ok(donor,'no independent Want donor in pinned transfer log samples');
await p.send('anvil_setBalance',[donor,toBeHex(10n**20n)]);
await p.send('anvil_impersonateAccount',[donor]);
const funding=new JsonRpcSigner(p,donor);
const at=async t=>{await p.send('evm_setNextBlockTimestamp',[t]);await p.send('evm_mine',[]);return p.getBlock('latest');};

const prover=process.env.REVIEWED_FORK_PROVER;
const testProgramKey=process.env.FORK_PROGRAM_VKEY??toBeHex(0,32);
assert.match(testProgramKey,/^0x[0-9a-fA-F]{64}$/);
assert.equal(Boolean(prover),testProgramKey!==toBeHex(0,32));
for(const merkl of [true]){
  const branch=merkl?'indexed-merkl':'cumulative-eud';
  const reset=await p.send('evm_snapshot',[]);
  const dist=await d('MockDistributors'), hub=await d('BoostHub',[admin.address,ZeroAddress,dist.target]), ref=await d('StakeDaoCutoffReference',[admin.address]);
  const start=(await p.getBlock('latest')).timestamp+900, series=id('fork-only:'+branch);
  const l=await d('WantOwedLedger',[UNIT/100n,8,17,start,ref.target,series]);
  const imp=await d('StakeDAOGaugeOwed',[2n*UNIT],true);
  const init=new Interface(A).encodeFunctionData('initialize',[want,admin.address,reward,admin.address,l.target,hub.target,0,keeper.address,testProgramKey]);
  const proxy=await d('InitProxy',[imp.target,init]);
  const st=new Contract(proxy.target,A,admin);
  const activation=await wait(proxy.deploymentTransaction());
  const initHeight=Number(BigInt(activation.blockNumber));
  const originHeight=Number(await st.receipt_origin_parent_height());
  const originHash=await st.receipt_origin_parent();
  assert.equal(originHeight+1,initHeight,'receipt origin must immediately precede initialization');
  assert.equal((await p.getBlock(originHeight)).hash,originHash,'on-chain origin must match the fork header');
  assert.equal(await st.totalSupply(),0n,'fresh initialization must have zero receipt supply');
  record('proof-origin.jsonl',{initializationTx:activation.transactionHash,initHeight,originHeight,originHash,totalSupply:'0'});
  const ledger2=await d('WantOwedLedger',[UNIT/100n,8,17,start,ref.target,id('replacement:'+branch)]);
  const init2=new Interface(A).encodeFunctionData('initialize',[want,admin.address,reward,admin.address,ledger2.target,hub.target,0,keeper.address,toBeHex(0,32)]);
  const successor=new Contract((await d('InitProxy',[imp.target,init2])).target,A,admin);
  const parties={successor:successor.target,distributor:dist.target,hub:hub.target,staking:st.target,admin:admin.address,alice:alice.address,bob:bob.address,keeper:keeper.address,donor,gauge:ga.target};
  const state=async ()=>({
    want:Object.fromEntries(await Promise.all(Object.entries(parties).map(async ([k,a])=>[k,await W.balanceOf(a)]))),
    receipts:Object.fromEntries(await Promise.all(Object.entries(parties).filter(([k])=>['staking','admin','alice','bob','keeper','successor'].includes(k)).map(async ([k,a])=>[k,await st.balanceOf(a)]))),
    gaugeBacking:await ga.balanceOf(hub.target),supply:await st.totalSupply(),owed:await l.totalOwed(),queued:await l.queuedTotal(),
    period:await l.lastDistribution(),gross:await st.fundedWant(1),fundedAt:await st.fundedAt(1),fundingBounty:await st.fundingBounty(1),
    individuallyOwed:[await l.balanceOf(alice.address),await l.balanceOf(bob.address)],
    fundingDigest:await st.funding_digest(), successorSupply:await successor.totalSupply(),
    successorUser:await successor.balanceOf(bob.address), successorOwed:await ledger2.totalOwed(),
    activeDepositor:(await hub.approvedDepositors(0).catch(()=>[]))[0]??null
  });
  let count=0;
  const tx=async (action,send,status='0x1')=>{
    const before=await state(), t=await send(), r=await wait(t), after=await state();
    record('mock-claim-transactions.jsonl',{branch,action,expected:status,status:r.status,target:t.to,selector:t.data.slice(0,10),hash:t.hash,block:r.blockNumber,gas:BigInt(r.gasUsed),before,after});
    assert.equal(r.status,status,branch+': '+action);
    if(status==='0x0') assert.deepEqual(after,before,action+' must not change recorded state');
    count++;
    return {before,after};
  };
  const check=(field,actual,wanted)=>assert.equal(actual,wanted,branch+' '+field);
  const recordCutoff=async i=>{
    const h=await at(start+(i-1)*P);
    await tx('record cutoff '+i,()=>ref.record(series,i,h.number,h.hash,id(branch+':'+i),gas));
  };
  await tx('bind ledger',()=>l.bind(st.target,gas));
  await tx('bind replacement ledger',()=>ledger2.bind(successor.target,gas));
  await tx('register ledger wallets',()=>l.register([alice.address,bob.address],gas));
  await tx('configure real gauge',()=>hub.configurePIDs([[0,want,ga.target,st.target,true,'0x00000000',true]],gas));
  await tx('seed mock with real Want',()=>W.connect(funding).transfer(dist.target,GROSS,gas));
  await tx('seed Alice principal',()=>W.connect(funding).transfer(alice.address,PRINCIPAL,gas));
  await tx('approve staking',()=>W.connect(alice).approve(st.target,MaxUint256,gas));
  await tx('deposit for oneself and fund Bob',()=>st.connect(alice)['deposit(uint256,address)'](PRINCIPAL,bob.address,gas));
  await tx('transfer half to Alice',()=>st.connect(bob).transfer(alice.address,PRINCIPAL/2n,gas));
  await tx('set Want owner fee and gauge minimum',()=>st.set_harvest_settings(0,1000,reward,10n**32n,gas));
  await tx('underlying Want cannot be added to ordinary reward list',()=>st.add_reward(want,admin.address,gas),'0x0');
  await tx('admin cannot alter Want via ordinary reward distributor',()=>st.set_reward_distributor(want,admin.address,gas),'0x0');
  await tx('set claim and approval bounty',()=>st.set_claim_bounty(150,BOUNTY,gas));
  const firstHeader=await at(start-660);
  const firstHistoryBlock=originHeight+1;
  assert.ok(firstHeader.number>=firstHistoryBlock);
  await recordCutoff(1);
  await at(start+2*DAY);
  await tx('mid-window receipt transfer creates unequal lows',()=>st.connect(bob).transfer(alice.address,4n*UNIT,gas));
  await at(start+9*DAY);
  await tx('partial restoration does not erase minimum',()=>st.connect(alice).transfer(bob.address,UNIT,gas));
  const ix=merkl?17:0, epoch=merkl?1:0;
  const leaf=merkl?solidityPackedKeccak256(['uint256','address','uint256'],[ix,hub.target,GROSS]):keccak256(keccak256(enc.encode(['address','address','uint256'],[hub.target,want,GROSS])));
  await tx('publish test distributor parameters',()=>merkl?dist.newIndexed(want,leaf,gas):dist.newCumulative(leaf,gas));
  const proof=enc.encode(['address','uint256','uint256','uint256','bytes32[]'],[want,epoch,ix,GROSS,[]]);
  const key=keccak256(enc.encode(['address','address','bool','bytes32'],[dist.target,want,merkl,merkl?toBeHex(epoch,32):leaf]));
  await recordCutoff(2);
  const release=(await at(start+P+1800)).timestamp;
  await tx('record test distribution',()=>ref.recordDistribution(series,1,key,release,GROSS,gas));
  const minima=[[alice.address,10n*UNIT],[bob.address,6n*UNIT]];
  const expectedTotal=16n*UNIT;
  const rows=minima.map(([a,units])=>(BigInt(a)<<96n)|units).sort((a,b)=>a<b?-1:1);
  const batch=enc.encode(['uint256','uint256','uint256[]'],[1,expectedTotal,rows]);
  const late=start+P+3601;
  await at(late);
  await tx('no ledger credit without funded claim',()=>st.connect(keeper).updateLedger(false,batch,'0x',0,0,gas),'0x0');
  await tx('gauge-only rejects high threshold',()=>st.connect(alice).harvest(false,'0x','0x',gas),'0x0');
  const funded=await tx('mock distributor payout; exact production routing, restake and escrow',()=>st.connect(alice).harvest(merkl,proof,'0x',gas));
  check('gross',funded.after.gross,GROSS);
  check('bounty',funded.after.fundingBounty,BOUNTY);
  check('staking receipt escrow',funded.after.receipts.staking,GROSS-BOUNTY);
  check('gauge backing increment',funded.after.gaugeBacking-funded.before.gaugeBacking,GROSS-BOUNTY);
  check('underlying bounty increment',funded.after.want.alice-funded.before.want.alice,BOUNTY);
  check('mock paid all',funded.after.want.distributor,0n);
  check('staking no idle Want',funded.after.want.staking,0n);
  check('hub no idle Want',funded.after.want.hub,0n);
  check('not yet credited',funded.after.owed,0n);
  check('mock claim marker',merkl?await dist.isClaimed(want,ix):await dist.claimed(hub.target,want),merkl?true:GROSS);
  const coveredFrom=start-600, coveredThrough=Math.max(late,(await p.getBlock('latest')).timestamp);
  const boundary=await at(coveredThrough+1);
  const headers=[],receipts=[];
  for(let i=firstHistoryBlock;i<=boundary.number;i++){
    const n=toBeHex(i).replace(/^0x0+(?=[0-9a-f])/,'0x');
    const [h,r]=await Promise.all([p.send('eth_getBlockByNumber',[n,true]),p.send('eth_getBlockReceipts',[n])]);
    assert.ok(h && Array.isArray(r),'incomplete local block '+i);
    assert.equal(r.length,h.transactions.length,'receipt count '+i);
    if(headers.length)assert.equal(h.parentHash,headers.at(-1).hash,'broken parent link '+i);
    for(let j=0;j<r.length;j++){
      assert.equal(r[j].transactionHash,h.transactions[j].hash);
      assert.equal(r[j].blockHash,h.hash);
      assert.equal(Number(BigInt(r[j].transactionIndex)),j);
    }
    headers.push(h);receipts.push(r);
  }
  assert.equal(headers[0].parentHash,originHash,'first captured block must be the proxy origin child');
  assert.equal(Number(BigInt(headers[0].number)),initHeight);
  assert.equal(headers.at(-1).hash,boundary.hash,'terminal header must match the independently read fork tip');
  assert.ok(Number(BigInt(headers[0].timestamp))<=coveredFrom);
  assert.ok(Number(BigInt(headers.at(-1).timestamp))>=coveredThrough);
  assert.ok(coveredThrough-coveredFrom>=P+1800 && coveredThrough>=start+P+600);
  assert.ok(Number(await st.fundedAt(1))<=coveredThrough);
  const verifier=process.env.FORK_OFFICIAL_SP1;
  assert.match(verifier,/^0x[0-9a-fA-F]{40}$/);
  const v=new Contract(verifier,['function VERSION() view returns(string)','function VERIFIER_HASH() view returns(bytes32)','function verifyProof(bytes32,bytes,bytes) view'],p);
  assert.equal(await v.VERSION(),process.env.FORK_OFFICIAL_SP1_VERSION);
  if(prover)assert.equal(await v.VERSION(),'v6.1.0','public proof lane refuses old verifier');
  const [cutoffOpening,cutoffClosing]=await Promise.all([1,2].map(async i=>{
    const [n,hash,proposal]=await ref.cutoffs(series,i);
    return {number:Number(n),hash,proposal};
  }));
  const [, , ,submitAfter]=await l.nextLedgerPeriod();
  const window=await l.publicWindowDigest(coveredFrom,coveredThrough), fundedAt=Number(await st.fundedAt(1));
  const expectedCommitment=keccak256(enc.encode(
    ['uint256','address','address','uint256','bytes32','bytes32','uint256','uint256','uint256','address','bytes32'],
    [1,st.target,l.target,fundedAt,window,key,GROSS,BOUNTY,FEE,admin.address,keccak256(batch)]));
  const metadata={cutoffOpening,cutoffClosing,submitAfter:Number(submitAfter),expectedCommitment,kind:'isolated-Anvil-Ethereum',canonicalForkBase:{number:pin.number,hash:pin.hash},
    sourceMode:process.env.FORK_SOURCE_MODE,verifier,version:await v.VERSION(),vendorHash:await v.VERIFIER_HASH(),runtimeHash:keccak256(await p.getCode(verifier)),
    staking:st.target,ledger:l.target,hub:hub.target,distributor:dist.target,want,series,period:1,
    start,end:start+P,coveredFrom,coveredThrough,gross:GROSS.toString(),fee:FEE.toString(),fundingBounty:BOUNTY.toString(),
    feeReceiver:admin.address,expectedEvidence:batch,expectedMinima:minima.map(([address,units])=>[address,units.toString()]),expectedTotal:expectedTotal.toString(),programVKey:testProgramKey,fundingKey:key,
    fundedAt:Number(await st.fundedAt(1)),fundingDigest:await st.funding_digest(),
    publicWindowDigest:await l.publicWindowDigest(coveredFrom,coveredThrough)};
  fs.writeFileSync(E+'/fork-history.json',JSON.stringify({metadata,headers,receipts}));
  const observedAnchor={firstParent:originHash,terminal:boundary.hash,anchorHeight:originHeight,terminalHeight:boundary.number,scope:'isolated Anvil fork; not canonical Ethereum finality'};
  fs.writeFileSync(E+'/observed-anchor.json',JSON.stringify(observedAnchor,null,2));
  fs.writeFileSync(E+'/fork-history-summary.json',JSON.stringify({historyBlocks:headers.length,receipts:receipts.flat().length,metadata,proofGenerated:false,publicLedgerUpdated:false},null,2));
  if(!prover){
    console.log('Fork history captured. No application proof or ledger update represented by this result.');
    await p.destroy(); process.exit(0);
  }
  // The candidate uses native BLOCKHASH for a recent ancestor. Verify
  // this independently from the local RPC and leave fork state unmodified.
  const confirmedTerminal=await p.getBlock(boundary.number);
  const systemHash=confirmedTerminal.hash;
  assert.equal(systemHash,boundary.hash,'fork terminal changed after capture');
  record('proof-stage.jsonl',{stage:'terminal ancestor observed',expected:boundary.hash,
    terminalHeight:boundary.number,actual:systemHash,ok:true});
  const expectedJournal=enc.encode(['bytes32','bytes32','bytes32','uint256'],
    [expectedCommitment,systemHash,originHash,originHeight]);
  const ms=Number(process.env.FORK_PROVER_TIMEOUT_MS??610_000);
  assert.ok(Number.isInteger(ms)&&ms>0&&ms<=610_000,'invalid prover deadline');
  const child=spawnSync(prover,[E+'/fork-history.json',E+'/observed-anchor.json',E+'/app-proof.json'],
    {stdio:'inherit',timeout:ms});
  record('proof-stage.jsonl',{stage:'application prover',status:child.status,signal:child.signal,error:child.error?.code??null});
  assert.equal(child.status,0,'approved application prover did not complete');
  const q=JSON.parse(fs.readFileSync(E+'/app-proof.json','utf8'));
  assert.equal(q.programVKey.toLowerCase(),testProgramKey.toLowerCase());
  assert.equal(q.publicValues,expectedJournal,'prover must commit exact staking, terminal, and origin words');
  assert.match(q.proof,/^0x(?:[0-9a-fA-F]{2}){5,1024}$/);
  await v.verifyProof(testProgramKey,expectedJournal,q.proof);
  record('proof-stage.jsonl',{stage:'official fork verifier',address:verifier,programVKey:testProgramKey,publicValues:expectedJournal,accepted:true});
  await tx('public ledger approval through exact SP1 verifier',()=>st.connect(keeper).updateLedgerAnchored(batch,q.proof,coveredFrom,coveredThrough,boundary.number,gas));
  await tx('repeat already funded claim reverts',()=>st.connect(alice).harvest(merkl,proof,'0x',gas),'0x0');
  const handoff=async ()=>{
    const switched=await tx('switch approved depositor with unreleased Want receipts',()=>hub.configurePIDs([[0,ZeroAddress,ZeroAddress,successor.target,true,'0x00000000',true]],gas));
    check('successor active',switched.after.activeDepositor,successor.target);
    check('no moved gauge principal during switch',switched.after.gaugeBacking,switched.before.gaugeBacking);
    check('old funded record unchanged',switched.after.gross,GROSS);
    check('old receipt escrow unchanged',switched.after.receipts.staking,GROSS-BOUNTY);
    check('no successor receipt supply',switched.after.successorSupply,0n);
    check('successor ledger empty',switched.after.successorOwed,0n);
    check('old depositor no longer approved',await hub.isApprovedDepositor(0,st.target),false);
    await tx('disable minimum so retired harvest reaches Hub authorization',()=>st.set_harvest_settings(0,1000,ZeroAddress,0,gas));
    await tx('retired gauge harvest denied',()=>st.connect(alice).harvest(false,'0x','0x',gas),'0x0');
    await tx('fund test of retired deposit denial',()=>W.connect(funding).transfer(alice.address,UNIT,gas));
    await tx('retired deposit denied',()=>st.connect(alice)['deposit(uint256)'](UNIT,gas),'0x0');
  };
  const queued=await state();
  check('queued pot',queued.queued,GROSS-BOUNTY);
  check('approval not yet claimable',queued.owed,0n);
  if(merkl) await handoff();
  await tx('premature application reverts',()=>st.connect(bob).harvest(false,'0x',batch,gas),'0x0');
  await recordCutoff(merkl?3:5);
  const applied=await tx('activate at additional real fork cutoff',()=>st.connect(bob).harvest(false,'0x',batch,gas));
  check('owner receipts',applied.after.receipts.admin,FEE);
  check('keeper receipts',applied.after.receipts.keeper,BOUNTY);
  check('net ledger owed',applied.after.owed,NET);
  check('gross cleared',applied.after.gross,0n);
  check('queue cleared',applied.after.queued,0n);
  for(const [role,signer] of [['alice',alice],['bob',bob]]){
    const claim=await tx(role+' claims funded receipts',()=>st.connect(signer)['claim_rewards()'](gas));
    check(role+' receives no underlying at claim',claim.after.want[role],claim.before.want[role]);
    check(role+' net receipts',claim.after.receipts[role]-claim.before.receipts[role],role==='alice'?55n*UNIT:33n*UNIT);
  }
  const afterClaim=await state();
  check('all credits consumed',afterClaim.owed,0n);
  check('escrow empty',afterClaim.receipts.staking,0n);
  await tx('Alice repeat claim',()=>st.connect(alice)['claim_rewards()'](gas));
  check('repeat does not pay allocated receipts twice',(await state()).receipts.alice,afterClaim.receipts.alice);
  await tx('fund replacement user',()=>W.connect(funding).transfer(bob.address,NEW_PRINCIPAL,gas));
  await tx('approve replacement staking',()=>W.connect(bob).approve(successor.target,MaxUint256,gas));
  const newDeposit=await tx('replacement deposits without taking retired allocation',()=>successor.connect(bob)['deposit(uint256,address)'](NEW_PRINCIPAL,bob.address,gas));
  check('replacement owned receipts',newDeposit.after.successorUser,NEW_PRINCIPAL);
  check('new custody backing added',newDeposit.after.gaugeBacking-newDeposit.before.gaugeBacking,NEW_PRINCIPAL);
  for(const [role,signer] of [['alice',alice],['bob',bob],['admin',admin],['keeper',keeper]]){
    const amount=await st.balanceOf(signer.address);
    const wd=await tx(role+' full exit to real Want',()=>st.connect(signer)['withdraw(uint256)'](amount,gas));
    check(role+' exact post-withdraw Want',wd.after.want[role]-wd.before.want[role],amount);
    check(role+' receipt zero',wd.after.receipts[role],0n);
  }
  check('retired exits leave successor fully backed',(await state()).gaugeBacking,NEW_PRINCIPAL);
  const newExit=await tx('successor still fully withdrawable',()=>successor.connect(bob)['withdraw(uint256)'](NEW_PRINCIPAL,gas));
  check('successor withdrawal passes through exact underlying',newExit.after.want.bob-newExit.before.want.bob,NEW_PRINCIPAL);
  check('successor supply zero',newExit.after.successorSupply,0n);
  const final=await state();
  for(const k of ['supply','gaugeBacking','owed','queued'])check('final '+k,final[k],0n);
  record('mock-claim-result.jsonl',{branch,sourceBlock:pin.number,sourceHash:pin.hash,gauge:ga.target,want,staking:st.target,hub:hub.target,distributor:dist.target,ledger:l.target,qualifier:ref.target,grossWholeWant:GROSS/UNIT,transactions:count,fullExits:5,staleLedger:!merkl,approvedDepositorSwitch:merkl?'after approval':'before late approval',final,note:'Real pinned gauge and Want; ABI mock only at upstream claim distributor; usable only for isolated fork history.',proofGenerated:true,publicLedgerUpdated:true});
  assert.equal(await p.send('evm_revert',[reset]),true);
}

