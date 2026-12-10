"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const E=require(process.env.ETHERS_PATH),solc=require(process.env.SOLC_PATH);
const q=JSON.parse(fs.readFileSync(process.argv[2])), a=q.addresses;
const p=new E.JsonRpcProvider("http://127.0.0.1:8545",1,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1});
const out=process.argv[5],ev={status:"INCOMPLETE",sourceCommit:"3c250e8d72acaa9d0e44a16af7b0c6b42a971942",forkBlock:q.block,checks:[],transactions:[],conditionalGovernanceOnly:true};
const save=()=>fs.writeFileSync(out,JSON.stringify(ev,(_,x)=>typeof x==="bigint"?x.toString():x,2));
const check=(name,ok,data)=>{ev.checks.push({name,ok:!!ok,data});save();console.log("CHECK",name,!!ok);assert.ok(ok,name)};
const I=s=>new E.Interface(s);
const factory="0x8f6b56ec5ddf1f2691a1059f1d3cd97ac9eab0bd",config="0x6065858d0ef0aa240dfdf6f1a0b2ae34b41f49bc",pool="0xca0253a98d16e9c1e3614cafda19318ee69772d0",crv="0xd533a949740bb3306d119cc777fa900ba034cd52";
const safe=I(["function execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes) returns(bool)","function nonce() view returns(uint256)","event ExecutionSuccess(bytes32 indexed txHash,uint256 payment)"]);
const multi=I(["function multiSend(bytes)"]), create=I(["function performCreate2(uint256,bytes,bytes32) returns(address)"]);
const f=I(["function create(address,address,uint256,uint256,uint256,uint256,address,address,uint256) returns(address[3])","function market_count() view returns(uint256)","function admin() view returns(address)","event NewVault(uint256 indexed id,address indexed collateral_token,address indexed borrowed_token,address vault,address controller,address amm,address price_oracle,address monetary_policy)"]);
const erc=I(["function balanceOf(address) view returns(uint256)","function approve(address,uint256) returns(bool)","function transfer(address,uint256) returns(bool)","function totalSupply() view returns(uint256)"]);
const v=I(["function redeem(uint256,address,address) returns(uint256)","function previewRedeem(uint256) view returns(uint256)","function getAPY() view returns(uint256)","function deposit(uint256,address) returns(uint256)","function totalAssets() view returns(uint256)","function controller() view returns(address)","function borrowed_token() view returns(address)","function collateral_token() view returns(address)"]);
const o=I(["function price() view returns(uint256)","function price_w() view returns(uint256)","function rate() view returns(uint256)","function rate_w() view returns(uint256)"]);
const pi=I(["function price_oracle() view returns(uint256)","function coins(uint256) view returns(address)","function get_dy(int128,int128,uint256) view returns(uint256)","function exchange(int128,int128,uint256,uint256,address) returns(uint256)"]);
const mp=I(["function CONTROLLER() view returns(address)","function RATE_CALCULATOR() view returns(address)","function target_rate() view returns(uint256)","function rate() view returns(uint256)","function future_rate(int256,int256) view returns(uint256)"]);
const c=I(["function borrow_cap() view returns(uint256)","function available_balance() view returns(uint256)","function admin_fees() view returns(uint256)","function total_debt() view returns(uint256)","function debt(address) view returns(uint256)","function max_borrowable(uint256,uint256) view returns(uint256)","function create_loan(uint256,uint256,uint256)","function repay(uint256)","function health(address,bool) view returns(int256)","function tokens_to_liquidate(address) view returns(uint256)","function liquidate(address,uint256)","function monetary_policy() view returns(address)","function loan_discount() view returns(uint256)","function liquidation_discount() view returns(uint256)"]);
const cfg=I(["function set_borrow_cap(address,uint256)","function default_admin() view returns(address)"]);
const U=10n**18n, low=4n*U/7n,high=20n*U/7n;
const eq=(x,y)=>x.toLowerCase()===y.toLowerCase();
async function rpc(method,params){const r=await fetch("http://127.0.0.1:8545",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(120000)});const z=await r.json();if(z.error)throw Error(method+": "+JSON.stringify(z.error).slice(0,1200));return z.result}
async function read(to,abi,name,args=[]){const data=abi.encodeFunctionData(name,args);const z=await rpc("eth_call",[{to,data},"latest"]);return abi.decodeFunctionResult(name,z)[0]}
const bal=(t,x)=>read(t,erc,"balanceOf",[x]);
async function direct(from,to,data,label){console.log("BEGIN",label);const n=await rpc("eth_getTransactionCount",[from,"latest"]),block=await rpc("eth_getBlockByNumber",["latest",false]);const gasPrice=E.toBeHex(BigInt(block.baseFeePerGas||"0x0")*2n+1000000000n);const hash=await rpc("eth_sendTransaction",[{from,to,data,nonce:n,gas:"0xffffff",gasPrice}]);let r=await rpc("eth_getTransactionReceipt",[hash]);if(!r){await rpc("evm_mine",[]);r=await rpc("eth_getTransactionReceipt",[hash]);}assert.ok(r,label+" receipt");ev.transactions.push({label,hash,status:r.status,gas:BigInt(r.gasUsed)});save();if(r.status!=="0x1"){try{await rpc("eth_call",[{from,to,data,gas:"0xffffff"},"latest"])}catch(err){ev.revertDiagnostic=String(err.message||err).slice(0,1800);save();console.log("REVERT",ev.revertDiagnostic)}}assert.equal(r.status,"0x1",label);return r}
async function safeExec(to,data,op,label){const sig=E.concat([E.zeroPadValue(q.owner,32),E.zeroPadValue("0x00",32),"0x01"]);const r=await direct(q.owner,q.safe,safe.encodeFunctionData("execTransaction",[to,0,data,op,0,0,0,E.ZeroAddress,E.ZeroAddress,sig]),label);assert.ok(r.logs.some(l=>eq(l.address,q.safe)&&l.topics[0]===safe.getEvent("ExecutionSuccess").topicHash),label+" Safe success");return r}
const act=(to,abi,fn,args=[],operation=0)=>({to,operation,value:"0",data:abi.encodeFunctionData(fn,args)});
const pack=actions=>E.concat(actions.map(x=>E.solidityPacked(["uint8","address","uint256","uint256","bytes"],[x.operation,x.to,x.value,(x.data.length-2)/2,x.data])));
const safeCall=(to,abi,fn,args,label)=>safeExec(to,abi.encodeFunctionData(fn,args),0,label);
async function snapshot(vault,controller,actors){const balances={};for(const t of [crv,a.sdcrv,a.crvv,vault]){balances[t]={};for(const x of actors)balances[t][x]=await bal(t,x)}return{balances,totalAssets:await read(vault,v,"totalAssets"),totalDebt:await read(controller,c,"total_debt")}}
(async()=>{try{
check("isolated Ethereum fork",await rpc("eth_chainId",[])==="0x1");
check("atomic predecessor nonce",await read(q.safe,safe,"nonce")===(process.env.PLAN_ONLY==="1"?57n:(process.env.TWO_REPLAY==="1"?59n:(q.consolidated?59n:62n))));
check("pool token orientation",eq(await read(pool,pi,"coins",[0]),crv)&&eq(await read(pool,pi,"coins",[1]),a.sdcrv));
const source=fs.readFileSync(process.argv[3],"utf8"),input={language:"Solidity",sources:{"CysdCRVOracleAndRateCalculator_v1.sol":{content:source}},settings:{optimizer:{enabled:true,runs:200},evmVersion:"cancun",outputSelection:{"*":{"*":["abi","evm.bytecode.object","evm.deployedBytecode.object"]}}}};
const build=JSON.parse(solc.compile(JSON.stringify(input)));check("oracle Solidity compiled",!(build.errors||[]).some(x=>x.severity==="error"),(build.errors||[]).map(x=>x.formattedMessage));
const ob="0x"+build.contracts["CysdCRVOracleAndRateCalculator_v1.sol"].CysdCRVOracleAndRateCalculator.evm.bytecode.object;
const vy=JSON.parse(fs.readFileSync(process.argv[4],"utf8"));check("unchanged Vyper policy compiled",!(vy.errors||[]).some(x=>x.severity==="error"),vy.errors||[]);
const vp=vy.contracts["curve_stablecoin/mpolicies/v2/HyperbolicDynamicMP.vy"].HyperbolicDynamicMP.evm.bytecode.object;
const plan=process.env.TWO_REPLAY==="1"?JSON.parse(fs.readFileSync(process.env.MARKET_PLAN,"utf8")).proposal:null;
const factoryNonce=plan?BigInt(plan.factoryNonce):BigInt(await rpc("eth_getTransactionCount",[factory,"latest"])),count=plan?BigInt(plan.marketCount):await read(factory,f,"market_count");
const predController=E.getCreateAddress({from:factory,nonce:factoryNonce+2n});
const saltO=E.id("CurveYield cysdCRV Oracle Rate Calculator v1"),oracle=E.getCreate2Address(q.safe,saltO,E.keccak256(ob));
const policyInit=E.concat([vp.startsWith("0x")?vp:"0x"+vp,E.AbiCoder.defaultAbiCoder().encode(["address","address","uint256","uint256","uint256","uint256"],[predController,oracle,91n*U/100n,low,high,0n])]);
const saltP=E.id("CurveYield cysdCRV LlamaLend V2 Dynamic Policy v1"),policy=E.getCreate2Address(q.safe,saltP,E.keccak256(policyInit));
const A=100n,fee=6n*U/1000n,loan=235n*U/1000n,liq=15n*U/100n,limit=E.MaxUint256;
const actions=[act(a.createCall,create,"performCreate2",[0,ob,saltO],1),act(a.createCall,create,"performCreate2",[0,policyInit,saltP],1),act(factory,f,"create",[crv,a.crvv,A,fee,loan,liq,oracle,policy,limit])];
const data=multi.encodeFunctionData("multiSend",[pack(actions)]);
ev.proposal={safe:q.safe,nonce:62,to:a.multi,operation:1,value:"0",data,actions,factoryNonce,marketCount:count,oracle,policy,predController,parameters:{A,fee,loan,liq,targetUtilization:91n*U/100n,low,high,limit}};save();
if(process.env.PLAN_ONLY==="1"){ev.status="EXACT_MARKET_PLAN";save();return;}
let receipt;
if(plan){
 check("market calldata matches prior plan",plan.data===data);
 const qualified=JSON.parse(fs.readFileSync(process.env.TWO_RESULT,"utf8"));
 check("two-batch execution qualified",qualified.status==="PASS_TWO_BATCHES");
 receipt=await rpc("eth_getTransactionReceipt",[qualified.runs[1].hash]);
 check("second combined receipt successful",receipt.status==="0x1");
 check("oracle deployment",await rpc("eth_getCode",[oracle,"latest"])!=="0x");
 check("oracle initial price",await read(oracle,o,"price")>0n);
}else if(q.consolidated){
 ev.proposals=[{safe:q.safe,nonce:59,to:a.multi,operation:1,value:"0",data,actions}];save();
 receipt=await safeExec(a.multi,data,1,"consolidated oracle, policy and permissionless market");
 ev.proposals[0].gas=BigInt(receipt.gasUsed);save();
 check("oracle deployment",await rpc("eth_getCode",[oracle,"latest"])!=="0x");
 check("oracle initial price",await read(oracle,o,"price")>0n);
}else{
const oracleData=multi.encodeFunctionData("multiSend",[pack(actions.slice(0,1))]);
const remainingData=multi.encodeFunctionData("multiSend",[pack(actions.slice(1))]);
ev.proposals=[{safe:q.safe,nonce:62,to:a.multi,operation:1,value:"0",data:oracleData,actions:actions.slice(0,1)},{safe:q.safe,nonce:63,to:a.multi,operation:1,value:"0",data:remainingData,actions:actions.slice(1)}];save();
await safeExec(a.multi,oracleData,1,"deploy price and rate oracle");
check("oracle deployment",await rpc("eth_getCode",[oracle,"latest"])!=="0x");
check("oracle initial price",await read(oracle,o,"price")>0n);
receipt=await safeExec(a.multi,remainingData,1,"deploy policy and permissionless market");

}
const evt=receipt.logs.filter(l=>eq(l.address,factory)).map(l=>{try{return f.parseLog(l)}catch{return null}}).find(x=>x?.name==="NewVault");check("market registration event",!!evt);
const {vault,controller,amm}=evt.args;ev.market={vault,controller,amm,oracle,policy};save();
check("controller predicted exactly",eq(controller,predController));
for(const x of [vault,controller,amm,oracle,policy])check("deployed code "+x,(await rpc("eth_getCode",[x,"latest"]))!=="0x");
check("market count increments",await read(factory,f,"market_count")===count+1n);
check("asset identities",eq(await read(vault,v,"borrowed_token"),crv)&&eq(await read(vault,v,"collateral_token"),a.crvv));
check("controller/policy bindings",eq(await read(policy,mp,"CONTROLLER"),controller)&&eq(await read(policy,mp,"RATE_CALCULATOR"),oracle)&&eq(await read(controller,c,"monetary_policy"),policy));
const price=await read(oracle,o,"price"),expected=await read(a.crvv,v,"previewRedeem",[U])*await read(pool,pi,"price_oracle")/U;
check("net oracle price exact",price===expected&&price>0n&&price===await read(oracle,o,"price_w"),{price,expected});
const apy=await read(a.crvv,v,"getAPY"),rr=apy*7n/(10n*31536000n);
check("yield calculator exact",rr===await read(oracle,o,"rate")&&rr===await read(oracle,o,"rate_w"),{apy,rr});
check("initial borrowing disabled",await read(controller,c,"borrow_cap")===0n);
ev.status="PASS_CREATION_ONLY";save();
const admin=await read(config,cfg,"default_admin");check("external governance approval required",!eq(admin,q.safe)&&eq(admin,await read(factory,f,"admin")));
/* This is an isolated conditional scenario, not a proposed or live action. */
await rpc("anvil_impersonateAccount",[admin]);await rpc("anvil_setBalance",[admin,E.toBeHex(10n*U)]);
await direct(admin,config,cfg.encodeFunctionData("set_borrow_cap",[controller,100000n*U]),"FORK ONLY: conditional governance cap");
check("conditional borrow cap",await read(controller,c,"borrow_cap")===100000n*U);
const actors=[q.safe,vault,controller,amm];
const before=await snapshot(vault,controller,actors);ev.lifecycle={before};save();
const sdBefore=await bal(a.sdcrv,q.safe),crBefore=await bal(crv,q.safe),sharesBefore=await bal(a.crvv,q.safe);
await safeCall(a.crvv,v,"redeem",[30n*U,q.safe,q.safe],"FORK ONLY: source CRV liquidity from existing Safe shares");
const sd=await bal(a.sdcrv,q.safe)-sdBefore;check("real vault redemption",sd>0n&&await bal(a.crvv,q.safe)===sharesBefore-30n*U,{sd});
await safeCall(a.sdcrv,erc,"approve",[pool,sd],"approve fork swap");
const dy=await read(pool,pi,"get_dy",[1,0,sd]);await safeCall(pool,pi,"exchange",[1,0,sd,dy*995n/1000n,q.safe],"fork-only swap");
const received=await bal(crv,q.safe)-crBefore;check("real CRV received",received>8n*U,{received,dy});
const supply=received*55n/100n;
await safeCall(crv,erc,"approve",[vault,supply],"approve loan liquidity");
const cb0=await bal(crv,q.safe),va0=await read(vault,v,"totalAssets"),vs0=await bal(vault,q.safe);
await safeCall(vault,v,"deposit",[supply,q.safe],"lender deposit");
check("lender deposit accounting",cb0-await bal(crv,q.safe)===supply&&await read(vault,v,"totalAssets")>=va0+supply&&await bal(vault,q.safe)>vs0,{supply});
const coll=5n*U,max=await read(controller,c,"max_borrowable",[coll,4]);
const mark=coll*await read(oracle,o,"price")/U;
check("four-band maximum LTV at most 75%, near target",max>0n&&max*10000n<=mark*7500n&&max*10000n>=mark*7250n,{max,mark,ltvBps:max*10000n/mark});
const debt=max*90n/100n;
await safeCall(a.crvv,erc,"approve",[controller,coll],"approve collateral");
const cr0=await bal(crv,q.safe),co0=await bal(a.crvv,q.safe);
await safeCall(controller,c,"create_loan",[coll,debt,4],"borrow against collateral");
check("borrow accounting",await bal(a.crvv,q.safe)===co0-coll&&await bal(crv,q.safe)===cr0+debt&&await read(controller,c,"debt",[q.safe])>=debt,{coll,debt});
check("healthy initial loan",await read(controller,c,"health",[q.safe,true])>0n);
ev.lifecycle.borrowed=await snapshot(vault,controller,actors);save();
const owed=await read(controller,c,"debt",[q.safe]);await safeCall(crv,erc,"approve",[controller,E.MaxUint256],"approve repayment");
await safeCall(controller,c,"repay",[owed+U/1000n],"repay debt");
check("normal loan closes",await read(controller,c,"debt",[q.safe])===0n&&await bal(a.crvv,q.safe)>=co0);
ev.lifecycle.repaid=await snapshot(vault,controller,actors);save();
check("lender assets preserved after repayment",await read(vault,v,"totalAssets")>=va0+supply);

// Check the actual existing policy against all requested utilization anchors.
const reserves=await read(controller,c,"available_balance")+await read(controller,c,"total_debt")-await read(controller,c,"admin_fees");
const currentDebt=await read(controller,c,"total_debt");
const currentApy=await read(a.crvv,v,"getAPY");
const base=await read(policy,mp,"target_rate");
check("rate observation positive",currentApy>0n&&reserves>0n,{currentApy,reserves,base});
const anchors=[];
for(const [util,ratio] of [[0n,40n],[91n,70n],[100n,200n]]){
 const actual=await read(policy,mp,"future_rate",[0n,reserves*util/100n-currentDebt]);
 const expected=currentApy*ratio/(100n*31536000n);
 const diff=actual>expected?actual-expected:expected-actual;
 check("rate anchor "+util+"%",diff<=expected/10000n+2n,{actual,expected,annualized:actual*31536000n});
 anchors.push({util,actual,expected});
}
ev.rateAnchors=anchors;save();
// An isolated distressed-position test, using only the newly created market and
// synthetic collateral price input. No real pool or external market is modified.
const shockSnapshot=await rpc("evm_snapshot",[]);
const liquidator=q.owner;
await rpc("anvil_setBalance",[liquidator,E.toBeHex(100n*U)]);
await safeCall(a.crvv,erc,"approve",[controller,coll],"approve distressed-test collateral");
const stressMax=await read(controller,c,"max_borrowable",[coll,4]);
const stressDebt=stressMax*90n/100n;
await safeCall(controller,c,"create_loan",[coll,stressDebt,4],"create isolated distressed-test loan");
check("distress loan initially healthy",await read(controller,c,"health",[q.safe,true])>0n);
const liquidatorFunding=stressDebt+U/10n;
await safeCall(crv,erc,"transfer",[liquidator,liquidatorFunding],"fund isolated test liquidator");
const originalOracle=await rpc("eth_getCode",[oracle,"latest"]);
const shockPrice=price/5n;
const shockSource="pragma solidity 0.8.28; contract ScenarioOracle { function price() external pure returns(uint256){return "+shockPrice+";} function price_w() external pure returns(uint256){return "+shockPrice+";} function rate() external pure returns(uint256){return "+rr+";} function rate_w() external pure returns(uint256){return "+rr+";} }";
const shockBuild=JSON.parse(solc.compile(JSON.stringify({language:"Solidity",sources:{"Scenario.sol":{content:shockSource}},settings:{optimizer:{enabled:true,runs:200},evmVersion:"cancun",outputSelection:{"*":{"*":["evm.deployedBytecode.object"]}}}})));
const scenarioRuntime="0x"+shockBuild.contracts["Scenario.sol"].ScenarioOracle.evm.deployedBytecode.object;
await rpc("anvil_setCode",[oracle,scenarioRuntime]);
await rpc("evm_increaseTime",[86400]);await rpc("evm_mine",[]);
const stressedHealth=await read(controller,c,"health",[q.safe,true]);
const due=await read(controller,c,"tokens_to_liquidate",[q.safe]);
check("distressed loan shortfall and negative health",stressedHealth<0n&&due>coll*shockPrice/U,{stressedHealth,due,shockPrice});
const liqData=c.encodeFunctionData("liquidate",[q.safe,0n]);
let noAllowanceRejected=false;try{await rpc("eth_call",[{from:liquidator,to:controller,data:liqData},"latest"])}catch{noAllowanceRejected=true}
check("unfunded liquidation rejected",noAllowanceRejected);
await direct(liquidator,crv,erc.encodeFunctionData("approve",[controller,E.MaxUint256]),"fork-only liquidator approval");
const lBefore=await snapshot(vault,controller,[...actors,liquidator]);
await direct(liquidator,controller,liqData,"fork-only distressed liquidation");
const lAfter=await snapshot(vault,controller,[...actors,liquidator]);
check("distressed debt fully settled",await read(controller,c,"debt",[q.safe])===0n);
check("liquidator covers shortfall",lBefore.balances[crv][liquidator]>lAfter.balances[crv][liquidator]&&lAfter.balances[a.crvv][liquidator]>lBefore.balances[a.crvv][liquidator]);
check("lender accounting survives liquidation",lAfter.totalAssets>=lBefore.totalAssets);
ev.lifecycle.distress={before:lBefore,after:lAfter,stressedHealth,due,shockPrice};
check("restore isolated distress scenario",await rpc("evm_revert",[shockSnapshot]));
check("original oracle restored",await rpc("eth_getCode",[oracle,"latest"])===originalOracle);
ev.status="PASS_CREATION_AND_CONDITIONAL_LIFECYCLE";save();console.log("LLAMA_SCOPE_PASS",ev.checks.length);

}catch(e){ev.error=String(e.message||e).slice(0,2000);save();console.error(ev.error);process.exitCode=1}finally{await p.destroy()}})();
