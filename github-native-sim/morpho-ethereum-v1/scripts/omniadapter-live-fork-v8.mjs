/**
 * CurveYield OmniAdapter v8 / official Morpho Vault V2 LIVE FORK qualification.
 * Run only on verified localhost Anvil fork pinned to Ethereum mainnet.
 * Uses real protocol bytecode and token balances, NO mock contracts.
 * A successful local call/receipt is not a mainnet deployment or security audit.
 *
 * Evidence: every stage saves source/chain identity, mined LOCAL fork tx receipt,
 * full vault accounting, Morpho cap allocations, adapter position valuation,
 * share price, all active markets, idle liquidity and actual wallet balances.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { ethers } from "ethers";
import { startAnvilEngine } from "../../../packages/runner/src/anvil-engine.mjs";
const chainId=process.env.OMNI_FRAXTAL_ONLY==="1"?252:1;
const ETH_ROUTER="0xa4a533025fef8d3446e7cb8a434824e1ee865b00";
const OUT=chainId===252?".omni-v8-build/fraxtal-fork-evidence-v14.json":".omni-v8-build/live-fork-evidence-v8.json";
// Additional user-approved target protocols: only existing harness, no new workflow.
const EXTENDED_FIVE=[
 {name:"StakeDAO",market:"StakeDAO USDC V2 ERC4626",target:"0x8EDCC305E633d29BFB383872e79401c506cE9E6f",asset:"0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",holder:"0x55fe002aeff02f77364de339a1292923a15844b8",units:6,mode:1},
 {name:"Convex",market:"Aladdin aCRV ERC4626 autocompounding cvxCRV staked through Convex",target:"0x2b95A1Dcc3D405535f9ed33c219ab38E8d7e0884",asset:"0x62b9c7356a2dc64a1969e19c23e4f579f9810aa7",holder:"0x3Fe65692bfCD0e6CF84cB1E7d24108E434A7587e",units:18,mode:1},
 {name:"Fraxlend",market:"Fraxlend V2 sUSDe / FRAX lending",target:"0xb5ae5b75c0df5632c572a657109375646ce66f90",asset:"0x853d955acef822db058eb8505911ed77f175b99e",holder:"0xd632f22692FaC7611d2AA1C0D552930D43CAEd3B",units:18,mode:1},
 {name:"CurveLend",market:"Curve LlamaLend V2 market 0 crvUSD",target:"0x2b5a321c3cb1f33e1abecd047c2649d0b4c47eba",asset:"0xf939e0a03fb07f59a73314e73794be0e57ac1b4e",holder:"0x4dece678ceceb27446b35c672dc7d61f30bad69e",units:18,mode:1},
 {name:"Pendle",market:"Pendle SY USD3 active mainnet",target:"0xeA3BC608F32847B97965C5e1648BDFCd4C2C40d0",asset:"0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",holder:"0x55fe002aeff02f77364de339a1292923a15844b8",units:6,mode:1}
];
// Pace only upstream reads through the shared engine's existing fetch hook.
const forkUrl=chainId===252?process.env.FRAXTAL_FORK_RPC_URL:process.env.ETHEREUM_FORK_RPC_URL;
const forkBlock=chainId===252?process.env.FRAXTAL_FORK_BLOCK:process.env.ETHEREUM_FORK_BLOCK;
const forkHash=chainId===252?process.env.FRAXTAL_FORK_HASH:process.env.ETHEREUM_FORK_HASH;
let upstreamQueue=Promise.resolve();
const pacedFetch=(url,options)=>{
 if(url!==forkUrl)return fetch(url,options);
 const job=upstreamQueue.then(async()=>{
  let response=await fetch(url,options);
  if(response.status===429){
   await response.body?.cancel();
   await new Promise(resolve=>setTimeout(resolve,1000));
   response=await fetch(url,options);
  }
  await new Promise(resolve=>setTimeout(resolve,100));
  return response;
 });
 upstreamQueue=job.then(()=>{},()=>{});
 return job;
};
const engine=await startAnvilEngine({artifacts:{},workflow:{steps:[]},chainId,
 forkUrl,block:forkBlock,evmVersion:"cancun",fetchImpl:pacedFetch});
const RPC=engine.url; // Existing shared engine binds exclusively to localhost.
const USDC="0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
const WHALE="0x55fe002aeff02f77364de339a1292923a15844b8";
const AAVE="0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2";
const SPARK="0xc13e21b648a5ee794902342038ff3adab66be987";
const COMET="0xc3d688b66703497daa19211eedff47f25384cdc3";
const FLUID="0x9fb7b4477576fe5b32be4c1843afb1e55f251b33";
const YEARNV3="0xbe53a109b494e5c9f97b9cd39fe969be68bf6204";
const YEARNV2="0xa354f35829ae975e850e23e9615b11da1b3dc4de";
const EULER="0x797dd80692c3b2dadabce8e30c07fde5307d48a9";
const MORPHOV1="0xbeef01735c132ada46aa9aa4c54623caa92a64cb";
const MORPHOBLUE="0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb";
const BEEFY="0x562ea6fffd1293b9433e7b81a2682c31892ea013";
const AAVE4="0x94e7a5dcbe816e498b89ab752661904e2f56c485";
const DOLOMITE_ROUTER="0xf8b2c637a68cf6a17b1df9f8992eebeff63d2dff";
const DOLOMITE_MARGIN="0x003ca23fd5f0ca87d01f6ec6cd14a8ae60c2b97d";
const IPOR_FUSION="0x43ee0243ea8cf02f7087d8b16c8d2007cc9c7ca2";
// Multiple verified real Ethereum USDC Fusion vaults; keep unsuccessful attempts as evidence.
const IPOR_ALTERNATIVES=["0x6f66b845604dad6e80b2a1472e6cacbbe66a8c40"]; // sole source-proven positive-yield alternative; prior failures retained in Actions evidence
const MORPHOID="0x94b823e6bd8ea533b4e33fbc307faea0b307301bc48763acc4d4aa4def7636cd";
const WETH="0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2";
const BLUE_ORACLE="0x0f948cba8231db7898ef36a4212581ad7b1b4580";
const BLUE_IRM="0x870ac11d48b15db9a138cf899d20f13f79ba00bc";
const MAX_RATE=2000000000000000000n / (365n*86400n);
const WAD=1000000000000000000n;
const U=1000000n;
const ZERO=ethers.ZeroAddress, HASH=ethers.ZeroHash;
console.log("FORK_BOOTSTRAP_BEGIN",new Date().toISOString(),RPC);
function bounded(p,ms,label) {
 let timer;
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("STAGE_TIMEOUT "+label+" "+ms+"ms")),ms);});
 return Promise.race([Promise.resolve(p),deadline]).finally(()=>clearTimeout(timer));
}
const provider=new ethers.JsonRpcProvider(RPC,{chainId,name:"pinned-local-fork"},{staticNetwork:true,cacheTimeout:-1});
console.log("FORK_BOOTSTRAP_GET_SIGNER");
const signer=await bounded(provider.getSigner(0),12000,"getSigner");
const owner=await bounded(signer.getAddress(),12000,"getSignerAddress");
console.log("FORK_BOOTSTRAP_SIGNER_READY",owner);
const abi=new ethers.AbiCoder();
const ERC20=new ethers.Interface(["function balanceOf(address) view returns (uint256)","function allowance(address,address) view returns (uint256)","function approve(address,uint256) returns (bool)","function transfer(address,uint256) returns (bool)","function decimals() view returns (uint8)"]);
const usdc=new ethers.Contract(USDC,ERC20,signer);
const evidence={schema:"omniadapter-v8-local-anvil-live-fork-evidence",version:"v8",generatedAt:new Date().toISOString(),
 sourceRepository:"curveyield3/Smart-Contracts",executionRepository:"curveyield3/Contract-Automation",
 chainId,chain:chainId===252?"fraxtal":"ethereum",forkBlock,forkHash,
 rpc:"localhost-anvil-only",mode:"real-protocol-on-archival-fork",mockMarkets:false,
 snapshots:[],trials:[],extendedFive:[],portfolio:null,receipts:[],errors:[],unverified:[],
 acceptance:"REAL transactions + MORPHO native reads + protocol yield growth + positive share PPS + successful exits"};
function x(v) { if(typeof v==="bigint")return v.toString();if(Array.isArray(v))return v.map(x);if(v&&typeof v==="object"){let o={};for(const [k,val] of Object.entries(v))o[k]=x(val);return o;}return v;}
function save(){mkdirSync(".omni-v8-build",{recursive:true});writeFileSync(OUT,JSON.stringify(x(evidence),null,2)+"\n");}
const artifact=(name)=>{
 const j=JSON.parse(readFileSync(".omni-v8-build/out/"+name+".sol/"+name+".json","utf8"));
 return {abi:j.abi,bytecode:j.bytecode.object};
};
const V2=artifact("VaultV2"),OMNI=artifact("OmniAdapterConverter");
const targets=[
 {name:"aave-v3-usdc",protocol:"Aave V3",mode:3,target:AAVE,id:HASH,aux:ZERO,extra:"0x"},
 {name:"spark-aave-v3-usdc",protocol:"Spark",mode:3,target:SPARK,id:HASH,aux:ZERO,extra:"0x"},
 {name:"compound-iii-usdc",protocol:"Compound III",mode:4,target:COMET,id:HASH,aux:ZERO,extra:"0x"},
 {name:"fluid-fusdc",protocol:"Fluid",mode:1,target:FLUID,id:HASH,aux:ZERO,extra:"0x"},
 {name:"yearn-v3-usdc",protocol:"Yearn V3",mode:1,target:YEARNV3,id:HASH,aux:ZERO,extra:"0x"},
 {name:"euler-evk-usdc",protocol:"Euler EVK",mode:1,target:EULER,id:HASH,aux:ZERO,extra:"0x"},
 {name:"morpho-v1-steakhouse-usdc",protocol:"Morpho Vault V1",mode:1,target:MORPHOV1,id:HASH,aux:ZERO,extra:"0x"},
 {name:"yearn-v2-usdc",protocol:"Yearn V2",mode:8,target:YEARNV2,id:HASH,aux:ZERO,extra:"0x"},
 {name:"morpho-blue-usdc-weth",protocol:"Morpho Blue",mode:5,target:MORPHOBLUE,id:MORPHOID,aux:ZERO,
   extra:abi.encode(["tuple(address loanToken,address collateralToken,address oracle,address irm,uint256 lltv)"],
   [[USDC,WETH,BLUE_ORACLE,BLUE_IRM,860000000000000000n]])},
 {name:"beefy-v7-smokehouse-usdc",protocol:"Beefy V7",mode:2,target:BEEFY,id:HASH,aux:ZERO,extra:"0x"},
 {name:"aave-v4-main-spoke-usdc",protocol:"Aave V4",mode:6,target:AAVE4,id:ethers.toBeHex(7,32),aux:ZERO,extra:"0x"},
 {name:"dolomite-normal-usdc",protocol:"Dolomite",mode:7,target:DOLOMITE_ROUTER,id:ethers.toBeHex(2,32),aux:DOLOMITE_MARGIN,extra:"0x"},
 {name:"ipor-fusion-usdc",protocol:"IPOR Fusion",mode:1,target:IPOR_FUSION,id:HASH,aux:ZERO,extra:"0x"}
];
const fail=(check,reason)=>{if(!check)throw Error(reason);};
const num=(v)=>BigInt(v);
function data(t,min=0n,overrideExtra=null){return abi.encode(
  ["uint8","address","bytes32","address","uint256","bytes"],
  [t.mode,t.target,t.id,t.aux,min,overrideExtra??t.extra]);}
async function minedReceipt(hash,label) {
 const ask=()=>bounded(provider.send("eth_getTransactionReceipt",[hash]),15000,"raw-receipt:"+label);
 let raw=await ask();
 console.log("FORK_RECEIPT_INITIAL",label,raw?JSON.stringify({blockNumber:raw.blockNumber,status:raw.status}):"pending");
 if(!raw){
  // Local Anvil mining only. This cannot broadcast or modify Ethereum mainnet.
  const pending=await bounded(provider.send("eth_getTransactionByHash",[hash]),15000,"pending-tx:"+label);
  console.log("FORK_TX_PENDING_DETAIL",label,JSON.stringify(pending?{
    nonce:pending.nonce,blockHash:pending.blockHash,gasPrice:pending.gasPrice,
    maxFeePerGas:pending.maxFeePerGas,maxPriorityFeePerGas:pending.maxPriorityFeePerGas
  }:"not-found"));
  await bounded(provider.send("evm_mine",[]),15000,"mine-fork:"+label);
  raw=await ask();
 }
 if(!raw)throw Error("TX_HAS_NO_MINED_RECEIPT "+label+" "+hash);
 console.log("FORK_RECEIPT_MINED",label,JSON.stringify({blockNumber:raw.blockNumber,blockHash:raw.blockHash,status:raw.status}));
 if(BigInt(raw.status)!==1n)throw Error("TX_REVERTED_ON_ANVIL "+label+" "+hash);
 return {hash,blockHash:raw.blockHash,blockNumber:Number(raw.blockNumber),
  from:raw.from,to:raw.to,gasUsed:BigInt(raw.gasUsed),status:Number(raw.status)};
}
async function tx(label,promise,scope) {
 console.log("FORK_TX_SUBMIT",scope,label);
 const t=await bounded(promise,25000,"send:"+label);
 console.log("FORK_TX_SENT",scope,label,t.hash);
 const r=await minedReceipt(t.hash,label);
 const record={scope,label,txHash:r.hash,blockNumber:r.blockNumber,from:r.from,to:r.to,gasUsed:r.gasUsed.toString(),status:r.status};
 evidence.receipts.push(record);save();
 console.log("FORK_TRANSACTION",JSON.stringify(record));return r;
}
async function deploy(name,artifact,params,scope){
 console.log("FORK_DEPLOY_BEGIN",scope,name);
 const factory=new ethers.ContractFactory(artifact.abi,artifact.bytecode,signer);
 const c=await bounded(factory.deploy(...params,{gasLimit:25000000}),25000,"deploy-send:"+name);
 console.log("FORK_DEPLOY_SENT",scope,name,c.deploymentTransaction().hash);
 const r=await minedReceipt(c.deploymentTransaction().hash,"deploy:"+name);
 fail(r?.status===1,"DEPLOY_FAILED "+name);
 const deployed=await c.getAddress();
 evidence.receipts.push({scope,label:"deploy:"+name,txHash:r.hash,blockNumber:r.blockNumber,to:deployed,gasUsed:r.gasUsed.toString(),status:r.status});
 save();return new ethers.Contract(deployed,artifact.abi,signer);
}
async function timeJump(days) {
 await provider.send("evm_increaseTime",[days*86400]);
 await provider.send("evm_mine",[]);
}
async function snapshot(label,ctx) {
 const {vault,adapter,scope,positions}=ctx;
 console.log("FORK_SNAPSHOT_START",scope,label);
 const va=await vault.getAddress(),ad=await adapter.getAddress();
 const [height,block,assets,accrue,cache,supply,holderShares,idle,adapterIdle,observedCount,pps]=await bounded(Promise.all([
 provider.getBlockNumber(),provider.getBlock("latest"),vault.totalAssets(),vault.accrueInterestView(),
 vault._totalAssets(),vault.totalSupply(),vault.balanceOf(owner),usdc.balanceOf(va),usdc.balanceOf(ad),
 adapter.marketCount(),vault.previewRedeem(WAD)]),45000,"snapshot-batch:"+label);
 const adapterAssets=await bounded(adapter.realAssets(),25000,"adapter-real-assets:"+label);
 const [previewDepositOne,previewMintOne,previewWithdrawOne,convertToAssetsOne,convertToSharesOne,
        maxDeposit,maxMint,maxWithdraw,maxRedeem,decimals,underlying]=await bounded(Promise.all([
   vault.previewDeposit(U),vault.previewMint(WAD),vault.previewWithdraw(U),
   vault.convertToAssets(WAD),vault.convertToShares(U),
   vault.maxDeposit(owner),vault.maxMint(owner),vault.maxWithdraw(owner),vault.maxRedeem(owner),
   vault.decimals(),vault.asset()
 ]),25000,"general-vault-views:"+label);
 fail(underlying.toLowerCase()===USDC,"VAULT_ASSET_READ_MISMATCH "+scope+" "+label);
 const real=idle+adapterAssets;
 fail(assets<=real,"REAL_ASSETS_LT_ACCOUNTED "+scope+" "+label+" "+assets+" "+real);
 fail(accrue[0]===assets,"VAULT_ACCRUE_VIEW_MISMATCH "+scope+" "+label);
 const obj={scope,label,blockNumber:height,blockHash:block.hash,timestamp:block.timestamp,
  vault:va,adapter:ad,underlying:USDC,assetDecimals:6,
  vaultTotalAssets:assets,vaultCachedAssets:cache,accountedAssetsPreview:accrue[0],
  totalSupplyShares:supply,userShares:holderShares,previewRedeemOneShare:pps,
  generalVaultReads:{previewDepositOne,previewMintOne,previewWithdrawOne,
   convertToAssetsOne,convertToSharesOne,maxDeposit,maxMint,maxWithdraw,maxRedeem,decimals,underlying},
  adapterAssets,idleInVault:idle,idleInAdapter:adapterIdle,
  totalPhysicallyControlledAssets:real,activeMarketCount:observedCount,
  positionState:[]};
 let sum=0n;
 for(let i=0n;i<observedCount;i++){
  const [id,m]=await adapter.marketAt(i);
  const alloc=await vault.allocation(id);
  const target=positions?.find(p=>p.key===id);
  const current=target ? await adapter.positionAssets(target.mode,target.target,target.id,target.aux):null;
  if(current!==null)sum+=current;
  let directProtocolPosition=null;
  if(target){
   if([1,2,8].includes(Number(m.mode))) {
    const owned=await bounded(new ethers.Contract(m.target,ERC20,signer).balanceOf(ad),20000,"protocol-owned-shares:"+target.name);
    fail(owned>=m.trackedShares,"PROTOCOL_TOKEN_SHARES_MISMATCH "+target.name);
    directProtocolPosition={kind:"vaultShares",balance:owned};
   } else if(Number(m.mode)===3) {
    const supplied=await bounded(new ethers.Contract(m.auxiliary,ERC20,signer).balanceOf(ad),20000,"aToken-balance:"+target.name);
    directProtocolPosition={kind:"aTokenBalance",balance:supplied};
   } else if(Number(m.mode)===4) {
    const supplied=await bounded(new ethers.Contract(m.target,ERC20,signer).balanceOf(ad),20000,"comet-supplied:"+target.name);
    directProtocolPosition={kind:"cometBalance",balance:supplied};
   } else if(Number(m.mode)===5) {
    const market=new ethers.Contract(m.target,["function position(bytes32,address) view returns(uint256,uint128,uint128)"],signer);
    const [shares,borrowShares,collateral]=await bounded(market.position(m.marketId,ad),20000,"morpho-blue-position:"+target.name);
    fail(shares>=m.trackedShares,"MORPHO_SUPPLY_SHARES_MISMATCH "+target.name);
    directProtocolPosition={kind:"morphoBlueShares",supplyShares:shares,borrowShares,collateral};
   } else if(Number(m.mode)===6) {
    const spoke=new ethers.Contract(m.target,["function getUserSuppliedAssets(uint256,address) view returns(uint256)"],signer);
    const supplied=await bounded(spoke.getUserSuppliedAssets(BigInt(m.marketId),ad),20000,"aave-v4-balance:"+target.name);
    directProtocolPosition={kind:"aaveV4SuppliedAssets",balance:supplied};
   } else if(Number(m.mode)===7) {
    const margin=new ethers.Contract(m.auxiliary,["function getAccountWei((address,uint256),uint256) view returns(bool,uint256)"],signer);
    const [positive,weiValue]=await bounded(margin.getAccountWei([ad,0],BigInt(m.marketId)),20000,"dolomite-account:"+target.name);
    directProtocolPosition={kind:"dolomiteAccountWei",positive,balance:weiValue};
   }
  }
  obj.positionState.push({capId:id,mode:m.mode,target:m.target,auxiliary:m.auxiliary,
    marketId:m.marketId,credit:m.credit,trackedShares:m.trackedShares,
    capAllocation:alloc,livePositionAssets:current,directProtocolPosition});
 }
 // Other-account unsolicited ERC20 donations must not be confused with deployed market value.
 if(positions?.length===Number(observedCount))fail(sum===adapterAssets,"PER_POSITION_SUM_NOT_REAL_ASSETS "+scope);
 evidence.snapshots.push(obj);save();
 console.log("ACCOUNTING_SNAPSHOT",JSON.stringify(x(obj)));
 return obj;
}
async function setup(scope,assets=5000n*U){
 const vault=await deploy("official VaultV2",V2,[owner,USDC],scope);
 const va=await vault.getAddress();
 await tx("set curator",vault.setCurator(owner),scope);
 const adapter=await deploy("CurveYield OmniAdapter v8",OMNI,[va,ETH_ROUTER],scope);
 const ctx={scope,vault,adapter,positions:[]};
 await snapshot("01-before-vault-deposit",ctx);
 const allowAlloc=vault.interface.encodeFunctionData("setIsAllocator",[owner,true]);
 await tx("submit allocator",vault.submit(allowAlloc),scope);
 await tx("activate allocator",vault.setIsAllocator(owner,true),scope);
 const add=vault.interface.encodeFunctionData("addAdapter",[await adapter.getAddress()]);
 await tx("submit adapter",vault.submit(add),scope);
 await tx("activate adapter",vault.addAdapter(await adapter.getAddress()),scope);
 await tx("set max vault earnings rate",vault.setMaxRate(MAX_RATE),scope);
 await tx("approve vault USDC",usdc.approve(va,ethers.MaxUint256),scope);
 await snapshot("02-after-role-and-rate-configuration",ctx);
 await tx("deposit USDC into Morpho Vault V2",vault.deposit(assets,owner),scope);
 await snapshot("03-after-user-deposit",ctx);
 return ctx;
}
async function cap(ctx,t){
 const {vault,adapter,scope}=ctx;
 const key=await adapter.keyOf(t.mode,t.target,t.id,t.aux);
 const idData=await adapter.idData(t.mode,t.target,t.id,t.aux);
 fail(ethers.keccak256(idData)===key,"CAP_ID_MISMATCH");
 const abs=10000000000000n;
 const setAbs=vault.interface.encodeFunctionData("increaseAbsoluteCap",[idData,abs]);
 await tx("submit absolute cap "+t.name,vault.submit(setAbs),scope);
 await tx("set absolute cap "+t.name,vault.increaseAbsoluteCap(idData,abs),scope);
 const setRel=vault.interface.encodeFunctionData("increaseRelativeCap",[idData,WAD]);
 await tx("submit relative cap "+t.name,vault.submit(setRel),scope);
 await tx("set relative cap "+t.name,vault.increaseRelativeCap(idData,WAD),scope);
 const [capAbs,capRel]=await Promise.all([vault.absoluteCap(key),vault.relativeCap(key)]);
 fail(capAbs===abs&&capRel===WAD,"CAP_SET_FAILED");
 return key;
}
async function allocate(ctx,t,amount){
 const {vault,adapter,scope}=ctx;
 await snapshot("04-before-market-allocation:"+t.name,ctx);
 const key=await cap(ctx,t);
 await snapshot("05-after-cap-registration:"+t.name,ctx);
 const receipt=await tx("allocate to real market "+t.name,vault.allocate(await adapter.getAddress(),data(t),amount),scope);
 ctx.positions.push({...t,key});
 // Compare actual callback accounting at the exact mined block; prevent time drift.
 const callBlock={blockTag:receipt.blockNumber};
 const [value,allocated]=await Promise.all([
  adapter.positionAssets(t.mode,t.target,t.id,t.aux,callBlock),
  vault.allocation(key,callBlock)
 ]);
 fail(value>0n,"EMPTY_ALLOCATION "+t.name);
 fail(allocated===value,"ALLOCATION_RETURN_INCORRECT "+t.name+" block="+receipt.blockNumber+" cap="+allocated+" assets="+value);
 fail((await adapter.positionAssets(t.mode,t.target,t.id,t.aux))>0n,"LATEST_POSITION_READ_FAILED "+t.name);
 await snapshot("06-after-real-market-deposit:"+t.name,ctx);
 return {key,value};
}
async function harvestRealYearnV2(ctx,t) {
 // Actual V2 vault keeper harvest is required for new earnings to reach the share price.
 // Impersonation is restricted to the pinned local Anvil fork; no live-chain writes.
 const yearn=new ethers.Contract(t.target,[
  "function withdrawalQueue(uint256) view returns (address)",
  "function pricePerShare() view returns (uint256)",
  "function lastReport() view returns (uint256)"
 ],signer);
 const strategyAddress=await yearn.withdrawalQueue(0);
 fail(strategyAddress!==ZERO,"YEARN_NO_WITHDRAWAL_STRATEGY");
 const strategy=new ethers.Contract(strategyAddress,[
  "function keeper() view returns (address)",
  "function strategist() view returns (address)",
  "function vault() view returns (address)",
  "function estimatedTotalAssets() view returns (uint256)",
  "function harvest()"
 ],signer);
 fail((await strategy.vault()).toLowerCase()===t.target,"YEARN_STRATEGY_WRONG_VAULT");
 const keeper=await strategy.keeper();
 fail(keeper!==ZERO,"YEARN_KEEPER_NOT_SET");
 const pre={strategy:strategyAddress,keeper,estimatedAssets:await strategy.estimatedTotalAssets(),
  pricePerShare:await yearn.pricePerShare(),lastReport:await yearn.lastReport()};
 console.log("YEARN_REAL_HARVEST_BEFORE",JSON.stringify(x(pre)));
 await bounded(provider.send("anvil_setBalance",[keeper,ethers.toBeHex(10n*10n**18n)]),12000,"yearn-local-keeper-gas");
 await bounded(provider.send("anvil_impersonateAccount",[keeper]),12000,"yearn-local-keeper-impersonate");
 try{
  const keeperSigner=await provider.getSigner(keeper);
  await tx("real Yearn V2 keeper strategy.harvest()",strategy.connect(keeperSigner).harvest({gasLimit:9_000_000}),ctx.scope);
 }finally{
  await provider.send("anvil_stopImpersonatingAccount",[keeper]);
 }
 const post={strategy:strategyAddress,keeper,estimatedAssets:await strategy.estimatedTotalAssets(),
  pricePerShare:await yearn.pricePerShare(),lastReport:await yearn.lastReport()};
 console.log("YEARN_REAL_HARVEST_AFTER",JSON.stringify(x(post)));
 // Yearn V2 locks reported profit; wait for the genuine lockedProfit degradation.
 await timeJump(1);
 await snapshot("12a-Yearn-real-keeper-harvest-and-profit-unlock",ctx);
}
async function refreshRealIPOR(ctx,t) {
 // Trigger real IPOR Fusion accounting changes through its real ERC4626 calls.
 const fusion=new ethers.Contract(t.target,[
  "function asset() view returns(address)",
  "function authority() view returns(address)",
  "function totalAssets() view returns(uint256)"
 ],signer);
 fail((await fusion.asset()).toLowerCase()===USDC,"IPOR_NOT_REAL_USDC_VAULT");
 const ad=await ctx.adapter.getAddress();
 const before={totalAssets:await fusion.totalAssets(),positionAssets:await ctx.adapter.positionAssets(t.mode,t.target,t.id,t.aux)};
 console.log("IPOR_REFRESH_BEFORE",JSON.stringify(x({target:t.target,...before})));
 await tx("IPOR real Fusion withdrawal accounting refresh",ctx.vault.deallocate(ad,data(t),1n*U,{gasLimit:9_000_000}),ctx.scope);
 await snapshot("12a-IPOR-after-real-withdrawal-checkpoint",ctx);
 await tx("IPOR real Fusion deposit accounting refresh",ctx.vault.allocate(ad,data(t),1n*U,{gasLimit:9_000_000}),ctx.scope);
 const after={totalAssets:await fusion.totalAssets(),positionAssets:await ctx.adapter.positionAssets(t.mode,t.target,t.id,t.aux)};
 console.log("IPOR_REFRESH_AFTER",JSON.stringify(x({target:t.target,...after})));
 await snapshot("12b-IPOR-after-real-deposit-checkpoint",ctx);
 // IPOR Fusion deliberately caches passive strategy yield. A deposit or exit
 // need not invoke reporting for every market: run the original authenticated
 // reporting function from the actual authorized reporter, solely on Anvil.
 const reporterByVault={
  "0xf8f226da66244f89e70c5b5d1a5c5b0d505eb1d8":"0xc53376985f98a7d9fa25b3b53a22492179b802da",
  "0x6f66b845604dad6e80b2a1472e6cacbbe66a8c40":"0x6d3be3f86fb1139d0c9668bd552f05fcb643e6e6",
  "0xb0f56bb0bf13ee05fef8cd2d8df5ffdfcac7a74f":"0x046b91794da429dae94fd4269957674eb2e2237f",
  "0x3151cee0cdb517c0e7db2b55ff5085e7d1809d90":"0x863c0ccf0b349435ecbaceb14c90d444586cdab8"
 };
 const reportMarketIds={
  "0xf8f226da66244f89e70c5b5d1a5c5b0d505eb1d8":[1n,14n,100002n,7n],
  "0x6f66b845604dad6e80b2a1472e6cacbbe66a8c40":[7n,14n],
  "0xb0f56bb0bf13ee05fef8cd2d8df5ffdfcac7a74f":[ethers.MaxUint256,14n,12n,7n,19n],
  "0x3151cee0cdb517c0e7db2b55ff5085e7d1809d90":[]
 };
 const reporter=reporterByVault[t.target];
 if(reporter){
  const permissions=new ethers.Contract(await fusion.authority(),[
   "function canCall(address,address,bytes4) view returns(bool,uint32)"
  ],signer);
  const reportSelector="0xe9a2e778";
  const permission=await permissions.canCall(reporter,t.target,reportSelector);
  fail(permission[0]===true && permission[1]===0n,
       "IPOR_REAL_REPORTER_NOT_AUTHORIZED "+t.target);
  const ids=reportMarketIds[t.target];
  // Reporter and market IDs were confirmed from successful real Ethereum txs per target.
  // No fabricated revenue, token balance manipulation, or valuation overrides.
  const vaultReporting=new ethers.Contract(t.target,[
   "function authority() view returns(address)",
   "function updateMarketsBalances(uint256[]) returns(uint256)"
  ],signer);
  const preReport={vaultAssets:await fusion.totalAssets(),
   adapterPosition:await ctx.adapter.positionAssets(t.mode,t.target,t.id,t.aux)};
  console.log("IPOR_MARKET_REPORT_BEFORE",JSON.stringify(x({target:t.target,reporter,ids,...preReport})));
  await provider.send("anvil_setBalance",[reporter,ethers.toBeHex(10n*10n**18n)]);
  await provider.send("anvil_impersonateAccount",[reporter]);
  try{
   await tx("real IPOR updateMarketsBalances() authorized keeper reporting",
     vaultReporting.connect(await provider.getSigner(reporter))
       .updateMarketsBalances(ids,{gasLimit:9_000_000}),ctx.scope);
  }finally{
   await provider.send("anvil_stopImpersonatingAccount",[reporter]);
  }
  const postReport={vaultAssets:await fusion.totalAssets(),
   adapterPosition:await ctx.adapter.positionAssets(t.mode,t.target,t.id,t.aux)};
  console.log("IPOR_MARKET_REPORT_AFTER",JSON.stringify(x({target:t.target,...postReport})));
  await snapshot("12c-IPOR-authorized-reporter-market-balance-update",ctx);
  // Morpho Vault V2 has a per-second MAX_RATE earnings throttle. An abrupt
  // USDC profit discovered by a Fusion report cannot instantly appear in
  // Morpho share PPS; let genuine vault accounting recognize it with time.
  // Do not mint, transfer, donate, override oracle prices or bypass this cap.
  await timeJump(1);
  await snapshot("12d-IPOR-one-day-genuine-Morpho-profit-accrual-window",ctx);
 }else console.log("IPOR_NO_AUTHORIZED_REPORTER_KNOWN",t.target);

}
async function accrueMarket(ctx,t) {
 if(t.protocol==="Yearn V2"){await harvestRealYearnV2(ctx,t);}
 if(t.protocol==="IPOR Fusion"){await refreshRealIPOR(ctx,t);}
 if(t.mode===4){
  const comet=new ethers.Contract(t.target,["function accrueAccount(address)"],signer);
  await tx("Compound III real-market accrueAccount",comet.accrueAccount(await ctx.adapter.getAddress()),ctx.scope);
 }else if(t.mode===5){
  const morpho=new ethers.Contract(t.target,["function accrueInterest((address loanToken,address collateralToken,address oracle,address irm,uint256 lltv))"],signer);
  const p=[USDC,WETH,BLUE_ORACLE,BLUE_IRM,860000000000000000n];
  await tx("Morpho Blue accrueInterest actual USDC/WETH market",morpho.accrueInterest(p),ctx.scope);
 }
}
async function trial(t){
 const scope="trial:"+t.name;const record={name:t.name,protocol:t.protocol,target:t.target,mode:t.mode,status:"IN_PROGRESS",snapshots:[]};
 evidence.trials.push(record);save();
 try{
  const ctx=await setup(scope);
  await snapshot("07-before-market-transaction",ctx);
  const p=await allocate(ctx,t,1000n*U);
  const before=await snapshot("08-before-time-jump",ctx);
  if(t.mode===7){
   // Dolomite withdraw enforces a live Chainlink freshness window. Its fork
   // cannot invent 30 days of authentic oracle updates; prove accrued yield
   // inside the real oracle's valid time window instead.
   await timeJump(0.04);await snapshot("09-dolomite-after-0.96-hours",ctx);
   await timeJump(0.04);await snapshot("10-dolomite-after-1.92-hours",ctx);
   await timeJump(0.06);await snapshot("11-dolomite-after-3.36-hours",ctx);
  } else {
   await timeJump(1);await snapshot("09-after-1-day-time-jump",ctx);
   await timeJump(6);await snapshot("10-after-7-day-time-jump",ctx);
   await timeJump(23);await snapshot("11-after-30-day-time-jump-before-market-accrual",ctx);
  }
  await accrueMarket(ctx,t);
  await snapshot("12-after-market-accrual",ctx);
  await tx("vault accrual reads actual market",ctx.vault.accrueInterest(),scope);
  const after=await snapshot("13-after-morpho-vault-accrual",ctx);
  const gained=await ctx.adapter.positionAssets(t.mode,t.target,t.id,t.aux);
  fail(gained>p.value,"NO_POSITIVE_REAL_MARKET_YIELD "+t.name+" before="+p.value+" now="+gained);
  fail(after.previewRedeemOneShare>before.previewRedeemOneShare,"SHARE_PRICE_NOT_HIGHER "+t.name);
  const beforeVaultBalance=await usdc.balanceOf(await ctx.vault.getAddress());
  await snapshot("14-before-market-deallocation",ctx);
  await tx("deallocate market and return real USDC to vault",ctx.vault.deallocate(await ctx.adapter.getAddress(),data(t),200n*U),scope);
  const afterVaultBalance=await usdc.balanceOf(await ctx.vault.getAddress());
  fail(afterVaultBalance>=beforeVaultBalance+200n*U,"DEALLOCATE_DID_NOT_DELIVER_USDC");
  const afterWithdraw=await snapshot("15-after-market-deallocation",ctx);
  const newValue=await ctx.adapter.positionAssets(t.mode,t.target,t.id,t.aux);
  fail((await ctx.vault.allocation(p.key))===newValue,"POST_WITHDRAW_CAP_ALLOCATION_MISMATCH");
  const shares=(await ctx.vault.balanceOf(owner))/5n;
  const receivedPreview=await ctx.vault.previewRedeem(shares);
  const initialEquivalent=shares*before.previewRedeemOneShare/WAD;
  fail(receivedPreview>initialEquivalent,"NO_YIELD_AT_REDEMPTION");
  await snapshot("16-before-higher-price-vault-redemption",ctx);
  const walletBefore=await usdc.balanceOf(owner);
  // EstimateGas may fail on deep ERC-4626 strategy call stacks despite a
  // valid transaction; submit an explicit bounded gas limit and require receipt status=1.
  await tx("user redeems Morpho Vault V2 shares at higher value",ctx.vault.redeem(shares,owner,owner,{gasLimit:8_000_000}),scope);
  const redeemed=(await usdc.balanceOf(owner))-walletBefore;
  fail(redeemed>=receivedPreview&&redeemed>initialEquivalent,"REDEEM_DID_NOT_RETURN_HIGHER_SHARE_VALUE");
  const ending=await snapshot("17-after-user-redemption-with-active-allocation",ctx);
  fail(ending.activeMarketCount>0n&&ending.adapterAssets>0n,"POSITION_DID_NOT_REMAIN_ACTIVE");
  record.status="PROVEN_LOCAL_FORK";record.asset=USDC;record.startPositionAssets=p.value;
  record.endPositionAssets=newValue;record.yieldEarned=gained-p.value;
  record.sharePpsBefore=before.previewRedeemOneShare;record.sharePpsAfter=after.previewRedeemOneShare;
  record.redeemedAssets=redeemed;record.redeemedShares=shares;record.hasActiveEndState=true;
  console.log("LIVE_FORK_PROTOCOL_PASS",t.name,"yield",String(record.yieldEarned));
 }catch(e){
  record.status="NOT_PROVEN";record.error=String(e.stack||e).slice(0,1800);
  console.error("LIVE_FORK_PROTOCOL_FAIL",t.name,record.error);
 }finally{save();}
 return record;
}
async function portfolio(passed){
 const scope="portfolio:multi-protocol-USDC";
 const rec={status:"IN_PROGRESS",qualifyingMarkets:passed.map(t=>t.name)};
 evidence.portfolio=rec;save();
 try{
  fail(passed.length>0,"NO_VERIFIED_PROTOCOLS");
  const ctx=await setup(scope,15000n*U);
  await snapshot("P01-before-deposit-allocations",ctx);
  const starts=[];
  for(const t of passed){
   const p=await allocate(ctx,t,750n*U);
   starts.push({...t,key:p.key,assetsBefore:p.value});
   await snapshot("P02-after-each-market-added:"+t.name,ctx);
  }
  const initial=await snapshot("P03-all-markets-active-before-timejump",ctx);
  await timeJump(1);await snapshot("P04-all-active-1-day-checkpoint",ctx);
  await timeJump(6);await snapshot("P05-all-active-7-day-checkpoint",ctx);
  await timeJump(23);await snapshot("P06-all-active-30-day-checkpoint",ctx);
  for(const t of passed){await accrueMarket(ctx,t);await snapshot("P07-after-individual-market-accrual:"+t.name,ctx);}
  await tx("portfolio Morpho Vault V2 accrueInterest",ctx.vault.accrueInterest(),scope);
  const postAccrual=await snapshot("P08-portfolio-accrued-all-markets-active",ctx);
  fail(postAccrual.previewRedeemOneShare>initial.previewRedeemOneShare,"PORTFOLIO_SHARE_RATE_NOT_HIGHER");
  for(const position of starts){
   const p=await ctx.adapter.positionAssets(position.mode,position.target,position.id,position.aux);
   fail(p>position.assetsBefore,"PORTFOLIO_PROTOCOL_WITHOUT_YIELD "+position.name);
  }
  for(const t of passed){
   await snapshot("P09-before-each-position-withdraw:"+t.name,ctx);
   const balanceBefore=await usdc.balanceOf(await ctx.vault.getAddress());
   await tx("portfolio withdraw 75 USDC from "+t.name,ctx.vault.deallocate(await ctx.adapter.getAddress(),data(t),75n*U),scope);
   fail((await usdc.balanceOf(await ctx.vault.getAddress()))>=balanceBefore+75n*U,"PORTFOLIO_DEALLOCATE_MISSING_ASSETS "+t.name);
   const key=await ctx.adapter.keyOf(t.mode,t.target,t.id,t.aux);
   fail((await ctx.vault.allocation(key))===await ctx.adapter.positionAssets(t.mode,t.target,t.id,t.aux),"PORTFOLIO_CAP_MISMATCH "+t.name);
   await snapshot("P10-after-each-position-withdraw:"+t.name,ctx);
  }
  const shares=(await ctx.vault.balanceOf(owner))/10n;
  const startingShareValue=shares*initial.previewRedeemOneShare/WAD;
  const walletBefore=await usdc.balanceOf(owner);
  await snapshot("P11-before-final-positive-PPS-user-redeem",ctx);
  await tx("portfolio user redeems vault shares",ctx.vault.redeem(shares,owner,owner),scope);
  const received=(await usdc.balanceOf(owner))-walletBefore;
  fail(received>startingShareValue,"PORTFOLIO_REDEMPTION_NOT_PROFITABLE");
  const ending=await snapshot("P12-final-portfolio-active-allocations-and-accounting",ctx);
  fail(ending.activeMarketCount===BigInt(passed.length),"PORTFOLIO_DID_NOT_PRESERVE_ACTIVE_MARKETS");
  rec.status="PROVEN_LOCAL_FORK";rec.vault=await ctx.vault.getAddress();rec.adapter=await ctx.adapter.getAddress();
  rec.startingSharePps=initial.previewRedeemOneShare;rec.finalSharePps=ending.previewRedeemOneShare;
  rec.redeemedUnderlying=received;rec.redeemedShares=shares;
  rec.finalActivePositions=ending.positionState;rec.finalTotalAssets=ending.vaultTotalAssets;
  console.log("LIVE_FORK_PORTFOLIO_PASS",passed.length,rec.vault,rec.finalTotalAssets.toString());
 }catch(e){rec.status="NOT_PROVEN";rec.error=String(e.stack||e).slice(0,1800);console.error("LIVE_FORK_PORTFOLIO_FAIL",rec.error);}
 save();
}

async function extendedFiveTrial(spec) {
 const scope="extended-five:"+spec.name;
 const result={name:spec.name,market:spec.market,target:spec.target,asset:spec.asset,requestedMethod:"Morpho Vault V2 -> OmniAdapter v8 -> protocol",status:"IN_PROGRESS",readProbes:{},receipts:[]};
 evidence.extendedFive.push(result);save();
 const target=new ethers.Contract(spec.target,[
  "function asset() view returns(address)",
  "function maxDeposit(address) view returns(uint256)",
  "function previewRedeem(uint256) view returns(uint256)",
  "function getTokensIn() view returns(address[])",
  "function exchangeRate() view returns(uint256)",
  "function stakingToken() view returns(address)"
 ],signer);
 const get=async(label,fn)=>{try{result.readProbes[label]=x(await bounded(fn(),12000,"probe:"+spec.name+":"+label));}catch(e){result.readProbes[label]="REVERT_OR_MISSING_ABI:"+String(e.shortMessage||e.message).slice(0,140);}save();};
 await get("ERC4626_asset",()=>target.asset());
 await get("ERC4626_maxDeposit",()=>target.maxDeposit(owner));
 await get("ERC4626_previewRedeem",()=>target.previewRedeem(10n**BigInt(spec.units)));
 if(spec.name==="Pendle"){await get("Pendle_SY_getTokensIn",()=>target.getTokensIn());await get("Pendle_SY_exchangeRate",()=>target.exchangeRate());}
 if(spec.name==="Convex"){
  const actualPool=new ethers.Contract("0x3Fe65692bfCD0e6CF84cB1E7d24108E434A7587e",
   ["function stakingToken() view returns(address)"],signer);
  await get("nativeConvexRewardPool_stakingToken",()=>actualPool.stakingToken());
 }
 try{
  const underlying=new ethers.Contract(spec.asset,ERC20,signer);
  const scale=10n**BigInt(spec.units);
  if(spec.holder){
   const wallet=await underlying.balanceOf(owner);
   if(wallet<1000n*scale){
    const sourceBal=await underlying.balanceOf(spec.holder);
    fail(sourceBal>=1000n*scale,"SOURCE_BOUND_REAL_TOKEN_HOLDER_INSUFFICIENT "+sourceBal);
    await provider.send("anvil_setBalance",[spec.holder,ethers.toBeHex(10n*10n**18n)]);
    await provider.send("anvil_impersonateAccount",[spec.holder]);
    try{
     await tx("source-owned underlying token transfer on local Anvil",
       underlying.connect(await provider.getSigner(spec.holder)).transfer(owner,1000n*scale,{gasLimit:700000}),scope);
    }finally{await provider.send("anvil_stopImpersonatingAccount",[spec.holder]);}
   }
  }
  const vault=await deploy("official VaultV2 for "+spec.name,V2,[owner,spec.asset],scope);
  const va=await vault.getAddress();
  await tx("set curator",vault.setCurator(owner),scope);
  const adapter=await deploy("OmniAdapter v8 for "+spec.name,OMNI,[va,ETH_ROUTER],scope);
  const ad=await adapter.getAddress();
  const allocRole=vault.interface.encodeFunctionData("setIsAllocator",[owner,true]);
  await tx("submit allocator",vault.submit(allocRole),scope);
  await tx("activate allocator",vault.setIsAllocator(owner,true),scope);
  const allow=vault.interface.encodeFunctionData("addAdapter",[ad]);
  await tx("submit adapter",vault.submit(allow),scope);
  await tx("activate adapter",vault.addAdapter(ad),scope);
  await tx("set Morpho maximum earnings rate",vault.setMaxRate(MAX_RATE),scope);
  if(spec.holder){
   await tx("approve source-bound asset to parent Vault V2",underlying.approve(va,ethers.MaxUint256),scope);
   await tx("deposit actual source-bound assets to parent Vault V2",vault.deposit(800n*scale,owner,{gasLimit:8_000_000}),scope);
  }
  const key=await adapter.keyOf(1,spec.target,HASH,ZERO);
  const idData=await adapter.idData(1,spec.target,HASH,ZERO);
  const addAbs=vault.interface.encodeFunctionData("increaseAbsoluteCap",[idData,10n**32n]);
  const addRel=vault.interface.encodeFunctionData("increaseRelativeCap",[idData,WAD]);
  await tx("submit cap",vault.submit(addAbs),scope);
  await tx("raise absolute cap",vault.increaseAbsoluteCap(idData,10n**32n),scope);
  await tx("submit relative cap",vault.submit(addRel),scope);
  await tx("raise relative cap",vault.increaseRelativeCap(idData,WAD),scope);
  const dat=abi.encode(["uint8","address","bytes32","address","uint256","bytes"],[1,spec.target,HASH,ZERO,0,"0x"]);
  result.before={vaultAssets:await vault.totalAssets(),sharePps:await vault.previewRedeem(WAD),
   positionAssets:await adapter.positionAssets(1,spec.target,HASH,ZERO)};
  console.log("EXTENDED_FIVE_BEFORE",JSON.stringify(x({...result.before,name:spec.name,market:spec.market})));
   const investedReceipt=await tx("real native protocol investment",vault.allocate(ad,dat,100n*scale,{gasLimit:9_000_000}),scope);
  const positionAtBlock=await adapter.positionAssets(1,spec.target,HASH,ZERO,{blockTag:investedReceipt.blockNumber});
  const capAtBlock=await vault.allocation(key,{blockTag:investedReceipt.blockNumber});
  result.invested=positionAtBlock;
  result.allocationAtDepositBlock=capAtBlock;
  fail(positionAtBlock>0n,"NO_ACTIVE_POSITION");
  fail(capAtBlock===positionAtBlock,"EXTENDED_CAP_ALLOCATION_MISMATCH_AT_RECEIPT_BLOCK");
  const invested=positionAtBlock;
  await timeJump(30);
  if(spec.name==="Fraxlend"){
   // FraxlendPairCore exposes addInterest(bool), NOT addInterest().
   // Source: FraxFinance/fraxlend src/contracts/FraxlendPairCore.sol.
   const pair=new ethers.Contract(spec.target,["function addInterest(bool)"],signer);
   await tx("Fraxlend actual pair addInterest(bool) after 30 days",pair.addInterest(true,{gasLimit:9_000_000}),scope);
  }
  if(spec.name==="Convex"){
   // Aladdin aCRV is a real ERC4626 auto-compounding Convex position;
   // its delegated rewards need a real harvest, not a synthetic donation.
   const harvestAddress="0xfa86aa141e45da5183b42792d99dede3d26ec515";
   const compounder=new ethers.Contract(spec.target,
      ["function harvest(address,uint256) returns(uint256)"],signer);
   await provider.send("anvil_setBalance",[harvestAddress,ethers.toBeHex(10n*10n**18n)]);
   await provider.send("anvil_impersonateAccount",[harvestAddress]);
   try{
    await tx("real Aladdin Convex compounder harvest via authorized harvester",
      compounder.connect(await provider.getSigner(harvestAddress))
        .harvest(harvestAddress,0,{gasLimit:9_000_000}),scope);
   }catch(e){
    result.harvestFailure=String(e.shortMessage||e.message).slice(0,400);
    console.log("CONVEX_HARVEST_NOT_EXECUTABLE",result.harvestFailure);
   }finally{
    await provider.send("anvil_stopImpersonatingAccount",[harvestAddress]);
   }
  }
  await tx("accrue official Morpho Vault V2",vault.accrueInterest({gasLimit:9_000_000}),scope);
  await timeJump(1);
  await tx("recognize rate-limited market profit",vault.accrueInterest({gasLimit:9_000_000}),scope);
  result.accrued={positionAssets:await adapter.positionAssets(1,spec.target,HASH,ZERO),
    vaultAssets:await vault.totalAssets(),sharePps:await vault.previewRedeem(WAD)};
  console.log("EXTENDED_FIVE_ACCRUED",JSON.stringify(x({...result.accrued,name:spec.name})));
  fail(result.accrued.positionAssets>invested,"EXTENDED_NO_POSITIVE_NATIVE_MARKET_YIELD");
  fail(result.accrued.sharePps>result.before.sharePps,"EXTENDED_NO_HIGHER_MORPHO_SHARE_RATE");
  const balanceBefore=await underlying.balanceOf(va);
  await tx("withdraw directly from real protocol",vault.deallocate(ad,dat,20n*scale,{gasLimit:9_000_000}),scope);
  fail((await underlying.balanceOf(va))>=balanceBefore+20n*scale,"EXTENDED_UNDERLYING_NOT_RETURNED");
  const beforeWallet=await underlying.balanceOf(owner);
  const shares=await vault.balanceOf(owner)/5n;
  await tx("redeem official Morpho V2 share at appreciated rate",
    vault.redeem(shares,owner,owner,{gasLimit:9_000_000}),scope);
  result.ending={positionAssets:await adapter.positionAssets(1,spec.target,HASH,ZERO),
    vaultAssets:await vault.totalAssets(),sharePps:await vault.previewRedeem(WAD),
    returnedUnderlying:(await underlying.balanceOf(owner))-beforeWallet,
    activeMarketCount:await adapter.marketCount()};
  fail(result.ending.positionAssets>0n&&result.ending.activeMarketCount>0n,"EXTENDED_POSITION_NOT_LEFT_ACTIVE");
  result.status="PROVEN_LOCAL_FORK";result.yieldEarned=result.accrued.positionAssets-invested;
  console.log("EXTENDED_FIVE_PASS",JSON.stringify(x(result)));
 }catch(e){
  result.status="NOT_PROVEN";
  result.error=String(e.stack||e).slice(0,1300);
  // Native Pendle SY has a different ABI from ERC4626. Prove its real
  // protocol deposit and redemption separately; never call this OmniAdapter proof.
  if(spec.name==="Pendle"){
   const underlying=new ethers.Contract(spec.asset,ERC20,signer);
   const sy=new ethers.Contract(spec.target,[
      "function getTokensIn() view returns(address[])",
      "function getTokensOut() view returns(address[])",
      "function previewDeposit(address,uint256) view returns(uint256)",
      "function previewRedeem(address,uint256) view returns(uint256)",
      "function deposit(address,address,uint256,uint256) payable returns(uint256)",
      "function redeem(address,uint256,address,uint256,bool) returns(uint256)",
      "function balanceOf(address) view returns(uint256)"
   ],signer);
   const direct={status:"IN_PROGRESS"};
   try{
    direct.tokensIn=await sy.getTokensIn();direct.tokensOut=await sy.getTokensOut();
    direct.previewDeposit=await sy.previewDeposit(spec.asset,10n**BigInt(spec.units));
    const before=await sy.balanceOf(owner);
    await tx("real Pendle SY direct interface approve",underlying.approve(spec.target,ethers.MaxUint256),scope);
    await tx("real Pendle SY native deposit USDC",sy.deposit(owner,spec.asset,10n**BigInt(spec.units),0,{gasLimit:9_000_000}),scope);
    const receivedShares=(await sy.balanceOf(owner))-before;
    fail(receivedShares>0n,"PENDLE_NATIVE_DEPOSIT_NO_SHARES");
    direct.receivedShares=receivedShares;
    direct.previewRedeem=await sy.previewRedeem(spec.asset,receivedShares);
    await tx("real Pendle SY native redeem into USDC",
      sy.redeem(owner,receivedShares,spec.asset,0,false,{gasLimit:9_000_000}),scope);
    direct.redeemedAll=(await sy.balanceOf(owner))===before;
    fail(direct.redeemedAll,"PENDLE_NATIVE_REDEEM_SHARES_REMAIN");
    direct.status="PROVEN_NATIVE_INTERFACE_NOT_OMNIADAPTER";
   }catch(nativeError){direct.status="NOT_PROVEN";direct.error=String(nativeError.stack||nativeError).slice(0,1100);}
   result.directProtocolProof=direct;
  }
  console.log("EXTENDED_FIVE_NOT_PROVEN",JSON.stringify(x({name:spec.name,error:result.error,directProtocolProof:result.directProtocolProof})));
 }finally{save();}
 return result;
}


// Regression of genuine realized losses, not synthetic token minting or price edits.
// A live IPOR vault that actually loses value over the fork must reduce Vault V2
// NAV and still allow a correctly priced partial market withdrawal + user redemption.
async function genuineLossTrial() {
 const scope="loss-regression:real-negative-return-fusion-usdc";
 const rec={status:"IN_PROGRESS",name:"real-negative-return-IPOR-Fusion",target:"0x3151cee0cdb517c0e7db2b55ff5085e7d1809d90"};
 evidence.lossTrial=rec;save();
 const t={name:rec.name,protocol:"IPOR Fusion",mode:1,target:rec.target,id:HASH,aux:ZERO,extra:"0x"};
 try{
  const ctx=await setup(scope);
  const p=await allocate(ctx,t,1000n*U);
  const before=await snapshot("L01-before-actual-market-loss",ctx);
  await timeJump(30);
  // Real Fusion fees and strategy market accounting are observed from the pinned
  // archive source. Run source-verified transactions, including authorized keeper.
  await refreshRealIPOR(ctx,t);
  await tx("Morpho Vault V2 accounts actual negative strategy NAV",ctx.vault.accrueInterest({gasLimit:9_000_000}),scope);
  const down=await snapshot("L02-after-actual-market-loss-and-V2-recognition",ctx);
  const afterAssets=await ctx.adapter.positionAssets(t.mode,t.target,t.id,t.aux);
  rec.beforePosition=p.value;rec.afterLossPosition=afterAssets;
  rec.initialSharePps=before.previewRedeemOneShare;
  rec.lossSharePps=down.previewRedeemOneShare;
  fail(afterAssets<p.value,"LOSS_TEST_MARKET_DID_NOT_LOSE_VALUE");
  fail(down.previewRedeemOneShare<before.previewRedeemOneShare,"LOSS_TEST_NAV_NOT_REDUCED");
  const va=await ctx.vault.getAddress(),ad=await ctx.adapter.getAddress();
  const idleBefore=await usdc.balanceOf(va);
  await tx("real withdrawal from losing strategy without hiding its NAV haircut",
    ctx.vault.deallocate(ad,data(t),200n*U,{gasLimit:9_000_000}),scope);
  const idleAfter=await usdc.balanceOf(va);
  fail(idleAfter>=idleBefore+200n*U,"LOSS_TEST_DEALLOCATE_FAILED");
  const shares=(await ctx.vault.balanceOf(owner))/5n;
  const lowerPreview=await ctx.vault.previewRedeem(shares);
  const noLossEquivalent=shares*before.previewRedeemOneShare/WAD;
  fail(lowerPreview<noLossEquivalent,"LOSS_TEST_SHARE_PAYOUT_NOT_REPRICED");
  const userBefore=await usdc.balanceOf(owner);
  await tx("user redeems V2 shares at actual reduced value",
    ctx.vault.redeem(shares,owner,owner,{gasLimit:9_000_000}),scope);
  const received=(await usdc.balanceOf(owner))-userBefore;
  fail(received>=lowerPreview,"LOSS_TEST_REDEMPTION_UNDERPAID");
  fail(received<noLossEquivalent,"LOSS_TEST_DID_NOT_SOCIALIZE_LOSS");
  const ending=await snapshot("L03-after-reduced-price-redeem-while-loss-position-active",ctx);
  fail(ending.activeMarketCount>0n&&ending.adapterAssets>0n,"LOSS_TEST_POSITION_CLOSED");
  rec.status="PROVEN_LOSS_PRICED_REDEMPTION";
  rec.lossAmount=p.value-afterAssets;
  rec.redeemedAssets=received;
  rec.redeemWithoutLoss=noLossEquivalent;
  rec.endingPositionAssets=ending.adapterAssets;
  console.log("GENUINE_LOSS_REDEMPTION_PASS",JSON.stringify(x(rec)));
 }catch(e){
  rec.status="NOT_PROVEN";rec.error=String(e.stack||e).slice(0,1800);
  console.error("GENUINE_LOSS_REDEMPTION_FAIL",rec.error);
 }finally{save();}
 return rec;
}


async function converterTrial(){
 const scope="converter-weth-usdc-dai";
 const DAI="0x6b175474e89094c44da98b954eedeac495271d0f";
 evidence.acceptance="converter factory + genuine two-way swaps + vault-native cap/NAV + multiple real markets + native redemption";
 const routerAddress="0xa4a533025fef8d3446e7cb8a434824e1ee865b00";
 const factoryAddress="0xa1d94f746defa1928926b84fb2596c06926c0405";
 const pool="0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640",daiPool="0xc2e9f25be6257c210d7adf0d4cd6e3e881ba25f8";
 const router=new ethers.Contract(routerAddress,[
  "function owner() view returns(address)","function feeBps() view returns(uint16)",
  "function routeLength(address,address) view returns(uint256)",
  "function getAmountOut(address,address,uint256) view returns(uint256)",
  "function guardedMinOut(address,address,uint256) view returns(uint256)",
  "function setRouteConfig(address,address,(uint16,address,address,bytes32,bytes,(address,bytes4,bytes,bool,uint8))[],uint16,uint16)"
 ],signer);
 const nativeFactory=new ethers.Contract(factoryAddress,[
  "function createVaultV2(address,address,bytes32) returns(address)",
  "function vaultV2(address,address,bytes32) view returns(address)",
  "function isVaultV2(address) view returns(bool)"
 ],signer);
 const getArtifact=name=>{const j=JSON.parse(readFileSync(".omni-v8-build/out/OmniAdapterConverter.sol/"+name+".json","utf8"));return {abi:j.abi,bytecode:j.bytecode.object};};
 const reject=async(label,fn)=>{let reverted=false;try{await fn();}catch(e){if(e.code!=="CALL_EXCEPTION")throw e;reverted=true;}fail(reverted,label);console.log("CONVERTER_REJECTION_PASS",label);};
 const weth=new ethers.Contract(WETH,[...ERC20.fragments,"function deposit() payable"],signer);
 const salt="0x435943524f53533101"+ethers.id("omni-converter-v15-local").slice(20);
 await tx("create real official WETH vault",nativeFactory.createVaultV2(owner,WETH,salt,{gasLimit:15000000}),scope);
 const va=await nativeFactory.vaultV2(owner,WETH,salt);
 fail(await nativeFactory.isVaultV2(va),"CONVERTER_FACTORY_UNREGISTERED_VAULT");
 const vault=new ethers.Contract(va,V2.abi,signer);
 const factory=await deploy("OmniAdapterConverterFactory",getArtifact("OmniAdapterConverterFactory"),[factoryAddress,WAD,routerAddress],scope);
 await reject("unregistered vault rejected",()=>factory.createAdapter.staticCall(owner,salt));
 const routeOwner=await router.owner();
 await provider.send("anvil_setBalance",[routeOwner,ethers.toBeHex(100n*WAD)]);
 await provider.send("anvil_impersonateAccount",[routeOwner]);
 const routeSigner=await provider.getSigner(routeOwner);
 for(const [from,to,routePool] of [[WETH,USDC,pool],[USDC,WETH,pool],[WETH,DAI,daiPool],[DAI,WETH,daiPool]]){
  const hop=[2,to,routePool,HASH,abi.encode(["uint32"],[300]),[ZERO,"0x00000000","0x",false,0]];
  await tx("configure actual Uniswap V3 route on fork only "+from,router.connect(routeSigner).setRouteConfig(from,to,[hop],await router.feeBps(),150,{gasLimit:2000000}),scope);
  fail(await router.routeLength(from,to)>0n,"CONVERTER_ROUTE_MISSING");
 }
 await provider.send("anvil_stopImpersonatingAccount",[routeOwner]);
 const baseOwner=await factory.owner();
 await provider.send("anvil_setBalance",[baseOwner,ethers.toBeHex(100n*WAD)]);
 await provider.send("anvil_impersonateAccount",[baseOwner]);
 const feeOwner=await provider.getSigner(baseOwner),feeRecipient=ethers.getAddress(ethers.dataSlice(ethers.id("curveyield-converter-fee-recipient-v13"),12)),fee=10n**15n;
 await provider.send("anvil_setBalance",[feeRecipient,"0x0"]);
 await tx("set base factory fee locally",factory.connect(feeOwner).setCreationFee(fee),scope);
 await tx("set base factory recipient locally",factory.connect(feeOwner).setFeeRecipient(feeRecipient),scope);
 await provider.send("anvil_stopImpersonatingAccount",[baseOwner]);
 await reject("incorrect creation fee",()=>factory.createAdapter.staticCall(va,salt));
 await reject("altered creation salt cannot disable an enabled vault",()=>factory.createAdapter.staticCall(va,"0x435943524f53533100"+salt.slice(20),{value:fee}));
 await reject("uncommitted salt cannot select a mode",()=>factory.createAdapter.staticCall(va,ethers.id("uncommitted"),{value:fee}));
 fail(await factory.creationFee()===fee&&(await factory.feeRecipient()).toLowerCase()===feeRecipient.toLowerCase(),"CONVERTER_FEE_POLICY_MISMATCH");
 const balanceBefore=BigInt(await provider.send("eth_getBalance",[feeRecipient,"latest"]));
 const cr=await tx("create converter through factory",factory.createAdapter(va,salt,{value:fee,gasLimit:15000000}),scope);
 const feeBefore=BigInt(await provider.send("eth_getBalance",[feeRecipient,ethers.toQuantity(cr.blockNumber-1)]));
 const feeAfter=BigInt(await provider.send("eth_getBalance",[feeRecipient,ethers.toQuantity(cr.blockNumber)]));
 const latestBalance=BigInt(await provider.send("eth_getBalance",[feeRecipient,"latest"]));
 const receipt=await provider.getTransactionReceipt(cr.hash);
 const event=receipt.logs.filter(l=>l.address.toLowerCase()===factory.target.toLowerCase()).map(l=>{try{return factory.interface.parseLog(l)}catch{return null}}).find(l=>l?.name==="OmniAdapterCreated");
 console.log("CONVERTER_FEE_BALANCES",String(balanceBefore),String(feeBefore),String(feeAfter),String(latestBalance),String(fee),feeRecipient,event?.args?.map(String));
 if(latestBalance!==balanceBefore+fee||feeAfter!==feeBefore+fee){
  try{console.log("CONVERTER_FEE_TRACE",JSON.stringify(await provider.send("debug_traceTransaction",[cr.hash,{tracer:"callTracer"}])))}catch(e){console.log("CONVERTER_FEE_TRACE_UNAVAILABLE",e.shortMessage??e.message)}
 }
 fail(event&&event.args[2]===fee&&event.args[3].toLowerCase()===feeRecipient.toLowerCase(),"CONVERTER_FEE_EVENT_MISMATCH");
 fail(latestBalance===balanceBefore+fee&&feeAfter===feeBefore+fee,"CONVERTER_FEE_NOT_FORWARDED");
 const ad=await factory.adapterOf(va);
 const adapter=new ethers.Contract(ad,getArtifact("OmniAdapterConverter").abi,signer);
 fail((await adapter.asset()).toLowerCase()===WETH&&
      (await adapter.parentVault()).toLowerCase()===va.toLowerCase()&&(await adapter.swapper()).toLowerCase()===routerAddress,"CONVERTER_BINDING");
 await reject("duplicate converter",()=>factory.createAdapter.staticCall(va,salt,{value:fee}));
 await tx("set curator",vault.setCurator(owner),scope);
 for(const [method,args] of [["setIsAllocator",[owner,true]],["addAdapter",[ad]]]){
  await tx("submit "+method,vault.submit(vault.interface.encodeFunctionData(method,args)),scope);
  await tx("execute "+method,vault[method](...args),scope);
 }
 await tx("set maximum rate",vault.setMaxRate(MAX_RATE),scope);
 await tx("wrap actual ETH",weth.deposit({value:3n*WAD}),scope);
 await tx("approve vault WETH",weth.approve(va,ethers.MaxUint256),scope);
 await tx("deposit WETH",vault.deposit(3n*WAD,owner,{gasLimit:9000000}),scope);
 const records=[];
 const positions=[{...targets[0],id:ethers.zeroPadValue(USDC,32),token:USDC},
  {...targets[0],name:"aave-v3-dai",id:ethers.zeroPadValue(DAI,32),token:DAI},
  {...targets[0],name:"aave-v3-weth",token:WETH}, {...targets[8],token:USDC}];
 for(const t of positions){
  const key=await adapter.keyOf(t.mode,t.target,t.id,t.aux),idData=await adapter.idData(t.mode,t.target,t.id,t.aux);
  fail(ethers.keccak256(idData)===key,"CONVERTER_CAP_ID");
  for(const [method,args] of [["increaseAbsoluteCap",[idData,10n*WAD]],["increaseRelativeCap",[idData,WAD]]]){
   await tx("submit "+method+" "+t.name,vault.submit(vault.interface.encodeFunctionData(method,args)),scope);
   await tx("execute "+method+" "+t.name,vault[method](...args),scope);
  }
  await reject("unauthorized callback "+t.name,()=>adapter.allocate.staticCall(data(t),WAD, "0x00000000",owner));
  const ar=await tx("allocate converted WETH "+t.name,vault.allocate(ad,data(t),WAD/2n,{gasLimit:9000000}),scope);
  const m=await adapter.markets(key);fail(m.token.toLowerCase()===t.token,"CONVERTER_POSITION_TOKEN");
  const b={blockTag:ar.blockNumber},value=await adapter.positionAssets(t.mode,t.target,t.id,t.aux,b);
  fail(value>WAD/4n&&value<WAD&&value===await vault.allocation(key,b),"CONVERTER_NATIVE_CAP");
  const idle=await weth.balanceOf(va),wanted=WAD/10n;
  const dr=await tx("deallocate through real reverse swap "+t.name,vault.deallocate(ad,data(t),wanted,{gasLimit:9000000}),scope);
  const after=await adapter.positionAssets(t.mode,t.target,t.id,t.aux,{blockTag:dr.blockNumber});
  fail(await weth.balanceOf(va)===idle+wanted,"CONVERTER_NATIVE_DELIVERY");
  fail(after<value&&after===await vault.allocation(key,{blockTag:dr.blockNumber}),"CONVERTER_DEALLOCATION_CAP");
  records.push({market:t.name,token:t.token,initialNativeValue:value,remainingNativeValue:after,withdrawnNative:wanted});
 }
 fail(await adapter.marketCount()===BigInt(positions.length),"CONVERTER_MULTI_MARKET_COUNT");
 const real=await adapter.realAssets();
 const values=await Promise.all(positions.map(t=>adapter.positionAssets(t.mode,t.target,t.id,t.aux)));
 fail(real===values.reduce((x,y)=>x+y,0n),"CONVERTER_SUM_NAV");
 const before=await weth.balanceOf(owner);
 await tx("withdraw user WETH",vault.withdraw(WAD/5n,owner,owner,{gasLimit:9000000}),scope);
 fail(await weth.balanceOf(owner)===before+WAD/5n,"CONVERTER_USER_PAYOUT");
 const noSwapSalt="0x435943524f53533100"+ethers.id("omni-converter-v15-disabled").slice(20);
 await tx("create native-only official vault",nativeFactory.createVaultV2(owner,WETH,noSwapSalt,{gasLimit:15000000}),scope);
 const nv=await nativeFactory.vaultV2(owner,WETH,noSwapSalt),nativeVault=new ethers.Contract(nv,V2.abi,signer);
 await reject("altered creation salt cannot enable a disabled vault",()=>factory.createAdapter.staticCall(nv,"0x435943524f53533101"+noSwapSalt.slice(20),{value:fee}));
 await tx("create immutable native-only converter",factory.createAdapter(nv,noSwapSalt,{value:fee,gasLimit:15000000}),scope);
 const na=await factory.adapterOf(nv),nativeAdapter=new ethers.Contract(na,getArtifact("OmniAdapterConverter").abi,signer);
 fail(await nativeAdapter.swapper()===ZERO,"NATIVE_MODE_NOT_DISABLED");
 await reject("cannot change selected mode",()=>factory.createAdapter.staticCall(nv,noSwapSalt,{value:fee}));
 await tx("set native-only curator",nativeVault.setCurator(owner),scope);
 for(const [method,args] of [["setIsAllocator",[owner,true]],["setAdapterRegistry",[await factory.getAddress()]],["abdicate",[nativeVault.interface.getFunction("setAdapterRegistry").selector]],["addAdapter",[na]]]){
  await tx("submit native-only "+method,nativeVault.submit(nativeVault.interface.encodeFunctionData(method,args)),scope);
  await tx("execute native-only "+method,nativeVault[method](...args),scope);
 }
 fail(await nativeVault.abdicated(nativeVault.interface.getFunction("setAdapterRegistry").selector),"REGISTRY_NOT_PERMANENT");
 await tx("submit replacement registry",nativeVault.submit(nativeVault.interface.encodeFunctionData("setAdapterRegistry",[ZERO])),scope);
 await reject("registry replacement permanently disabled",()=>nativeVault.setAdapterRegistry.staticCall(ZERO));
 const rogue=await deploy("independent cross-asset adapter",getArtifact("OmniAdapterConverter"),[nv,routerAddress],scope);
 await tx("submit unauthorized substitute adapter",nativeVault.submit(nativeVault.interface.encodeFunctionData("addAdapter",[await rogue.getAddress()])),scope);
 await reject("substitute adapter rejected by native registry",async()=>nativeVault.addAdapter.staticCall(await rogue.getAddress()));
 await tx("approve native-only vault WETH",weth.approve(nv,ethers.MaxUint256),scope);
 await tx("wrap ETH for native-only vault",weth.deposit({value:WAD}),scope);
 await tx("deposit native-only WETH",nativeVault.deposit(WAD,owner,{gasLimit:9000000}),scope);
 const nt=positions[2],ct=positions[0];
 for(const t of [nt,ct]){
  const idData=await nativeAdapter.idData(t.mode,t.target,t.id,t.aux);
  for(const [method,args] of [["increaseAbsoluteCap",[idData,10n*WAD]],["increaseRelativeCap",[idData,WAD]]]){
   await tx("submit native-only "+method,nativeVault.submit(nativeVault.interface.encodeFunctionData(method,args)),scope);
   await tx("execute native-only "+method,nativeVault[method](...args),scope);
  }
 }
 await reject("native-only allocation rejects foreign asset even with valid swap route and caps",()=>nativeVault.allocate.staticCall(na,data(ct),WAD/2n));
 await tx("native-only allocate WETH",nativeVault.allocate(na,data(nt),WAD/2n,{gasLimit:9000000}),scope);
 await tx("native-only deallocate WETH",nativeVault.deallocate(na,data(nt),WAD/10n,{gasLimit:9000000}),scope);
 fail(await nativeAdapter.marketCount()===1n&&await nativeAdapter.realAssets()>0n,"NATIVE_MODE_ALLOCATION_FAILED");
 evidence.nativeOnly={status:"PROVEN_IMMUTABLE_NATIVE_ONLY",vault:nv,adapter:na,registry:await nativeVault.adapterRegistry(),locked:true};
 console.log("NATIVE_ONLY_FORK_PASS",JSON.stringify(evidence.nativeOnly));
 evidence.converter={status:"PROVEN_LOCAL_FORK",vault:va,adapter:ad,factory:await factory.getAddress(),router:routerAddress,routeConfiguredLocally:true,fee,positions:records,realAssets:real,marketCount:await adapter.marketCount(),vaultAssets:await vault.totalAssets(),receipts:evidence.receipts.length};
 save();console.log("CONVERTER_LOCAL_FORK_PASS",JSON.stringify(x(evidence.converter)));
}

async function fraxtalFactoryTrial(){
 const scope="fraxtal-unified-factory";
 const factoryAddress="0x711bce12269a3a496efaabb8b9ad5a4485e08a24",routerAddress="0xb682c1af03d79803eb8f6dd9c88e620bdb2d8a53",underlying="0xfc00000000000000000000000000000000000001";
 for(const addr of [factoryAddress,routerAddress,underlying])fail((await provider.getCode(addr)).length>2,"MISSING_FRAXTAL_CODE "+addr);
 const nativeFactory=new ethers.Contract(factoryAddress,["function createVaultV2(address,address,bytes32) returns(address)","function vaultV2(address,address,bytes32) view returns(address)","function isVaultV2(address) view returns(bool)"],signer);
 const salt="0x435943524f53533101"+ethers.id("omni-adapter-converter-v15-fraxtal").slice(20);
 await tx("create official frxUSD vault",nativeFactory.createVaultV2(owner,underlying,salt,{gasLimit:15000000}),scope);
 const va=await nativeFactory.vaultV2(owner,underlying,salt);
 fail(await nativeFactory.isVaultV2(va),"FRAXTAL_VAULT_REGISTRY");
 const getArtifact=name=>{const j=JSON.parse(readFileSync(".omni-v8-build/out/OmniAdapterConverter.sol/"+name+".json","utf8"));return {abi:j.abi,bytecode:j.bytecode.object};};
 const factory=await deploy("OmniAdapterConverterFactory",getArtifact("OmniAdapterConverterFactory"),[factoryAddress,WAD,routerAddress],scope);
 fail((await factory.vaultFactory()).toLowerCase()===factoryAddress&&(await factory.swapper()).toLowerCase()===routerAddress&&await factory.maximumCreationFee()===WAD&&await factory.creationFee()===0n,"FRAXTAL_FACTORY_CONFIG");
 const reject=async(label,fn)=>{let reverted=false;try{await fn();}catch(e){if(e.code!=="CALL_EXCEPTION")throw e;reverted=true;}fail(reverted,label);};
 await reject("unregistered vault",()=>factory.createAdapter.staticCall(owner,salt));
 await reject("incorrect fee",()=>factory.createAdapter.staticCall(va,salt,{value:1n}));
 await tx("create converter",factory.createAdapter(va,salt,{gasLimit:15000000}),scope);
 const ad=await factory.adapterOf(va),adapter=new ethers.Contract(ad,getArtifact("OmniAdapterConverter").abi,signer);
 fail((await adapter.parentVault()).toLowerCase()===va.toLowerCase()&&(await adapter.asset()).toLowerCase()===underlying&&(await adapter.swapper()).toLowerCase()===routerAddress&&await adapter.realAssets()===0n&&await adapter.marketCount()===0n,"FRAXTAL_ADAPTER_BINDING");
 await reject("duplicate converter",()=>factory.createAdapter.staticCall(va,salt));
 evidence.converter={status:"PROVEN_LOCAL_FRAXTAL_FACTORY",factory:await factory.getAddress(),adapter:ad,vault:va,router:routerAddress,receipts:evidence.receipts.length};
 save();console.log("FRAXTAL_FACTORY_PASS",JSON.stringify(x(evidence.converter)));
}
async function main(){
 console.log("FORK_MAIN_START");
 const info=await bounded(provider.getNetwork(),15000,"getNetwork");fail(info.chainId===BigInt(chainId),"WRONG_NETWORK");
 console.log("FORK_NETWORK_VERIFIED",String(info.chainId));
 const pin=Number(forkBlock);fail(Number.isSafeInteger(pin)&&pin>1,"MISSING_PIN");
 console.log("FORK_PIN_LOOKUP_START",pin);
 const original=await bounded(provider.getBlock(pin),15000,"pinned-getBlock");fail(original&&original.hash.toLowerCase()===forkHash?.toLowerCase(),"FORK_BLOCK_HASH_MISMATCH");
 console.log("FORK_PIN_MATCH",pin,original.hash);
 if(chainId===252){
  evidence.forkVerified=true;evidence.runnerSha=process.env.GITHUB_SHA;
  evidence.contractSourceSha=ethers.sha256(ethers.toUtf8Bytes(readFileSync(".omni-v8-contracts/OmniAdapterConverter.sol","utf8")));
  await fraxtalFactoryTrial();return;
 }
 if(process.env.OMNI_CONVERTER_ONLY==="1"){
  evidence.forkVerified=true;evidence.runnerSha=process.env.GITHUB_SHA;
  evidence.contractSourceSha=ethers.sha256(ethers.toUtf8Bytes(readFileSync(".omni-v8-contracts/OmniAdapterConverter.sol","utf8")));
  await converterTrial();return;
 }
 for(const addr of [USDC,AAVE,SPARK,COMET,FLUID,YEARNV3,YEARNV2,EULER,MORPHOV1,MORPHOBLUE,BEEFY,AAVE4,DOLOMITE_ROUTER,DOLOMITE_MARGIN,...IPOR_ALTERNATIVES]){
  console.log("FORK_CODE_PREFLIGHT_BEGIN",addr);
  const code=await bounded(provider.getCode(addr),15000,"code:"+addr);fail(code.length>2,"MISSING_LIVE_CODE "+addr);
  console.log("FORK_CODE_PREFLIGHT_OK",addr,code.length);
 }
 evidence.forkVerified=true;evidence.runnerSha=process.env.GITHUB_SHA;
 evidence.contractSourceSha=ethers.sha256(ethers.toUtf8Bytes(readFileSync(".omni-v8-contracts/OmniAdapterConverter.sol","utf8")));
 evidence.upstreamMorphoVaultV2Sha="05e440d68b03127b8c62e472f45c3785e5e4d944";
 console.log("FORK_WHALE_IMPERSONATION_START",WHALE);
 await bounded(provider.send("anvil_setBalance",[WHALE,ethers.toBeHex(100n*10n**18n)]),12000,"anvil-setBalance");
 await bounded(provider.send("anvil_impersonateAccount",[WHALE]),12000,"anvil-impersonate");
 const whale=await bounded(provider.getSigner(WHALE),12000,"whale-getSigner");
 console.log("FORK_WHALE_SIGNER_READY",WHALE);
 await tx("fund test operator with REAL USDC from source account",new ethers.Contract(USDC,ERC20,whale).transfer(owner,100000n*U),"fork-fixture");
 await bounded(provider.send("anvil_stopImpersonatingAccount",[WHALE]),12000,"stop-impersonate");
 if(process.env.OMNI_V8_FULL_QUALIFICATION!=="1"){
  console.log("FORK_SMOKE_BEGIN");
  const ctx=await setup("diagnostic-smoke");
  await snapshot("smoke-before-market-deposit",ctx);
  await allocate(ctx,targets[0],100n*U);
  await snapshot("smoke-after-market-deposit",ctx);
  evidence.summary={status:"SMOKE_ONLY_NOT_YIELD_PROVEN",deposits:1,receipts:evidence.receipts.length,snapshots:evidence.snapshots.length};
  save();console.log("FORK_SMOKE_OK",JSON.stringify(x(evidence.summary)));
  return;
 }
 let base=await provider.send("evm_snapshot",[]);
 const passed=[];
 for(const target of targets){
  const alternatives=target.protocol==="IPOR Fusion"
    ? IPOR_ALTERNATIVES.map(address=>({...target,target:address})): [target];
  for(const t of alternatives){
   fail(await provider.send("evm_revert",[base]),"REVERT_BASE_FAILED");
   const fresh=await provider.send("evm_snapshot",[]);
   const tr=await trial(t);
   if(tr.status==="PROVEN_LOCAL_FORK")passed.push(t);
   fail(await provider.send("evm_revert",[fresh]),"REVERT_TRIAL_FAILED");
   base=await provider.send("evm_snapshot",[]);
   if(tr.status==="PROVEN_LOCAL_FORK")break;
   if(target.protocol==="IPOR Fusion")console.log("IPOR_VAULT_NOT_QUALIFIED_TRY_ALTERNATIVE",t.target,tr.error);
  }
 }
 fail(await provider.send("evm_revert",[base]),"PORTFOLIO_RESTORE_FAILED");
 // Dolomite's price oracle intentionally expires before a 30-day artificial
 // jump. The verified 3.36-hour Dolomite trial is retained, while long-horizon
 // portfolio deliberately excludes that one oracle-constrained venue.
 const longHorizonMarkets=passed.filter(t=>t.mode!==7);
 evidence.portfolioLongHorizonExclusions=passed.filter(t=>t.mode===7).map(t=>({name:t.name,
  reason:"live Chainlink oracle cannot be synthetically refreshed for the 30-day fork warp"}));
 await portfolio(longHorizonMarkets);
 // These five were explicitly requested after the already-proven 13 cases.
 // Isolate each target from preceding market/time mutations.
 const baseFive=await provider.send("evm_snapshot",[]);
 let snapFive=baseFive;
 for(const spec of EXTENDED_FIVE){
  fail(await provider.send("evm_revert",[snapFive]),"EXTENDED_FIVE_RESTORE_FAILED");
  snapFive=await provider.send("evm_snapshot",[]);
  await extendedFiveTrial(spec);
 }
 fail(await provider.send("evm_revert",[snapFive]),"LOSS_TRIAL_RESTORE_FAILED");
 await genuineLossTrial();
 evidence.summary={totalProtocolCases:targets.length,iporAlternativesAttempted:evidence.trials.filter(t=>t.protocol==="IPOR Fusion").map(t=>({target:t.target,status:t.status,error:t.error})),passed:passed.length,failed:targets.length-passed.length,
 passedNames:passed.map(t=>t.name),portfolioStatus:evidence.portfolio?.status,
 extendedFive:evidence.extendedFive.map(t=>({name:t.name,status:t.status,error:t.error,readProbes:t.readProbes})),
 lossRegression:{status:evidence.lossTrial?.status,lossAmount:evidence.lossTrial?.lossAmount,error:evidence.lossTrial?.error},
 snapshots:evidence.snapshots.length,minedForkReceipts:evidence.receipts.length};
 save();console.log("FINAL_LOCAL_FORK_VERDICT",JSON.stringify(x(evidence.summary)));
 fail(evidence.summary.failed===0&&evidence.portfolio?.status==="PROVEN_LOCAL_FORK","COMPATIBILITY_INCOMPLETE_EVIDENCE_RETAINED");
 // The preceding 13 remain source-bound and independently qualified; the five
 // requested extension classes must not be reported as qualified on failed proofs.
 fail(evidence.lossTrial?.status==="PROVEN_LOSS_PRICED_REDEMPTION","GENUINE_STRATEGY_LOSS_REDEMPTION_NOT_PROVEN");
 fail(evidence.extendedFive.every(t=>t.status==="PROVEN_LOCAL_FORK"),"EXTENDED_FIVE_NOT_ALL_COMPATIBLE_EVIDENCE_RETAINED");
}
console.log("FORK_NODE_MODULE_READY");
save();
const stageWatchdog=setTimeout(()=>{
  evidence.errors.push("FOUR_MINUTE_DIAGNOSTIC_TIMEOUT");save();
  console.error("LIVE_FORK_DIAGNOSTIC_TIMEOUT");process.exit(124);
},Number(process.env.OMNI_V8_FULL_QUALIFICATION==="1"?1500000:240000));
try { await main(); } catch(e) {
 evidence.errors.push(String(e.stack||e));save();console.error("LIVE_FORK_FATAL",e);
 process.exitCode=1;
} finally { clearTimeout(stageWatchdog);await provider.destroy();await engine.close(); }
