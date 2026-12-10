"use strict";
const fs=require("node:fs"), assert=require("node:assert/strict"), path=require("node:path");
const {JsonRpcProvider,Interface,Contract,solidityPacked,concat,zeroPadValue,toBeHex,keccak256,ZeroAddress}=require(process.env.ETHERS_PATH);
const q=JSON.parse(fs.readFileSync(process.argv[2],"utf8")), a=q.addresses;
const rpc="http://127.0.0.1:8545";
const p=new JsonRpcProvider(rpc,1,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1});
const out=process.argv[3], evidence={scope:q.scope,block:q.block,blockHash:q.blockHash,sourceTransactions:q.sourceTransactions,commit:process.env.GITHUB_SHA,checks:[],runs:[],status:"INCOMPLETE"};
const save=()=>fs.writeFileSync(out,JSON.stringify(evidence,(_,v)=>typeof v==="bigint"?v.toString():v,2));
const check=(name,ok,detail)=>{evidence.checks.push({name,ok:!!ok,detail});save();assert.ok(ok,name);};
const addr=x=>x.toLowerCase();
const abiSafe=new Interface(["function execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes) returns(bool)","function nonce() view returns(uint256)","function getOwners() view returns(address[])","function getThreshold() view returns(uint256)","event ExecutionSuccess(bytes32 indexed txHash,uint256 payment)"]);
const abiMulti=new Interface(["function multiSend(bytes)"]);
const abiERC=new Interface(["function balanceOf(address) view returns(uint256)","function totalSupply() view returns(uint256)","event Transfer(address indexed from,address indexed to,uint256 value)"]);
const reads=new Interface(["function owner() view returns(address)","function feeRecipient() view returns(address)","function isIrmEnabled(address) view returns(bool)","function isLltvEnabled(uint256) view returns(bool)","function splitter() view returns(address)","function approvedFactory(address) view returns(bool)","function poLDepositShareBps() view returns(uint16)","function cyvlSdtPoLContract() view returns(address)","function vaults(uint256) view returns(address)","function getPricePerFullShare() view returns(uint256)","function totalAssets() view returns(uint256)","function balance() view returns(uint256)","function getAPY() view returns(uint256)","function merkleRoot(address) view returns(bytes32)","function allowance(address,address) view returns(uint256)"]);
async function read(to,iface,fn,args=[]){const data=iface.encodeFunctionData(fn,args);try{const result=await p.call({to,data});return iface.decodeFunctionResult(fn,result)[0]}catch(e){const detail={to,fn,args:args.map(String),code:e.code,shortMessage:e.shortMessage,rpcError:e.info?.error?.message,rpcData:e.info?.error?.data};evidence.failedRead=detail;save();throw new Error("accounting/state read failed: "+JSON.stringify(detail,(_,v)=>typeof v==="bigint"?v.toString():v).slice(0,1800));}}
async function r(to,fn,args=[]){return read(to,reads,fn,args)}
async function bal(token,account){return read(token,abiERC,"balanceOf",[account])}
const tokens=[a.sdt,a.sdcrv,a.sdfxn,a.cyvl,a.sdtv,a.crvv,a.fxnv];
const accountMap={
 [a.sdt]:[q.safe,a.locker,a.pol,a.sdtv,a.sdts],
 [a.sdcrv]:[q.safe,a.crvv,a.crvs,a.crvstk,a.hub],
 [a.sdfxn]:[q.safe,a.fxnv,a.fxns,a.fxnstk,a.hub],
 [a.cyvl]:[q.safe,a.locker,a.pol],
 [a.sdtv]:[q.safe,a.pol],
 [a.crvv]:[q.safe],
 [a.fxnv]:[q.safe]
};
async function accounting(){const b={},supply={},pps={},assets={},allowances={};for(const t of tokens){b[t]={};for(const x of accountMap[t])b[t][x]=await bal(t,x);supply[t]=await read(t,abiERC,"totalSupply");}for(const v of [a.sdtv,a.crvv,a.fxnv]){pps[v]=await r(v,"getPricePerFullShare");assets[v]=await r(v,v===a.fxnv?"balance":"totalAssets");}for(const [t,v] of [[a.sdt,a.locker],[a.sdt,a.sdtv],[a.sdcrv,a.crvv],[a.sdfxn,a.fxnv]])allowances[t+":"+v]=await r(t,"allowance",[q.safe,v]);return {b,supply,pps,assets,allowances};}
function transfers(receipt){const arr=[];for(const log of receipt.logs){try{let v=abiERC.parseLog(log);if(v?.name==="Transfer")arr.push({token:addr(log.address),from:addr(v.args[0]),to:addr(v.args[1]),amount:v.args[2]});}catch{}}return arr;}
function reconcile(before,after,logs,label){for(const t of tokens){for(const x of accountMap[t]){let d=0n;for(const l of logs){if(l.token!==t)continue;if(l.to===x)d+=l.amount;if(l.from===x)d-=l.amount;}assert.equal(after.b[t][x]-before.b[t][x],d,label+" token delta "+t+" "+x);}let m=0n;for(const l of logs)if(l.token===t){if(l.from===ZeroAddress)m+=l.amount;if(l.to===ZeroAddress)m-=l.amount;}assert.equal(after.supply[t]-before.supply[t],m,label+" supply delta "+t);}}
function pack(actions){return concat(actions.map(x=>solidityPacked(["uint8","address","uint256","uint256","bytes"],[x.operation,x.to,x.value,(x.data.length-2)/2,x.data])));}
async function rpcBound(method,params,timeout){const response=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(timeout)});const body=await response.json();if(body.error)throw Error(method+": "+JSON.stringify(body.error).slice(0,1600));return body.result;}
async function execute(to,data,operation,label){const sig=concat([zeroPadValue(q.owner,32),zeroPadValue("0x00",32),"0x01"]);const payload=abiSafe.encodeFunctionData("execTransaction",[to,0,data,operation,0,0,0,ZeroAddress,ZeroAddress,sig]);const tx={from:q.owner,to:q.safe,data:payload,value:"0x0"};console.log("BEGIN",label,"bytes",(data.length-2)/2);const gas=process.env.TWO_TRIAL==="1"&&!q.maintenancePriority?16777216n:16000000n;const nonce=await rpcBound("eth_getTransactionCount",[q.owner,"latest"],15000);const block=await rpcBound("eth_getBlockByNumber",["latest",false],15000);const gasPrice=toBeHex(BigInt(block.baseFeePerGas||"0x0")*2n+1000000000n);const hash=await rpcBound("eth_sendTransaction",[{...tx,nonce,gas:toBeHex(gas),gasPrice}],180000);console.log("SENT",label,hash,"nonce",nonce);let receipt=await rpcBound("eth_getTransactionReceipt",[hash],15000);if(!receipt){console.log("PENDING",label,JSON.stringify(await rpcBound("eth_getTransactionByHash",[hash],15000), (k,v)=>k==="input"?undefined:v));await rpcBound("evm_mine",[],180000);receipt=await rpcBound("eth_getTransactionReceipt",[hash],15000);}assert.ok(receipt,label+" receipt timeout");receipt={...receipt,status:Number(BigInt(receipt.status)),gasUsed:BigInt(receipt.gasUsed)};console.log("RECEIPT",label,receipt.status,receipt.gasUsed.toString());assert.equal(receipt.status,1,label+" receipt status");assert.ok(receipt.logs.some(l=>addr(l.address)===q.safe&&l.topics[0]===abiSafe.getEvent("ExecutionSuccess").topicHash),label+" Safe success event");return {label,hash,gas:receipt.gasUsed,gasLimit:gas,transfers:transfers(receipt)};}
async function coreChecks(){for(const t of [a.morpho,a.gov,a.splitter,a.adaptive,a.factory])check("deployed "+t,(await p.getCode(t))!=="0x",{bytes:((await p.getCode(t)).length-2)/2});check("Morpho owner",addr(await r(a.morpho,"owner"))===a.gov);check("fee recipient",addr(await r(a.morpho,"feeRecipient"))===a.splitter);check("governance splitter",addr(await r(a.gov,"splitter"))===a.splitter);check("IRM factory authorized",await r(a.gov,"approvedFactory",[a.factory]));check("adaptive IRM enabled",await r(a.morpho,"isIrmEnabled",[a.adaptive]));check("zero IRM disabled",!(await r(a.morpho,"isIrmEnabled",[ZeroAddress])));for(const v of [81n,84n,88n])check("LLTV "+v,await r(a.morpho,"isLltvEnabled",[v*10n**16n]));}
async function maintenanceChecks(before,after,logs){for(const [token,from,to,amount] of q.expectedTransfers)check("expected transfer "+token+" "+from+" "+to,logs.some(l=>l.token===token&&l.from===from&&l.to===to&&l.amount===BigInt(amount)),{amount});for(const t of [a.cyvl,a.sdtv,a.crvv,a.fxnv])check("Safe share balance increased "+t,after.b[t][q.safe]>before.b[t][q.safe]);check("PoL shares increased",after.b[a.sdtv][a.pol]>before.b[a.sdtv][a.pol]);check("PoL SDT fully deployed",after.b[a.sdt][a.pol]===0n,{remaining:after.b[a.sdt][a.pol]});check("PoL allocation",await r(a.locker,"poLDepositShareBps")===2500n);check("PoL recipient",addr(await r(a.locker,"cyvlSdtPoLContract"))===a.pol);check("PoL vault slot",addr(await r(a.pol,"vaults",[0]) )===a.sdtv);}
(async()=>{try{
check("pinned local chain",Number((await p.getNetwork()).chainId)===q.chainId);const b=await p.getBlock(q.block);check("pinned block hash",b.hash.toLowerCase()===q.blockHash);
for(const t of Object.values(a).filter(t=>![a.morpho,a.gov,a.splitter,a.adaptive,a.factory].includes(t)))check("existing target code "+t,(await p.getCode(t))!=="0x");
for(const t of [a.morpho,a.gov,a.splitter,a.adaptive,a.factory])check("unoccupied CREATE2 address "+t,(await p.getCode(t))==="0x");
check("Safe owner",Array.from(await read(q.safe,abiSafe,"getOwners")).map(addr).includes(q.owner));
check("Safe threshold",await read(q.safe,abiSafe,"getThreshold")===1n);
check("Safe nonce",await read(q.safe,abiSafe,"nonce")===BigInt(q.expectedSafeNonce));
for(const [t,v] of Object.entries(q.initialBalances))check("Safe initial balance "+t,await bal(t,q.safe)===BigInt(v));
for(const [t,v] of Object.entries(q.merkle.roots))check("StakeDAO merkle root "+t,await r(a.stash,"merkleRoot",[t])===v);
await p.send("anvil_impersonateAccount",[q.owner]);await p.send("anvil_setBalance",[q.owner,toBeHex(100n*10n**18n)]);
let snap;const before=await accounting();let maintLogs=[];
if(process.env.TWO_TRIAL==="1"){
 const planned=q.maintenancePriority?{actions:[]}:JSON.parse(fs.readFileSync(process.env.MARKET_PLAN,"utf8")).proposal;
 const core=q.batches[0].actions, maintenance=q.batches[1].actions, market=planned.actions;
 const all=[...core,...maintenance,...market];
 const candidates=q.creationSplit?[core.length]:(q.maintenancePriority?Array.from({length:maintenance.length},(_,i)=>maintenance.length-1-i):[19,18,20,17,21,16,22,15,14,13,12,11,10,9,8,7,6,5,4,3,2,1,0,23,24,25]).map(i=>core.length+i).filter(i=>i>0&&i<all.length);
 evidence.attempts=[];
 for(const cut of candidates){
  const snap2=await p.send("evm_snapshot",[]);
  const data1=abiMulti.encodeFunctionData("multiSend",[pack(all.slice(0,cut))]);
  const data2=abiMulti.encodeFunctionData("multiSend",[pack(all.slice(cut))]);
  const attempt={cut,lastFirst:all[cut-1].label||"market deployment",firstCount:cut,secondCount:all.length-cut};
  try{
   const one=await execute(a.multi,data1,1,"two-batch first cut "+cut);
   attempt.firstGas=one.gas;if(q.maintenancePriority)assert.ok(one.gas<16000000n,"first gas cap");
   const between=await accounting();
   reconcile(before,between,one.transfers,"first combined batch");
   const two=await execute(a.multi,data2,1,"two-batch second cut "+cut);
   attempt.secondGas=two.gas;if(q.maintenancePriority)assert.ok(two.gas<16000000n,"second gas cap");
   const after2=await accounting();
   reconcile(between,after2,two.transfers,"second combined batch");
   evidence.attempts.push({...attempt,success:true});
   evidence.runs=[one,two];evidence.atomicAccounting={before,between,after:after2};
   await coreChecks();await maintenanceChecks(before,after2,[...one.transfers,...two.transfers]);
   evidence.proposals=[{safe:q.safe,nonce:57,to:a.multi,operation:1,value:"0",data:data1,gas:one.gas},{safe:q.safe,nonce:58,to:a.multi,operation:1,value:"0",data:data2,gas:two.gas}];
   evidence.status="PASS_TWO_BATCHES";save();console.log("TWO_BATCH_PASS",cut,one.gas.toString(),two.gas.toString());return;
  }catch(err){attempt.error=String(err.message||err).slice(0,500);evidence.attempts.push(attempt);save();console.log("TWO_BATCH_FAIL",cut,attempt.firstGas?.toString()||"",attempt.error);assert.ok(await p.send("evm_revert",[snap2]),"restore candidate starting state");}
 }
 evidence.status="NO_TWO_BATCH_PARTITION_PASSED";save();console.log("TWO_BATCH_NO_PASS",evidence.attempts.length);if(q.maintenancePriority)throw Error("No qualified maintenance-priority split");return;
}

for(const batch of q.batches){if(batch.name==="maintenance")snap=await p.send("evm_snapshot",[]);const data=abiMulti.encodeFunctionData("multiSend",[pack(batch.actions)]);const rec=await execute(batch.to,data,1,"atomic "+batch.name);if(q.consolidated){(evidence.proposals??=[]).push({safe:q.safe,nonce:q.expectedSafeNonce+evidence.runs.length,to:batch.to,operation:1,value:"0",data,gas:rec.gas});}evidence.runs.push(rec);save();console.log("ATOMIC",batch.name,rec.hash,rec.gas.toString());if(batch.name==="core-2")await coreChecks();if(batch.name==="maintenance")maintLogs=rec.transfers;}
const after=await accounting();reconcile(before,after,maintLogs,"atomic maintenance");evidence.atomicAccounting={before,after};await maintenanceChecks(before,after,maintLogs);
if(process.env.MARKET_CONTINUATION==="1"){evidence.status="PASS_CORE_AND_MAINTENANCE_ATOMIC_REPLAY";save();return;}
check("restore pre-sequence snapshot",await p.send("evm_revert",[snap]));
let old=await accounting(), all=[];for(const batch of q.batches.filter(b=>b.name==="maintenance")){for(const action of batch.actions){const beforeAction=batch.name==="maintenance"?old:null;const rec=await execute(action.to,action.data,action.operation,"individual "+action.label);if(beforeAction){const next=await accounting();reconcile(beforeAction,next,rec.transfers,action.label);rec.accounting={before:beforeAction,after:next};old=next;all.push(...rec.transfers);}evidence.runs.push(rec);save();console.log("ACTION",action.label,rec.hash,rec.gas.toString());}if(batch.name==="core-2")await coreChecks();}
await maintenanceChecks(before,old,all);evidence.status="PASS_CORE_AND_MAINTENANCE_ONLY";save();console.log("FORK_SCOPE_PASS",evidence.checks.length,evidence.runs.length);
}catch(e){evidence.status="FAIL";evidence.error=String(e.shortMessage||e.message||e).slice(0,2000);save();console.error(evidence.error);process.exitCode=1;}finally{await p.destroy();}})();
