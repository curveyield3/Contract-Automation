// Interactive sdFXN sandbox v1. All mutations are confined to a localhost Anvil fork.
const fs=require('node:fs'), http=require('node:http'), assert=require('node:assert/strict');
const E=require(process.env.ETHERS_PATH), P=new E.JsonRpcProvider('http://127.0.0.1:8545',31337,{staticNetwork:true,cacheTimeout:-1});
const A={locker:'0x75736518075a01034fa72d675d36a47e9b06b2fb',voter:'0x5181291355abe5f3f1812a0aa888a73b9a16c91f',safe:'0xb0552b6860ce5c0202976db056b5e3cc4f9cc765',fxn:'0x365accfca291e7d3914637abf1f7635db165bb09',ve:'0xec6b8a3f3605b083f7044c0f31f2cac0caf1d469',minter:'0xc8b194925d55d5de9555ad1db74c149329f71def',controller:'0xe60eb8098b34ed775ac44b1dde864e098c6d7f37',booster:'0xaffe966b27ba3e4ebb8a0ec124c7b7019cc762f8',registry:'0xdb95d646012bb87ac2e6cd63eab2c42323c1f5af',convexVoter:'0xd11a4ee017ca0beca8fa45ff2abfe9c6267b7881',cvx:'0x4e3fbd56cd56c3e72c1403e103b45db9da5b9d2b',fxusd:'0x085780639cc2cacd35e474e71f4d000e2405d8f6',usdc:'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'};
const USER='0x9f2b20a772246960810045905b7daccf960ee288', Z=E.ZeroAddress, ID=E.id('FXN').slice(0,10);
const pairs={
'fxusd-stability':['0xed92dde3214c24ae04f5f96927e3be8f8dbc3289','0x65c9a641afceb9c0e6034e558a319488fa0fa3be'],
'eth-fxn':['0xa5250c540914e012e22e623275e290c4dc993d11','0xe06a65e09ae18096b99770a809ba175fa05960e2'],
'fxn-cvxfxn':['0xfefafb9446d84a9e58a3a2f2dddd7219e8c94fbb','0x1062fd8ed633c1f080754c19317cb3912810b5e5'],
'fxn-sdfxn':['0x5b1d12365bec01b8b672ee45912d1bbc86305dba','0x28ca243dc0ac075dd012fcf9375c25d18a844d96'],
'gho-fxusd':['0xf0a3eced42dbd8353569639c0eaa833857aa0a75','0x74345504eaea3d9408fc69ae7eb2d14095643c5b'],
'usdc-fxusd':['0xf1e141c804ba39b4a031fdf46e8c08dba7a0df60','0x5018be882dcce5e3f2f3b0913ae2096b9b3fb61f'],
'usdn-fxusd':['0xa295829c082c4d21fe37dbc8c96bfa0ef6dbaa92','0xb6af437ceea0dbea524115efc905f0f44fd1ebaf'],
'reusd-fxusd':['0x8d9186fa822624bad50a5cb2545048cb26b4e65e','0xb0ef04ace97d350e24efa5139d2590d26a61a8dc'],
'fxsave-scrvusd':['0x6fcfe767c479ef1f2d8c7a4b27e2abadd355910f','0xb6e4821c6fcabe32f5f452dfd3ef20ce2a3a48e2'],
'msusd-fxusd':['0x2122a2bee97545595550b85379ac7676fd21a5b4','0x138bb0f3208bd729a561f3786ddb97bbc69e6628'],
'stable-avengers':['0xe534e5e86382d64133ecd6b7f717c69bec8b40ca','0x8b878afe454e31cf0a79c6d7cf2f077dd286c12f'],
'dola-fxsave':['0x7d4674b837429c44914961cb9f21dd6defd0eee0','0x2b854e225d7282854819327d0ca5b8d8aa8caaed'],
'ynrwax-fxusd':['0x0bbfd53ec934e5d4d3d55dd860642add395de979','0xbdf86bd28cb3a8af5d46ccd2f56131be6718b1d8'],
'ynusdx-fxusd':['0xed9ed685f553b0827a58a918e64ec02e6fd55799','0x77145b34807d04fd35d85796cbc81fe65365704a'],
'fxusd-frxusd':['0xa3c0f7360b922136cc8b89063be1e8daf70427bd','0x851907cac684797eee43669798d78004e269cb5e'],
'usdnr-fxusd':['0x695c6f5ed9ceb6709e00c08e1326710f3169b922','0x3204d754a3003cec155e2d8f44b3b48ed60b7cc6'],
'eth-fxusd':['0x288810cdbdfed9ea3be3ca4e421ab795fd0669f3','0xb2ee8f9622c5a480928836c0575df7d150f72d98'],
'ousd-fxusd':['0xcf904d377604bcccb328e51204ca30203f635259','0xe2c27fd0e83da0348d58402dfb9c7d8b3773fd76']};
const json=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?v.toString():v);
const record=(event,data={})=>console.log(json({event,...data}));
const eq=(x,y)=>assert.equal(typeof x==='string'?x.toLowerCase():x,typeof y==='string'?y.toLowerCase():y);
const safeErr=e=>String(e.shortMessage||e.message).slice(0,300);
const rpc=(m,p=[])=>P.send(m,p);
const out=()=>JSON.parse(fs.readFileSync(process.env.BUILD_OUTPUT,'utf8'));
const ERC=['function balanceOf(address) view returns(uint256)','function transfer(address,uint256) returns(bool)','function approve(address,uint256) returns(bool)','function totalSupply() view returns(uint256)','function decimals() view returns(uint8)','function symbol() view returns(string)'];
const GAUGE=['function stakingToken() view returns(address)','function governanceToken() view returns(address)','function controller() view returns(address)','function isActive() view returns(bool)','function balanceOf(address) view returns(uint256)','function totalSupply() view returns(uint256)','function rewardReceiver(address) view returns(address)','function getStakerVoteOwner(address) view returns(address)'];
let build;
function artifact(n){for(const c of Object.values(build.contracts))if(c[n])return c[n];throw Error('Missing artifact '+n)}
function ctr(n,a,s=P){return new E.Contract(a,artifact(n).abi,s)}
async function tx(label,p){const t=await p,r=await t.wait();eq(r.status,1);record(label,{hash:r.hash,block:r.blockNumber});return r}
async function deploy(n,s,args=[]){const a=artifact(n),c=await new E.ContractFactory(a.abi,'0x'+a.evm.bytecode.object,s).deploy(...args);await tx('deploy '+n,Promise.resolve(c.deploymentTransaction()));return c}
async function imp(a){eq(await rpc('eth_chainId'),'0x7a69');await rpc('anvil_impersonateAccount',[a]);await rpc('anvil_setBalance',[a,E.toQuantity(E.parseEther('100'))]);return new E.JsonRpcSigner(P,a)}
async function verifyFork(){eq(await rpc('eth_chainId'),'0x7a69');const n=await rpc('anvil_nodeInfo');assert(n.forkConfig||n.fork_config,'not a fork');return n}
async function setup(funded=false,custody=false){
 await verifyFork();build=out();
 if(funded){
  const block=await P.getBlock(26599198);
  eq(block.hash,process.env.FORK_HASH);
  eq(block.hash,'0x115e0ab0a794b518f815dba91b4a11c82c9bd3408c187cbb8e93900ac6571ba6');
 }
 const owner=await P.getSigner(0),o=await owner.getAddress(), fee=await (await P.getSigner(2)).getAddress();
 const locker=new E.Contract(A.locker,['function governance() view returns(address)'],P),voter=new E.Contract(A.voter,['function governance() view returns(address)'],P);
 eq(await locker.governance(),A.voter);eq(await voter.governance(),A.safe);
 const pc=await deploy('ProtocolController',owner,[o]),pcA=await pc.getAddress();
 const acc=await deploy('Accountant',owner,[o,pcA,A.fxn,ID]),ac=await acc.getAddress();
 const reg=await deploy('Registrar',owner,[pcA]),rv=await deploy('RewardVault',owner,[ID,pcA,ac,0]),rr=await deploy('RewardReceiver',owner);
 const sc=await deploy('FXNConvexSidecar',owner,[ac,pcA,A.cvx,A.booster]);
 const sf=await deploy('FXNConvexSidecarFactory',owner,[await sc.getAddress(),pcA,A.booster,Z]),sfA=await sf.getAddress();
 const st=await deploy('FXNStrategy',owner,[pcA,ac,A.locker,A.safe,A.minter]),stA=await st.getAddress();
 const al=await deploy('OnlyBoostAllocator',owner,[A.locker,A.safe,pcA,sfA,A.ve,A.convexVoter,ID,A.controller]),alA=await al.getAddress();
 const fac=await deploy('FXNFactory',owner,[[A.controller,A.cvx,Z,A.booster,pcA,ac,await rv.getAddress(),await rr.getAddress(),Z,Z,A.locker,A.safe,sfA,await reg.getAddress()]]),fa=await fac.getAddress();
 for(const [m,a] of Object.entries({setStrategy:stA,setAllocator:alA,setAccountant:ac,setFeeReceiver:fee,setFactory:fa,setLocker:A.locker,setGateway:A.safe}))await tx(m,pc[m](ID,a));
 for(const a of [fa,sfA])await tx('registrar '+a,pc.setRegistrar(a,true));
 const safe=new E.Contract(A.safe,['function enableModule(address)','function isModuleEnabled(address) view returns(bool)'],await imp(A.safe));
 try{for(const a of [fa,stA]){await tx('fork Safe enableModule '+a,safe.enableModule(a));assert(await safe.isModuleEnabled(a))}}finally{await rpc('anvil_stopImpersonatingAccount',[A.safe])}
 const registry=new E.Contract(A.registry,['function poolLength() view returns(uint256)','function poolInfo(uint256) view returns(address,address,address,address,uint8)'],P);
 // Exact active pool IDs independently resolved from Convex PoolRegistry; recheck each binding on the fork before creating a sidecar.
 const pids={'fxusd-stability':36,'eth-fxn':6,'fxn-cvxfxn':7,'fxn-sdfxn':8,'gho-fxusd':14,'usdc-fxusd':32,'usdn-fxusd':39,'reusd-fxusd':38,'fxsave-scrvusd':40,'msusd-fxusd':41,'stable-avengers':42,'dola-fxsave':43,'usdnr-fxusd':44,'ousd-fxusd':45};
 const manifest={chainId:31337,controller:pcA,pools:{}},failures=[];
 for(const [id,[g,t]] of Object.entries(pairs)){
  if(funded&&id!=='fxn-sdfxn')continue;
  const snap=await rpc('evm_snapshot');
  try{
   const gauge=new E.Contract(g,GAUGE,P);eq(await gauge.stakingToken(),t);eq(await gauge.governanceToken(),A.fxn);eq(await gauge.controller(),A.controller);assert(await gauge.isActive());
   eq(await gauge.balanceOf(A.locker),0n); // Do not adopt pre-existing locker principal.
   const pid=pids[id],match=pid===undefined?null:{pid};
   if(match){const bound=await registry.poolInfo(pid);eq(bound[1],g);eq(bound[2],t);assert(bound[4]>0n);await tx('create '+id+' Convex PID '+pid,fac.create(pid))}else await tx('create '+id+' locker-only',fac.createVault(g));
   const v=await pc.vault(g),r=await pc.rewardReceiver(g),side=await sf.getSidecar(g);assert(v!==Z&&r!==Z);
   const vault=ctr('RewardVault',v);eq(await vault.asset(),t);eq(await vault.gauge(),g);assert(await pc.isValidAllocationTarget(g,A.locker));
   // Factory performs allowance and reward receiver setup through real locker execution.
   const token=new E.Contract(t,[...ERC,'function allowance(address,address) view returns(uint256)'],P);
   assert(await token.allowance(A.locker,g)>0n);
   try{eq(await gauge.rewardReceiver(A.locker),r)}catch(e){if(e.code!=='CALL_EXCEPTION')throw e}
   if(match){assert(side!==Z&&await pc.isValidAllocationTarget(g,side));const s=ctr('FXNConvexSidecar',side);eq(await gauge.getStakerVoteOwner(await s.stakingProxy()),A.convexVoter)}
   await tx('sync '+id,fac.syncRewardTokens(g));
   manifest.pools[id]={gauge:g,asset:t,vault:v,sidecar:side,rewardReceiver:r,pid:match?.pid??null};record('registered',{id,...manifest.pools[id]});
  }catch(e){assert(await rpc('evm_revert',[snap]));failures.push({id,error:safeErr(e)});record('unavailable',{id,error:safeErr(e)})}
 }
 if(funded)return fundedVaultCycle({...manifest.pools['fxn-sdfxn'],controller:pcA,sidecarFactory:sfA},failures,custody);
 // Synthetic balances only on this fork. Discover the precise balance storage key,
 // prove it changes only the requested balance, and restore unsuccessful probes.
 async function fund(token,amount){
  await verifyFork();const c=new E.Contract(token,ERC,P),d=Number(await c.decimals());assert(d>=0&&d<=36);
  const target=E.parseUnits(amount,d),old=await c.balanceOf(USER),supply=await c.totalSupply();
  if(old>=target)return {token,amount:old.toString(),decimals:d,mode:'already funded'};
  const input=c.interface.encodeFunctionData('balanceOf',[USER]),keys=new Set();
  try{const x=await rpc('eth_createAccessList',[{to:token,data:input},'latest']);for(const item of x.accessList||[])if(item.address.toLowerCase()===token.toLowerCase())for(const k of item.storageKeys)keys.add(k)}catch{}
  const abi=E.AbiCoder.defaultAbiCoder();
  for(let i=0;i<128;i++){keys.add(E.keccak256(abi.encode(['address','uint256'],[USER,i])));keys.add(E.keccak256(abi.encode(['uint256','address'],[i,USER])))}
  for(const k of keys){
   const saved=await rpc('eth_getStorageAt',[token,k,'latest']);
   // Most ERC20 balance mappings store the full uint256 in one word.
   if(BigInt(saved)!==old)continue;
   let ok=false;
   try{await rpc('anvil_setStorageAt',[token,k,E.toBeHex(target,32)]);ok=(await c.balanceOf(USER))===target&&(await c.totalSupply())===supply}catch{}
   if(ok){record('fork balance',{token,amount:target,decimals:d,synthetic:true});return {token,amount:target.toString(),decimals:d,mode:'synthetic fork balance'};}
   await rpc('anvil_setStorageAt',[token,k,saved]);
   eq(await c.balanceOf(USER),old);
  }
  throw Error('No verified balance slot');
 }
 await rpc('anvil_setBalance',[USER,E.toQuantity(E.parseEther('1000'))]);eq(await P.getBalance(USER),E.parseEther('1000'));
 const funding=[],fundFailures=[];
 for(const [t,amount] of new Map([...Object.values(pairs).map(x=>[x[1],'1000']),[A.fxusd,'100000'],[A.usdc,'100000'],[A.fxn,'1000']])){
  try{funding.push(await fund(t,amount))}catch(e){fundFailures.push({token:t,error:safeErr(e)});record('funding unavailable',{token:t,error:safeErr(e)})}
 }
 const report={version:'v1',chainId:31337,sourceChainId:1,account:USER,manifest,failures,funding,fundFailures,ethWei:(await P.getBalance(USER)).toString(),forkBlock:process.env.FORK_BLOCK,syntheticFunding:true};
 fs.writeFileSync(process.env.SESSION_FILE,json(report));record('setup complete',{vaults:Object.keys(manifest.pools).length,funded:funding.length,failures,fundFailures});
 assert(Object.keys(manifest.pools).length>0,'No vault deployed');
}

async function fundedVaultCycle(m,failures,custody=false){
 const report={scope:custody?'Pinned Ethereum funded Merchant/Accountant/Escrow/Holder custody increment; rate and fee-recipient fixtures are explicit, no production claims.':'Pinned Ethereum fork: actual FXN transfer, native sdFXN mint, Curve LP, registered RewardVault deposit and complete user exit. No synthetic token balances or live writes. Merchant lease not covered.',pin:Number(process.env.FORK_BLOCK),hash:process.env.FORK_HASH,pool:m||null,registrationFailures:failures,actions:[]};
 const dst=process.env.RUNNER_TEMP+'/sdfxn-funded-component.json';
 const save=()=>fs.writeFileSync(dst,json(report));
 save();
 try{
  assert(m,'FXN/sdFXN vault registration failed');
  const user=await P.getSigner(1),who=await user.getAddress();
  const donor='0xabc6a4e345801cb5f57629e79cd5eb2e9e514e98';
  const pair=new E.Contract(m.asset,[...ERC,'function coins(uint256) view returns(address)','function calc_token_amount(uint256[2],bool) view returns(uint256)','function add_liquidity(uint256[2],uint256,address) returns(uint256)','function allowance(address,address) view returns(uint256)','function get_dy(int128,int128,uint256) view returns(uint256)','function exchange(int128,int128,uint256,uint256,address) returns(uint256)','function fee() view returns(uint256)','event AddLiquidity(address indexed provider,uint256[2] token_amounts,uint256[2] fees,uint256 invariant,uint256 token_supply)','event TokenExchange(address indexed buyer,int128 sold_id,uint256 tokens_sold,int128 bought_id,uint256 tokens_bought)'],user);
  const coins=[await pair.coins(0),await pair.coins(1)];
  const fxnIndex=coins.findIndex(x=>x.toLowerCase()===A.fxn);
  assert(fxnIndex>=0);
  const sdIndex=1-fxnIndex;
  const abi=[...ERC,'function allowance(address,address) view returns(uint256)'];
  const fxn=new E.Contract(A.fxn,abi,user),sd=new E.Contract(coins[sdIndex],abi,user);
  const deps='0x7995192bE61EA0B28ce14183DDA51eDF78F1c7AB';
  const depositor=new E.Contract(deps,['function deposit(uint256,bool,bool,address)'],user);
  const vault=ctr('RewardVault',m.vault,user);
  eq(await vault.asset(),m.asset);
  const g=new E.Contract(m.gauge,GAUGE,user);
  const side=m.sidecar&&m.sidecar!==Z?ctr('FXNConvexSidecar',m.sidecar):null;
  const proxy=side?await side.stakingProxy():Z;
  const state=async()=>({userFxn:await fxn.balanceOf(who),donorFxn:await fxn.balanceOf(donor),userSdFxn:await sd.balanceOf(who),
   userLP:await pair.balanceOf(who),lpSupply:await pair.totalSupply(),userShares:await vault.balanceOf(who),shareSupply:await vault.totalSupply(),
   totalAssets:await vault.totalAssets(),vaultLP:await pair.balanceOf(m.vault),holderGauge:await g.balanceOf(A.locker),
   sidecarGauge:proxy===Z?0n:await g.balanceOf(proxy),sidecarLP:m.sidecar===Z?0n:await pair.balanceOf(m.sidecar),
   depositorAllowance:await fxn.allowance(who,deps),pairFxnAllowance:await fxn.allowance(who,m.asset),
   pairSdFxnAllowance:await sd.allowance(who,m.asset),vaultAllowance:await pair.allowance(who,m.vault)});
  const step=async(label,submit,check)=>{
    const before=await state(),receipt=await tx(label,submit()),after=await state();
    report.actions.push({label,before,after,hash:receipt.hash,block:receipt.blockNumber,gas:receipt.gasUsed,logs:receipt.logs.map(x=>({address:x.address,data:x.data,topics:x.topics}))});
    save();check?.(before,after,receipt);
    return after;
  };
  const qty=E.parseEther(custody?'40':'20'),half=E.parseEther('10');
  const donorSigner=await imp(donor);
  try{await step('Transfer existing FXN to fixture user',()=>fxn.connect(donorSigner).transfer(who,qty),(a,b)=>{
    eq(b.userFxn-a.userFxn,qty);eq(a.donorFxn-b.donorFxn,qty);
  });}finally{await rpc('anvil_stopImpersonatingAccount',[donor]);}
  await step('Approve actual Stake DAO depositor',()=>fxn.approve(deps,half),(a,b)=>eq(b.depositorAllowance,half));
  const beforeMint=await sd.balanceOf(who);
  const minted=await step('Mint liquid sdFXN in Stake DAO depositor',()=>depositor.deposit(half,false,false,who),(a,b)=>{
    eq(a.userFxn-b.userFxn,half);assert(b.userSdFxn>a.userSdFxn);
  });
  const sdUse=minted.userSdFxn-beforeMint,amounts=[];
  amounts[fxnIndex]=half;amounts[sdIndex]=sdUse;
  await step('Approve FXN to Curve pool',()=>fxn.approve(m.asset,half),(a,b)=>eq(b.pairFxnAllowance,half));
  await step('Approve sdFXN to Curve pool',()=>sd.approve(m.asset,sdUse),(a,b)=>eq(b.pairSdFxnAllowance,sdUse));
  const poolEvent=(receipt,name)=>{
    const event=receipt.logs.filter(log=>log.address.toLowerCase()===m.asset.toLowerCase()).map(log=>pair.interface.parseLog(log)).find(e=>e?.name===name);
    assert(event,'Missing Curve pool event '+name);return event.args;
  };
  const unchanged=async(label,call)=>{
    const before=await state();
    await assert.rejects(call,e=>e.code==='CALL_EXCEPTION');
    const after=await state();eq(json(before),json(after));
    return {label,before,after};
  };
  const swapInput=E.parseEther('1');
  const forkBranch=await rpc('evm_snapshot');
  const swapQuoted=await pair.get_dy(fxnIndex,sdIndex,swapInput);
  assert(swapQuoted>0n);
  const swapMin=swapQuoted*99n/100n;
  const rejectedSwap=await unchanged('swap rejects a net-output floor above its quote',
    ()=>pair.exchange.staticCall(fxnIndex,sdIndex,swapInput,swapQuoted+1n,who));
  report.conversion={pool:m.asset,implementation:'0xc629a01ec23ab04e1050500a3717a2a5c0701497',feeScale:10n**10n,poolFee:await pair.fee(),
    configuredToleranceBps:100,swap:{snapshot:forkBranch,input:swapInput,quotedNetOutput:swapQuoted,minOut:swapMin,rejectedSwap}};
  await step('swap FXN to sdFXN at fee-inclusive minimum on isolated branch',()=>pair.exchange(fxnIndex,sdIndex,swapInput,swapMin,who),(a,b,r)=>{
    const event=poolEvent(r,'TokenExchange');
    eq(event.sold_id,BigInt(fxnIndex));eq(event.bought_id,BigInt(sdIndex));eq(event.tokens_sold,swapInput);
    eq(a.userFxn-b.userFxn,swapInput);eq(b.userSdFxn-a.userSdFxn,event.tokens_bought);
    assert(event.tokens_bought>=swapMin);
    report.conversion.swap.actualOut=event.tokens_bought;save();
  });
  assert(await rpc('evm_revert',[forkBranch]));
  eq(json(await state()),json(rejectedSwap.before));
  report.conversion.swap.branchRestored=true;

  // This exact pool's calc_token_amount excludes liquidity fees, unlike some newer Curve implementations.
  const gross=await pair.calc_token_amount(amounts,true);
  const net=await pair.add_liquidity.staticCall(amounts,0n,who);
  assert(gross>=net&&net>0n);
  const minimum=net*99n/100n;assert(minimum>0n);
  const rejectedMint=await unchanged('mint rejects a floor above fee-inclusive executable output',
    ()=>pair.add_liquidity.staticCall(amounts,net+1n,who));
  report.conversion.deposit={grossQuote: gross, netSimulation:net,minOut:minimum,
    feeExcludedFromQuote:gross-net,rejectedMint};
  if(gross>net)report.conversion.deposit.rejectedGross=await unchanged('fee-free LP quote is too high as a minimum',
    ()=>pair.add_liquidity.staticCall(amounts,gross,who));
  let lp;
  await step('Mint real Curve LP with fee-inclusive slippage minimum',()=>pair.add_liquidity(amounts,minimum,who),(a,b,r)=>{
    const observed=poolEvent(r,'AddLiquidity');
    lp=b.userLP-a.userLP;assert(lp>=minimum);eq(a.userFxn-b.userFxn,half);eq(a.userSdFxn-b.userSdFxn,sdUse);
    eq(BigInt(observed.token_amounts[fxnIndex]),half);eq(BigInt(observed.token_amounts[sdIndex]),sdUse);
    report.conversion.deposit.actualLP=lp;
    report.conversion.deposit.coinFees=observed.fees.toArray();save();
  });
  await step('Approve LP to registered RewardVault',()=>pair.approve(m.vault,lp),(a,b)=>eq(b.vaultAllowance,lp));
  if(custody)await fundedLeaseCustody(m,user,pair,fxn,vault,lp,report,save);
 const beforeDeposit=await state();
 const depositAmount=custody ? lp-E.parseEther('1') : lp;assert(depositAmount>0n&&beforeDeposit.userLP>=depositAmount);
  let shares;
  await step('Deposit LP into registered RewardVault',()=>vault.deposit(depositAmount,who),(a,b)=>{
    shares=b.userShares-a.userShares;assert(shares>0n);eq(a.userLP-b.userLP,depositAmount);eq(b.totalAssets-a.totalAssets,depositAmount);
    eq(b.holderGauge+b.sidecarGauge+b.sidecarLP+b.vaultLP-a.holderGauge-a.sidecarGauge-a.sidecarLP-a.vaultLP,depositAmount);
  });
  const redeemPreview=await vault.redeem.staticCall(shares,who,who);
  eq(redeemPreview,depositAmount);
  const redeemEstimate=await vault.redeem.estimateGas(shares,who,who);
  if(custody) await estimateProbe('RewardVault.redeem',state,(gasLimit)=>vault.redeem(shares,who,who,{gasLimit}),
    redeemEstimate,report,save);
  try {
  await step('Redeem all newly minted RewardVault shares',()=>vault.redeem(shares,who,who,{gasLimit:redeemEstimate*2n}),(a,b)=>{
    eq(b.userShares,beforeDeposit.userShares);eq(b.userLP,beforeDeposit.userLP);eq(b.totalAssets,beforeDeposit.totalAssets);
    eq(b.holderGauge,beforeDeposit.holderGauge);eq(b.sidecarGauge,beforeDeposit.sidecarGauge);
    eq(b.sidecarLP,beforeDeposit.sidecarLP);eq(b.vaultLP,beforeDeposit.vaultLP);
  });
  } catch(error) {
    let diagnostic=null;
    try{ await vault.redeem.staticCall(shares,who,who); }
    catch(cause){diagnostic={code:cause.code,reason:cause.reason,data:cause.data,message:safeErr(cause)};}
    report.redeemFailure={gasEstimate:redeemEstimate,gasUsed:error.receipt?.gasUsed??null,hash:error.receipt?.hash??null,diagnostic,state:await state()};
    record('REDEEM_FAILED',report.redeemFailure);save();throw error;
  }
  if(custody)await nonPeggedPriceProbe(user,report,save);
  if(custody)await captureNativeEpochInputs(report,save);
  report.passed=true;save();record('FUNDED_VAULT_RESULT',{actions:report.actions.length,pin:report.pin,lp:depositAmount,shares});
 }catch(e){report.error=safeErr(e);save();throw e;}
}


// Compare estimated versus mined execution on a disposable fork branch without changing vault source or pricing.
async function estimateProbe(label, state, send, gas, report, save){
  const snapshot=await rpc('evm_snapshot'), before=await state();
  const c={label,snapshot,estimate:gas,preState:before};
  report.gasEstimationProbes??=[];report.gasEstimationProbes.push(c);save();
  let sent;
  try{
    sent=await send(gas);
    const receipt=await sent.wait();
    c.tx=receipt.hash;c.gasUsed=receipt.gasUsed;c.status=receipt.status;
    c.postState=await state();
  }catch(error){
    const receipt=error.receipt;
    c.tx=receipt?.hash??sent?.hash??null;c.gasUsed=receipt?.gasUsed??null;c.status=receipt?.status??null;
    c.failed=safeErr(error);c.postState=await state();eq(json(c.preState),json(c.postState));
    if(c.tx){
      try{
        const trace=await rpc('debug_traceTransaction',[c.tx,{tracer:'callTracer'}]);
        const compact=(node)=>({to:node.to,gas:node.gas,gasUsed:node.gasUsed,error:node.error,
          reason:node.revertReason,calls:(node.calls??[]).map(compact)});
        c.trace=compact(trace);
      }catch(traceError){c.traceUnavailable=safeErr(traceError);}
    }
  }finally{
    assert(await rpc('evm_revert',[snapshot]));
    eq(json(await state()),json(before));
    c.snapshotRestored=true;save();
    record('ESTIMATE_PROBE',{label,estimate:c.estimate,gasUsed:c.gasUsed,status:c.status,failed:c.failed,trace:c.trace,traceUnavailable:c.traceUnavailable});
  }
}



async function captureNativeEpochInputs(report,save) {
  await verifyFork();
  const W=604800, pin=Number(process.env.FORK_BLOCK);
  const canonical=await P.getBlock(pin);
  eq(canonical.hash,process.env.FORK_HASH);
  const epoch=Math.floor(canonical.timestamp/W),time=epoch*W;
  // Lower-bound search over real canonical headers. Use a finite prior-block envelope and assert it brackets the cutoff.
  let lo=Math.max(1,pin-150000),hi=pin;
  const earlier=await P.getBlock(lo);
  assert(earlier&&earlier.timestamp<time&&canonical.timestamp>=time,'epoch opening is not bracketed by archive headers');
  while(hi-lo>1) {
    const mid=Math.floor((hi+lo)/2),b=await P.getBlock(mid);
    assert(b&&b.number===mid,'missing archive header during epoch search');
    if(b.timestamp<time)lo=mid;else hi=mid;
  }
  const before=await P.getBlock(lo),block=await P.getBlock(hi);
  eq(block.parentHash,before.hash);assert(before.timestamp<time&&block.timestamp>=time);
  const historical=E.toQuantity(hi), pinHeader=await rpc('eth_getBlockByNumber',[historical,false]);
  eq(pinHeader.hash,block.hash);eq(pinHeader.parentHash,before.hash);
  const evidence={scope:'Canonical archive inputs for FXN rate-program design only. No authenticated state proof or production rate write.',
    epoch,epochStart:time,opening:{number:hi,hash:block.hash,timestamp:block.timestamp,stateRoot:pinHeader.stateRoot},
    previous:{number:lo,hash:before.hash,timestamp:before.timestamp},anchor:{number:pin,hash:canonical.hash},gauges:[]};
  report.nativeEpoch=evidence;save();
  const token=new E.Contract(A.fxn,['function rate() view returns(uint256)','function start_epoch_time() view returns(uint256)'],P);
  const controller=new E.Contract(A.controller,['function gauge_relative_weight(address,uint256) view returns(uint256)',
    'function time_weight(address) view returns(uint256)'],P);
  const overrides={blockTag:hi}, rawRate=await token.rate(overrides), tokenStart=await token.start_epoch_time(overrides);
  evidence.inflation={address:A.fxn,rawRate,tokenStart};
  for(const name of ['fxn-sdfxn','eth-fxn']){
    const address=pairs[name][0];
    const gauge=new E.Contract(address,[...GAUGE,'function workingSupply() view returns(uint256)',
       'function inflationParams() view returns(uint192 rate,uint64 futureEpochTime)'],P);
    eq(await gauge.governanceToken(overrides),A.fxn);
    eq(await gauge.controller(overrides),A.controller);
    const weight=await controller.gauge_relative_weight(address,time,overrides);
    const workingSupply=await gauge.workingSupply(overrides), totalSupply=await gauge.totalSupply(overrides);
    const cached=await gauge.inflationParams(overrides);
    const timeWeight=await controller.time_weight(address,overrides);
    assert(weight<=10n**18n);assert(workingSupply<=totalSupply);
    const preliminary=workingSupply>0n ? rawRate*weight/workingSupply : null;
    if(preliminary!==null) assert(preliminary<2n**96n);
    const row={name,address,weight,workingSupply,totalSupply,cachedRate:cached.rate,
      cachedFutureEpochTime:cached.futureEpochTime,timeWeight,rawRate,preliminary,
      sourceNeedsReconciliation:cached.rate!==rawRate||cached.futureEpochTime<=BigInt(block.timestamp)||timeWeight<BigInt(time)};
    evidence.gauges.push(row);save();
    record('NATIVE_EPOCH_INPUTS',{name,epoch,openingBlock:hi,weight,workingSupply,preliminary,
      cachedRateMatches:cached.rate===rawRate,reviewRequired:row.sourceNeedsReconciliation});
  }
  eq(await P.getBlock(hi).then(x=>x.hash),block.hash);
  evidence.observed=true;save();
}

async function nonPeggedPriceProbe(user,report,save) {
  // Independent preparatory quote path, not a swap inside Merchant or RewardVault.
  await verifyFork();
  const snapshot=await rpc('evm_snapshot');
  const provider=await P.getSigner(5), u=await user.getAddress(), v=await provider.getAddress();
  const cp='0xc15f285679a1ef2d25f53d4cbd0265e1d02f2a92', wethAddress='0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const expectedLP='0xe06a65e09ae18096b99770a809ba175fa05960e2';
  const curve=new E.Contract(cp,[
    'function coins(uint256) view returns(address)','function token() view returns(address)',
    'function balances(uint256) view returns(uint256)','function get_dy(uint256,uint256,uint256) view returns(uint256)',
    'function calc_token_amount(uint256[2]) view returns(uint256)','function fee() view returns(uint256)',
    'function price_scale() view returns(uint256)','function price_oracle() view returns(uint256)',
    'function exchange(uint256,uint256,uint256,uint256,bool,address) returns(uint256)',
    'function add_liquidity(uint256[2],uint256,bool,address) returns(uint256)',
    'event TokenExchange(address indexed buyer,uint256 sold_id,uint256 tokens_sold,uint256 bought_id,uint256 tokens_bought)',
    'event AddLiquidity(address indexed provider,uint256[2] token_amounts,uint256 fee,uint256 token_supply)'
  ],user);
  const weth=new E.Contract(wethAddress,[...ERC,'function deposit() payable','function allowance(address,address) view returns(uint256)'],user);
  const fxn=new E.Contract(A.fxn,[...ERC,'function allowance(address,address) view returns(uint256)'],user);
  const lp=new E.Contract(expectedLP,ERC,user);
  const coin0=await curve.coins(0);eq(await curve.token(),expectedLP);
  const wi=coin0.toLowerCase()===wethAddress?0:1,fi=1-wi;
  eq(await curve.coins(wi),wethAddress);eq(await curve.coins(fi),A.fxn);
  const state=async()=>({
    userWeth:await weth.balanceOf(u),traderWeth:await weth.balanceOf(v),
    userFxn:await fxn.balanceOf(u),traderFxn:await fxn.balanceOf(v),userLP:await lp.balanceOf(u),traderLP:await lp.balanceOf(v),
    userETH:await P.getBalance(u),traderETH:await P.getBalance(v),
    userWethAllowance:await weth.allowance(u,cp),userFxnAllowance:await fxn.allowance(u,cp),
    traderWethAllowance:await weth.allowance(v,cp),lpSupply:await lp.totalSupply(),
    poolWeth:await curve.balances(wi),poolFxn:await curve.balances(fi),
    fee:await curve.fee(),priceScale:await curve.price_scale(),priceOracle:await curve.price_oracle()
  });
  const start=await state();
  const evidence={pool:cp,lp:expectedLP,snapshot,user:u,otherTrader:v,actions:[],start};
  report.nonPegged=evidence;save();
  const action=async(label,send,check)=>{
    const before=await state(),receipt=await tx(label,send()),after=await state();
    const item={label,before,after,hash:receipt.hash,block:receipt.blockNumber,gas:receipt.gasUsed,status:'RECORDED',
      logs:receipt.logs.map(x=>({address:x.address,data:x.data,topics:x.topics}))};
    evidence.actions.push(item);save();
    try{item.expected=check(before,after,receipt);item.status='PASS';save();}
    catch(e){item.error=safeErr(e);item.status='FAIL';save();throw e;}
  };
  const emitLog=(receipt,name)=>{
    const a=receipt.logs.filter(x=>x.address.toLowerCase()===cp).map(x=>curve.interface.parseLog(x)).find(x=>x?.name===name);
    assert(a,'missing Curve '+name);return a.args;
  };
  const trial=E.parseEther('1'), shifted=E.parseEther('20');
  try{
    await action('wrap actual ETH for FXN/WETH quote protection',()=>weth.deposit({value:trial*2n}),(a,b)=>{
      eq(b.userWeth-a.userWeth,trial*2n);return {wrapped:trial*2n};
    });
    await action('fund other isolated trader with actual WETH',()=>weth.connect(provider).deposit({value:shifted}),(a,b)=>{
      eq(b.traderWeth-a.traderWeth,shifted);return {wrapped:shifted};
    });
    await action('approve user WETH once for the swap and liquidity mint',()=>weth.approve(cp,trial*2n),(a,b)=>{
      eq(b.userWethAllowance,trial*2n);return {allowance:trial*2n};
    });
    await action('approve other trader WETH for independent pool price change',()=>weth.connect(provider).approve(cp,shifted),(a,b)=>{
      eq(b.traderWethAllowance,shifted);return {allowance:shifted};
    });
    const old=await curve.get_dy(wi,fi,trial);
    const otherNet=await curve.get_dy(wi,fi,shifted);
    const otherMin=otherNet*99n/100n;
    assert(old>0n&&otherMin>0n);
    await action('independent fork trade changes the non-pegged price',()=>curve.connect(provider).exchange(wi,fi,shifted,otherMin,false,v),(a,b,r)=>{
      const e=emitLog(r,'TokenExchange');
      eq(a.traderWeth-b.traderWeth,shifted);eq(e.tokens_sold,shifted);
      eq(b.traderFxn-a.traderFxn,e.tokens_bought);assert(e.tokens_bought>=otherMin);
      return {minOut:otherMin,netQuote:otherNet,actual:e.tokens_bought};
    });
    const fresh=await curve.get_dy(wi,fi,trial), pre=await state();
    assert(fresh<old,'ordinary trade did not produce an adverse output change at this pin');
    await assert.rejects(()=>curve.exchange.staticCall(wi,fi,trial,old,false,u),e=>e.code==='CALL_EXCEPTION');
    const after=await state();eq(json(pre),json(after));
    evidence.stale={oldQuote:old,newQuote:fresh,before:pre,after,expected:'stale minimum rejects without balance changes',status:'PASS'};
    const min=fresh*99n/100n;let received;
    await action('execute FXN/WETH swap with a fresh fee-inclusive minimum',()=>curve.exchange(wi,fi,trial,min,false,u),(a,b,r)=>{
      const e=emitLog(r,'TokenExchange');received=b.userFxn-a.userFxn;
      eq(a.userWeth-b.userWeth,trial);eq(received,e.tokens_bought);assert(received>=min);
      return {minOut:min,netQuote:fresh,actual:received};
    });
    await action('approve only actual FXN output for LP mint',()=>fxn.approve(cp,received),(a,b)=>{
      eq(b.userFxnAllowance,received);return {allowance:received};
    });
    const amounts=[];amounts[wi]=trial;amounts[fi]=received;
    const calc=await curve.calc_token_amount(amounts),net=await curve.add_liquidity.staticCall(amounts,0n,false,u);
    const minLP=net*99n/100n;assert(minLP>0n);
    await action('mint FXN/WETH LP from actual output with a fee-aware guard',()=>curve.add_liquidity(amounts,minLP,false,u),(a,b,r)=>{
      const e=emitLog(r,'AddLiquidity');
      eq(a.userWeth-b.userWeth,trial);eq(a.userFxn-b.userFxn,received);
      assert(b.userLP-a.userLP>=minLP);
      return {curveViewQuote:calc,executableQuote:net,minLP,lpMinted:b.userLP-a.userLP,eventFee:e.fee};
    });
    evidence.passed=true;save();
  }catch(e){evidence.error=safeErr(e);save();throw e;}
  finally{assert(await rpc('evm_revert',[snapshot]));eq(json(await state()),json(start));evidence.restored=true;save();}
}

async function fundedLeaseCustody(m, user, pair, fxn, vault, lp, report, save) {
  // Narrow integration increment: on-fork test signer supplies an explicit numeric rate.
  // No proof-verifier or production splitter qualification is inferred.
  const owner=await P.getSigner(0), ownerAddress=await owner.getAddress();
  const who=await user.getAddress(), rateSigner=await P.getSigner(7);
  const cySafe='0x47623C62f281807D615eeb4A2CEee9d97F9D3C49';
  const safeView=['function getOwners() view returns(address[])'];
  for(const at of [A.safe,cySafe]){
    assert((await P.getCode(at)).length>2);
    assert((await new E.Contract(at,safeView,P).getOwners()).length>0);
  }
  const splitter=await deploy('FXNBoostFeeSplitter',owner,[cySafe,A.safe,cySafe]);
  const feeReceiver=await splitter.getAddress();
  eq(await splitter.owner(),cySafe);eq(await splitter.stakeDaoSafe(),A.safe);
  eq(await splitter.curveYieldSafe(),cySafe);eq(await splitter.stakeDaoBps(),8000n);
  const controller=ctr('ProtocolController',m.controller,owner), W=604800n, UNIT=10n**18n, rate=10n**11n;
  const nonce=await P.getTransactionCount(ownerAddress,'pending');
  const [escrowAddress,accountantAddress,holderAddress,merchantAddress]=[0,1,2,3].map(n=>E.getCreateAddress({from:ownerAddress,nonce:nonce+n}));
  const addr=await rateSigner.getAddress();
  const created=[escrowAddress,accountantAddress,holderAddress,merchantAddress];
  for(const at of created)eq(await P.getCode(at),'0x');
  const escrow=await deploy('FXNBoostEscrow',owner,[merchantAddress,A.safe,feeReceiver,A.fxn,m.controller,accountantAddress]);
  const acct=await deploy('FXNBoostAccountant',owner,[merchantAddress,addr,A.locker,escrowAddress]);
  const holder=await deploy('FXNBoostHolderAdapter',owner,[merchantAddress,A.safe,A.voter,A.locker,A.fxn,m.controller]);
  const merchant=await deploy('FXNBoostShareMerchant',owner,[m.controller,A.ve,A.locker,holderAddress,escrowAddress,accountantAddress,A.fxn,10000]);
  for(const [i,c] of [escrow,acct,holder,merchant].entries()){
    eq(await c.getAddress(),created[i]);
    assert((await P.getCode(created[i])).length>2);
  }
  eq(await escrow.MERCHANT(),merchantAddress);eq(await escrow.ACCOUNTANT(),accountantAddress);
  eq(await escrow.FEE_SPLITTER(),feeReceiver);eq(await acct.MERCHANT(),merchantAddress);
  eq(await acct.VERIFIER(),addr);eq(await holder.MERCHANT(),merchantAddress);
  eq(await merchant.HOLDER(),holderAddress);eq(await merchant.ESCROW(),escrowAddress);
  eq(await merchant.ACCOUNTANT(),accountantAddress);
  const gauge=new E.Contract(m.gauge,[...GAUGE,'function workingBalanceOf(address) view returns(uint256)',
    'function sharedBalanceOf(address) view returns(uint256)','function isStakerAllowed(address,address) view returns(bool)',
    'function acceptSharedVote(address)'],user);
  const safe=new E.Contract(A.safe,['function enableModule(address)','function disableModule(address,address)',
    'function isModuleEnabled(address) view returns(bool)'],await imp(A.safe));
  const id=1n, lpAllocation=UNIT, topUp=UNIT/100n;
  report.custody={source:MERCHANT_COMPILE_REF,feeReceiver,rateSigner:addr,addresses:{merchantAddress,escrowAddress,accountantAddress,holderAddress},actions:[]};
  const balances=async()=>({
    userLP:await pair.balanceOf(who),userFXN:await fxn.balanceOf(who),
    merchantLP:await pair.balanceOf(merchantAddress),merchantFXN:await fxn.balanceOf(merchantAddress),
    escrowLP:await pair.balanceOf(escrowAddress),escrowShares:await vault.balanceOf(escrowAddress),
    escrowFXN:await fxn.balanceOf(escrowAddress),heldFXN:await escrow.heldFXN(),
    receiverFXN:await fxn.balanceOf(feeReceiver),receiverShares:await vault.balanceOf(feeReceiver),
    stakeDaoFXN:await fxn.balanceOf(A.safe),curveYieldFXN:await fxn.balanceOf(cySafe),
    stakeDaoShares:await vault.balanceOf(A.safe),curveYieldShares:await vault.balanceOf(cySafe),
    stakeDaoBps:await splitter.stakeDaoBps(),
    vaultSupply:await vault.totalSupply(),vaultAssets:await vault.totalAssets(),holderLP:await gauge.balanceOf(A.locker),
    currentShared:await gauge.sharedBalanceOf(A.locker),userWorking:await gauge.workingBalanceOf(who),
    nativeAllowed:await gauge.isStakerAllowed(A.locker,who),nativeOwner:await gauge.getStakerVoteOwner(who),
    reserved:await acct.reserved(m.gauge),active:await acct.leaseOf(m.gauge,who),
    receipt:(await escrow.bookkeeping(id)).toArray(),receipt2:(await escrow.bookkeeping(2n)).toArray(),receipt3:(await escrow.bookkeeping(3n)).toArray(),module:await safe.isModuleEnabled(holderAddress),
    userLPAllowance:await pair.allowance(who,merchantAddress),userFXNAllowance:await fxn.allowance(who,merchantAddress)
  });
  const step=async(label,submit,check)=>{
    const pre=await balances(), receipt=await tx(label,submit()),post=await balances();
    const entry={label,pre,post,hash:receipt.hash,block:receipt.blockNumber,gas:receipt.gasUsed,status:'RECORDED',
      logs:receipt.logs.map(x=>({address:x.address,data:x.data,topics:x.topics}))};
    report.custody.actions.push(entry);save();
    try{entry.expected=check?.(pre,post,receipt)??null;entry.status='PASS';save();}
    catch(e){entry.status='FAIL';entry.error=safeErr(e);save();throw e;}
    return receipt;
  };
  const reject=async(label,call)=>{
    const pre=await balances();
    await assert.rejects(call,e=>e.code==='CALL_EXCEPTION');
    const post=await balances();eq(json(pre),json(post));
    report.custody.actions.push({label,pre,post,expected:'CALL_EXCEPTION; all captured state unchanged',status:'PASS'});
    save();
  };
  try{
    assert(lp>3n*UNIT);
    eq(await gauge.balanceOf(who),0n);eq(await gauge.getStakerVoteOwner(who),Z);
    const allocation=await deploy('FXNReserveAllocator',owner,[A.locker,A.safe,m.controller,m.sidecarFactory,A.ve,A.convexVoter,ID,A.controller,merchantAddress]);
    const allocatorAddress=await allocation.getAddress();
    eq(await allocation.MERCHANT(),merchantAddress);
    await step('route the registered actual vault through the reservation-aware allocator',()=>controller.setAllocator(ID,allocatorAddress));
    eq(await controller.allocator(ID),allocatorAddress);
    report.custody.allocator=allocatorAddress;save();
    const configure=merchant.interface.getFunction('configurePool').selector;
    await step('authorize exact merchant pool configuration selector',()=>controller.setPermission(merchantAddress,ownerAddress,configure,true));
    assert(await controller.allowed(merchantAddress,ownerAddress,configure));
    const fxnIndex=(await pair.coins(0)).toLowerCase()===A.fxn?0:1;
    await step('configure the registered native FXN pool',()=>merchant.configurePool(m.gauge,[m.asset,3,fxnIndex]));
    eq((await acct.pools(m.gauge)).lpPool,m.asset);
    await step('admit actual registered gauge via fork Safe',()=>holder.connect(safe.runner).admitGauge(m.gauge));
    assert(await holder.admittedGauge(m.gauge));
    await step('enable paired holder module on isolated Safe',()=>safe.enableModule(holderAddress),(a,b)=>{eq(a.module,false);eq(b.module,true);return {module:true};});
    const openingBlock=await P.getBlock('latest'), epoch=BigInt(openingBlock.timestamp)/W;
    assert((epoch+1n)*W-BigInt(openingBlock.timestamp)>360n);
    await reject('unrelated signer cannot supply fixture rate',()=>acct.recordRates.staticCall(epoch,[m.gauge],[rate]));
    await step('seed explicit arithmetic-only rate through designated signer',()=>acct.connect(rateSigner).recordRates(epoch,[m.gauge],[rate]));
    eq(await acct.rewardRate(m.gauge,epoch),rate);
    const trader=merchant.connect(user),q=await trader.quote(m.gauge,who,lpAllocation,2);
    eq(q.vault,m.vault);eq(q.chargeable,lpAllocation);eq(q.rate,rate);
    assert(q.collateral<=lp&&q.initialRent>0n&&await fxn.balanceOf(who)>q.initialRent+topUp);
    await step('approve exact collateral',()=>pair.approve(merchantAddress,q.collateral),(a,b)=>{eq(b.userLPAllowance,q.collateral);return {lpAllowance:q.collateral};});
    await step('approve opening rent plus exact top-up',()=>fxn.approve(merchantAddress,q.initialRent+topUp),(a,b)=>{eq(b.userFXNAllowance,q.initialRent+topUp);return {fxnAllowance:q.initialRent+topUp};});
    await step('open real custody lease, route into native registered vault and grant share',()=>trader.openLease(m.gauge,who,lpAllocation,2,q.initialRent,q.collateral),(a,b,r)=>{
      // The mined block may be later than the quote. Recover the actual raw rent from the known event.
      const opened=r.logs.flatMap(x=>{try{return [merchant.interface.parseLog(x)]}catch{return [];}}).find(x=>x?.name==='Opened');
      assert(opened);eq(opened.args.id,id);eq(opened.args.collateral,q.collateral);
      const actual=opened.args.initialRent;assert(actual>0n&&actual<=q.initialRent);
      eq(a.userLP-b.userLP,q.collateral);eq(b.escrowShares-a.escrowShares,q.collateral);
      eq(b.vaultSupply-a.vaultSupply,q.collateral);eq(b.vaultAssets-a.vaultAssets,q.collateral);
      eq(a.userFXN-b.userFXN,actual);eq(b.escrowFXN-a.escrowFXN,actual);eq(b.heldFXN,actual);
      eq(b.escrowLP,0n);eq(b.merchantLP,0n);eq(b.merchantFXN,0n);
      eq(b.active,id);eq(b.reserved,lpAllocation);eq(b.nativeAllowed,true);eq(b.nativeOwner,Z);
      return {escrowShares:q.collateral,initialRentFromEvent:actual,reserved:lpAllocation,nativeAllowed:true};
    });
    const terms=await acct.leaseTerms(id);
    await step('accept native sharing through actual gauge',()=>gauge.acceptSharedVote(A.locker),(a,b)=>{eq(a.nativeOwner,Z);eq(b.nativeOwner,A.locker);eq(b.escrowShares,a.escrowShares);return {nativeOwner:A.locker};});
    await step('top up the existing escrow receipt',()=>trader.pay(id,topUp),(a,b)=>{
      eq(a.userFXN-b.userFXN,topUp);eq(b.escrowFXN-a.escrowFXN,topUp);eq(b.heldFXN-a.heldFXN,topUp);
      eq(b.escrowShares,a.escrowShares);return {topUp};
    });
    const segments=[{from:terms.start,fee:terms.fee}];
    const firstLease=await acct.openLease(id);
    const configurePricing=merchant.interface.getFunction('configure').selector;
    await step('authorize existing pricing config selector',()=>controller.setPermission(merchantAddress,ownerAddress,configurePricing,true));
    let end=terms.end;
    await reject('unrelated caller cannot extend this lease',()=>merchant.extendLease.staticCall(id,end+W,UNIT));
    await reject('owner cannot extend past the eight-epoch horizon',()=>trader.extendLease.staticCall(id,(epoch+9n)*W,UNIT));
    for(let i=1;i<=2;i++){
      await rpc('evm_increaseTime',[45]);
      const current=await merchant.config(), feeShift=100n*BigInt(i);
      await step('adjust only fee bands before prospective extension '+i,()=>merchant.configure([
        current.minLP,current.collateralBps,2000n+feeShift,5000n+feeShift,current.capBps,current.refundBps
      ]));
      end+=W;
      const quote=await trader.quoteExtension(id,end);
      const feeAt=async(blockTag)=>{
      const capacity=await trader.capacity(m.gauge,blockTag==null?{}:{blockTag}),limit=capacity.full*current.capBps/10000n;
      const left=(capacity.used-terms.allocation)*UNIT/limit,right=capacity.used*UNIT/limit;
      const p20=UNIT/5n,p85=85n*UNIT/100n;
      const curve=u=>u<=p20?u*3n/2n:u<=p85?3n*UNIT/10n+(u-p20)*10n/13n:8n*UNIT/10n+(u-p85)*4n/3n;
      const boundaries=[left,...[p20,p85].filter(c=>left<c&&c<right),right];
      let integral=0n;
      for(let k=1;k<boundaries.length;k++){
        const [p,q]=boundaries.slice(k-1,k+1);
        integral+=(q-p)*(curve(p)+curve(q));
      }
      const mean=right===left?curve(left):integral/(2n*(right-left));
      return (2000n+feeShift)*10n**14n+3000n*10n**14n*mean/UNIT;
      };
      const quotedFee=await feeAt();eq(quote.fee,quotedFee);eq(quote.due,0n);
      await reject('extension rejects a one-unit fee ceiling miss '+i,()=>trader.extendLease.staticCall(id,end,quotedFee-1n));
      const extReceipt=await step('extend same lease prospectively '+i,()=>trader.extendLease(id,end,quotedFee+10n**12n),(a,b)=>{
        eq(json(a),json(b));return {unchangedAssetCustody:true,sameId:id,newEnd:end,feeAtQuote:quotedFee};
      });
      const moved=await acct.openLease(id);
      const expectedFee=await feeAt(extReceipt.blockNumber);
      const ts=BigInt((await P.getBlock(extReceipt.blockNumber)).timestamp);
      eq(moved.terms.end,end);eq(moved.terms.fee,expectedFee);eq(moved.terms.chargeable,terms.chargeable);
      eq(moved.terms.start,terms.start);eq(moved.terms.allocation,terms.allocation);
      eq(moved.preleaseDepositTotal,firstLease.preleaseDepositTotal);eq(moved.preleaseVeFXN,firstLease.preleaseVeFXN);
      eq(moved.through,ts);eq(moved.observedAt,ts);
      eq((await acct.assetDisposition(id)).retainedFXN,0n);
      segments.push({from:ts,fee:expectedFee});
      const expectedThrough=segments.slice(0,-1).reduce((total,v,k)=>{
        return total+((terms.chargeable*rate*(segments[k+1].from-v.from))/UNIT)*(3n*v.fee)/(5n*UNIT);
      },0n);
      eq(moved.rent,expectedThrough);
      report.custody.actions.at(-1).expected.accruedAtExtension=expectedThrough;
      report.custody.actions.at(-1).expected.feeAtMinedBlock=expectedFee;save();
    }
    await reject('unrelated claimant cannot close before expiry',()=>merchant.closeLease.staticCall(id));
    await rpc('evm_increaseTime',[120]);
    const close=await step('owner cancels, receives all collateral and exact unused rent',()=>trader.closeLease(id),(a,b)=>{
      eq(b.userLP-a.userLP,q.collateral);eq(a.escrowShares-b.escrowShares,q.collateral);
      eq(a.vaultSupply-b.vaultSupply,q.collateral);eq(a.vaultAssets-b.vaultAssets,q.collateral);
      eq(b.escrowShares,0n);eq(b.active,0n);eq(b.reserved,0n);eq(b.heldFXN,0n);
      eq(b.escrowFXN,0n);eq(b.merchantFXN,0n);eq(b.merchantLP,0n);
      eq(b.nativeAllowed,false);eq(b.nativeOwner,Z);eq(b.receipt[0],Z);
      eq(b.userFXN-a.userFXN+b.receiverFXN-a.receiverFXN,a.heldFXN);
      return {returnedPrincipal:q.collateral,conservedFXN:a.heldFXN};
    });
    const ts=BigInt((await P.getBlock(close.blockNumber)).timestamp);
    eq(ts/W,epoch);
    const rent=segments.reduce((total,v,k)=>{
      const through=segments[k+1]?.from??ts;
      return total+((terms.chargeable*rate*(through-v.from))/UNIT)*(3n*v.fee)/(5n*UNIT);
    },0n);
    const closed=report.custody.actions.at(-1);
    eq(closed.post.receiverFXN-closed.pre.receiverFXN,rent);
    eq(closed.post.userFXN-closed.pre.userFXN,closed.pre.heldFXN-rent);
    closed.expected.independentRent=rent;closed.expected.independentRefund=closed.pre.heldFXN-rent;save();

    const q2=await trader.quote(m.gauge,who,lpAllocation,2);
    const creditTopUp=UNIT;
    await step('approve the custody for next expiry fixture',()=>pair.approve(merchantAddress,q2.collateral));
    if(await fxn.allowance(who,merchantAddress)!==0n)
      await step('reset leftover FXN allowance before a new approval',()=>fxn.approve(merchantAddress,0n));
    await step('approve next opening and future credit',()=>fxn.approve(merchantAddress,q2.initialRent+creditTopUp));
    await step('open lease to exercise renewal at expiry',()=>trader.openLease(m.gauge,who,lpAllocation,2,q2.initialRent,q2.collateral));
    const oldId=await acct.leaseOf(m.gauge,who);
    eq(oldId,2n);
    const payEstimate=await trader.pay.estimateGas(oldId,creditTopUp);
    await estimateProbe('Merchant.pay on the renewal fixture',balances,
      (gasLimit)=>trader.pay(oldId,creditTopUp,{gasLimit}),payEstimate,report,save);
    await step('fund refundable FXN credit in the existing receipt',()=>trader.pay(oldId,creditTopUp,{gasLimit:payEstimate*2n}));
    const old=await acct.leaseTerms(oldId);
    await reject('renewal before expiry preserves receipt and all funds',()=>trader.renewLease.staticCall(oldId,lpAllocation,2,UNIT,q2.collateral,true));
    for(let nextEpoch=epoch+1n;nextEpoch<=old.end/W;nextEpoch++){
      await rpc('evm_setNextBlockTimestamp',[Number(nextEpoch*W)]);
      await rpc('evm_mine');
      await step('seed isolated rate for renewal epoch '+nextEpoch,()=>acct.connect(rateSigner).recordRates(nextEpoch,[m.gauge],[rate]));
    }
    const fixtureSnapshot=await rpc('evm_snapshot');
    for(const finalized of [false,true]){
      let discardedReceipt = null;
      if(finalized){
        await step('nonowner finalizes expired lease, leaving eligible assets claimable',()=>merchant.closeLease(oldId));
        eq(await acct.renewalBeneficiary(oldId),who);
        discardedReceipt=(await escrow.bookkeeping(oldId)).toArray();
      }
      const preRenew=await balances(),oldReceipt=await escrow.bookkeeping(oldId);
      // Identical allocation/collateral; the old fixture was intentionally overpaid to cover renewal.
      eq(preRenew.userLPAllowance,0n);
      await step('remove external FXN allowance to prove actual refund credit',()=>fxn.approve(merchantAddress,0n));
      await reject('renewal by anyone other than the recorded payer is rejected',()=>merchant.renewLease.staticCall(oldId,lpAllocation,2,UNIT,q2.collateral,true));
      await reject('unacceptable new rent rolls back the entire renewal',()=>trader.renewLease.staticCall(oldId,lpAllocation,2,0,q2.collateral,true));
      const opened=await step(finalized?'renew finalized lease with its actual refund':'renew expired open lease with its actual refund',
        ()=>trader.renewLease(oldId,lpAllocation,2,UNIT,q2.collateral,true),(a,b)=>{
          eq(b.userLP,a.userLP);eq(b.escrowShares,a.escrowShares);eq(b.userFXNAllowance,0n);
          eq(b.merchantFXN,0n);eq(b.merchantLP,0n);eq(b.active,3n);eq(b.reserved,lpAllocation);
          eq(b.userFXN-a.userFXN + b.receiverFXN-a.receiverFXN + b.heldFXN,a.heldFXN);
          return {principalReused:q2.collateral,noNewTransferAllowance:true,convertedOldPaidFXN:a.heldFXN};
        });
      eq((await escrow.bookkeeping(oldId)).depositor,Z);
      eq(await acct.renewalBeneficiary(oldId),Z);
      const newReceipt=await escrow.bookkeeping(3n);
      eq(newReceipt.depositor,who);eq(newReceipt.depositedLP,q2.collateral);
      assert(newReceipt.paidFXN>0n&&newReceipt.paidFXN<oldReceipt.paidFXN);
      const newTerms=await acct.leaseTerms(3n);eq(newTerms.beneficiary,who);eq(newTerms.gauge,m.gauge);
      const evidence=report.custody.actions.at(-1);
      evidence.expected.newPaidFXN=newReceipt.paidFXN;evidence.expected.oldReceiptDeleted=true;
      evidence.extra={oldReceipt:oldReceipt.toArray(),discardedReceipt,newReceipt:newReceipt.toArray(),renewHash:opened.hash};save();
      await step('full collateral and remaining FXN exit after renewal',()=>trader.closeLease(3n),(a,b)=>{
        eq(b.userLP-a.userLP,q2.collateral);eq(b.reserved,0n);eq(b.active,0n);eq(b.heldFXN,0n);eq(b.escrowShares,0n);
        eq(b.nativeOwner,Z);eq(b.nativeAllowed,false);eq(b.userFXN-a.userFXN+b.receiverFXN-a.receiverFXN,a.heldFXN);
        return {returnedPrincipal:q2.collateral,conservedFXN:a.heldFXN};
      });
      eq((await escrow.bookkeeping(3n)).depositor,Z);
      if(!finalized){assert(await rpc('evm_revert',[fixtureSnapshot]));report.custody.actions.push({label:'branch from same tested expiry snapshot to keeper-finalized case',status:'PASS'});save();}
    }
    const split=splitter.connect(user);
    await reject('nonowner cannot change proceeds ratio',()=>split.setStakeDaoBps.staticCall(5000));
    const cfg=await imp(cySafe);
    try{
      await reject('split owner cannot exceed 100 percent',()=>splitter.connect(cfg).setStakeDaoBps.staticCall(10001));
      const checkFXN=(a,b)=>{
        const stake=a.receiverFXN*a.stakeDaoBps/10000n;
        eq(b.stakeDaoFXN-a.stakeDaoFXN,stake);eq(b.curveYieldFXN-a.curveYieldFXN,a.receiverFXN-stake);
        eq(b.receiverFXN,0n);eq(b.heldFXN,a.heldFXN);eq(b.escrowFXN,a.escrowFXN);
        eq(b.userFXN,a.userFXN);return {stakeDao:stake,curveYield:a.receiverFXN-stake,rawAmount:a.receiverFXN};
      };
      await step('split real retained FXN from expired and renewed leases using default 80/20',()=>split.distribute(A.fxn),checkFXN);
      await step('repeat empty FXN distribution leaves balances unchanged',()=>split.distribute(A.fxn),(a,b)=>eq(json(a),json(b)));
      for(const ratio of [0,10000,8000]){
        await step('confirmed CurveYield Safe sets ratio '+ratio,()=>splitter.connect(cfg).setStakeDaoBps(ratio),(a,b)=>{
          eq(b.stakeDaoBps,BigInt(ratio));eq(a.stakeDaoFXN,b.stakeDaoFXN);eq(a.curveYieldFXN,b.curveYieldFXN);
          return {ratio};
        });
        await step('seed one raw FXN unit for boundary distribution',()=>fxn.transfer(feeReceiver,1n),(a,b)=>{
          eq(a.userFXN-b.userFXN,1n);eq(b.receiverFXN-a.receiverFXN,1n);
        });
        await step('conserve the raw unit without dust at ratio '+ratio,()=>split.distribute(A.fxn),checkFXN);
      }
      // These vault shares are real in-kind units; this seed is not evidence of a forced liquidation.
      assert(await pair.allowance(who,m.vault)>=UNIT,'existing vault approval covers in-kind fixture');
      await step('mint genuine vault shares from the pool LP',()=>vault.deposit(UNIT,who));
      await step('seed actual vault shares in the common proceeds destination',()=>vault.transfer(feeReceiver,UNIT));
      await step('split real vault receipt shares in kind 80/20',()=>split.distribute(m.vault),(a,b)=>{
        const stake=a.receiverShares*8000n/10000n;
        eq(b.stakeDaoShares-a.stakeDaoShares,stake);
        eq(b.curveYieldShares-a.curveYieldShares,a.receiverShares-stake);
        eq(b.receiverShares,0n);eq(b.escrowShares,a.escrowShares);eq(b.userLP,a.userLP);
        eq(b.vaultSupply,a.vaultSupply);return {stakeDaoShares:stake,curveYieldShares:a.receiverShares-stake};
      });
    }finally{await rpc('anvil_stopImpersonatingAccount',[cySafe]);}
    for(const selectorName of ['setLockerOnly','setGaugeWeights','clearGaugeWeights']){
      const selector=allocation.interface.getFunction(selectorName).selector;
      await step('authorize allocator selector '+selectorName,()=>controller.setPermission(allocatorAddress,ownerAddress,selector,true));
    }
    const capSelector=merchant.interface.getFunction('setPoolCap').selector;
    await step('authorize existing per-pool hard cap selector',()=>controller.setPermission(merchantAddress,ownerAddress,capSelector,true));
    await step('set zero new locker capacity for the registered pool',()=>merchant.setPoolCap(m.gauge,1));
    eq(await merchant.allocatorLockerLimit(m.gauge),0n);
    const route=async(mode,query,expected)=>{
      const pre=await balances(),result=await query();
      eq(result.targets.at(-1),A.locker);eq(result.amounts.at(-1),expected);
      eq(result.amounts.reduce((x,y)=>x+y,0n),UNIT);
      const post=await balances();eq(json(pre),json(post));
      report.custody.actions.push({label:mode,pre,post,expected:{locker:expected,total:UNIT},actual:result.toArray(true),status:'PASS'});save();
    };
    await route('automatic mode protects paid locker capacity',()=>allocation.getDepositAllocation(m.asset,m.gauge,UNIT),0n);
    await step('set actual manual locker weighting to 100%',()=>allocation.setGaugeWeights(m.gauge,UNIT));
    await route('manual deposit cannot bypass locker limit',()=>allocation.getDepositAllocation(m.asset,m.gauge,UNIT),0n);
    await route('manual rebalance cannot bypass locker limit',()=>allocation.getRebalancedAllocation(m.asset,m.gauge,UNIT),0n);
    await step('enable locker-only override',()=>allocation.setLockerOnly(m.gauge,true));
    await reject('locker-only deposit over cap is rejected, not redirected',()=>allocation.getDepositAllocation(m.asset,m.gauge,UNIT));
    await reject('locker-only rebalance over cap is rejected',()=>allocation.getRebalancedAllocation(m.asset,m.gauge,UNIT));
    await step('disable locker-only override',()=>allocation.setLockerOnly(m.gauge,false));
    await step('clear manual locker weighting',()=>allocation.clearGaugeWeights(m.gauge));
    const oldShares=await vault.balanceOf(who), existingAllowance=await pair.allowance(who,m.vault);
    assert(existingAllowance>=UNIT);
    await step('deposit actual LP into the registered vault with locker cap zero',()=>vault.deposit(UNIT,who),(x,y)=>{
      eq(y.holderLP,x.holderLP);eq(x.userLP-y.userLP,UNIT);return {unchangedNativeLocker:x.holderLP};
    });
    eq(await vault.balanceOf(who),oldShares+UNIT);
    const g=await vault.redeem.estimateGas(UNIT,who,who);
    await step('full withdrawal still succeeds when locker cap is zero',()=>vault.redeem(UNIT,who,who,{gasLimit:g*2n}),(x,y)=>{
      eq(y.userLP-x.userLP,UNIT);eq(y.holderLP,x.holderLP);return {principalReturned:UNIT};
    });
    eq(await vault.balanceOf(who),oldShares);
    await step('restore existing test allowance after isolated full exit',()=>pair.approve(m.vault,existingAllowance));
    await step('restore inherited pool cap in fixture',()=>merchant.setPoolCap(m.gauge,0));
    await step('disable fork-only paired holder module',()=>safe.disableModule('0x0000000000000000000000000000000000000001',holderAddress),(a,b)=>{eq(b.module,false);return {module:false};});
    report.custody.passed=true;save();
  } finally {
    await rpc('anvil_stopImpersonatingAccount',[A.safe]);
  }
}

const READ=new Set(['eth_chainId','net_version','web3_clientVersion','eth_blockNumber','eth_getBalance','eth_getCode','eth_getStorageAt','eth_getTransactionCount','eth_call','eth_estimateGas','eth_gasPrice','eth_maxPriorityFeePerGas','eth_feeHistory','eth_getBlockByNumber','eth_getBlockByHash','eth_getTransactionByHash','eth_getTransactionReceipt','eth_getLogs','eth_getBlockTransactionCountByNumber','eth_getBlockTransactionCountByHash','eth_getTransactionByBlockNumberAndIndex','eth_getTransactionByBlockHashAndIndex','eth_syncing','eth_getProof','eth_createAccessList']);
async function gateway(){
 await verifyFork();
 const session=JSON.parse(fs.readFileSync(process.env.SESSION_FILE,'utf8'));session.expiresAt=new Date(Date.now()+3*3600*1000).toISOString();
 fs.writeFileSync(process.env.SESSION_FILE,json(session));
 let inFlight=0;
 const reply=(res,code,obj)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'content-type'});res.end(json(obj))};
 async function handle(m){const id=m?.id??null;try{
  assert(m&&m.jsonrpc==='2.0'&&typeof m.method==='string'&&Array.isArray(m.params??[]),'Invalid RPC request');
  if(m.method==='eth_sendRawTransaction'){
    const raw=m.params[0];assert(typeof raw==='string'&&raw.length<262144,'Invalid raw transaction');const t=E.Transaction.from(raw);
    eq(t.chainId,31337n);eq(t.from,USER);assert(t.isSigned(),'Unsigned transaction');
    await verifyFork();
  }else assert(READ.has(m.method),'RPC method not exposed');
  const result=await rpc(m.method,m.params||[]);return {jsonrpc:'2.0',id,result};
 }catch(e){return {jsonrpc:'2.0',id,error:{code:-32000,message:safeErr(e)}}}}
 const srv=http.createServer(async(req,res)=>{
  if(req.method==='OPTIONS'){reply(res,200,{});return}
  if(Date.now()>=Date.parse(session.expiresAt)){reply(res,503,{error:'Fork session expired'});return}
  if(req.method==='GET'&&req.url==='/session'){reply(res,200,session);return}
  if(req.method!=='POST'||req.url!=='/rpc'){reply(res,404,{error:'Not found'});return}
  if(inFlight>=12){reply(res,429,{error:'Busy'});return}inFlight++;
  try{let chunks=[],n=0;for await(const chunk of req){n+=chunk.length;if(n>524288){reply(res,413,{error:'Too large'});return}chunks.push(chunk)}
   const msg=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(Array.isArray(msg)){assert(msg.length>0&&msg.length<=20,'Batch size');reply(res,200,await Promise.all(msg.map(handle)))}else reply(res,200,await handle(msg));
  }catch(e){reply(res,400,{error:safeErr(e)})}finally{inFlight--}
 });
 srv.requestTimeout=30000;srv.headersTimeout=15000;srv.listen(8787,'127.0.0.1',()=>record('gateway ready',{expiresAt:session.expiresAt}));
}

// Optional bounded lease-development mode. Never exposes a public RPC tunnel.
// Compile exact source plus clearly labelled test fixtures; no production qualification implied.
const LEASE_REF='6ffc2e411f4430a028b4fe51680471a6d338e76f';
const LEASE_BASE='f2031ef25931588c691a369991b335478a25689e';
const LEASE_HASHES={
 FXNBoostAccountant:'5b77031d62199bb974ffdfaaf329ec904e14805db7de5ecebe2c86720d67dce8',
 FXNBoostEscrow:'9c94a1b4392aef1a9b1bf026a46821d60a28a7108cff1571b548521200245f52',
 FXNBoostShareMerchant:'e4fae5e8c7863a113160896b9bbd06c299ffc7c6a69432006a2c97e29bb5945e'
};
const LEASE_BASE_HASHES={
 FXNBoostAccountant:'9d4da141e8be6403e3fd962b3cdc5a4e113745707ae22b8702c6036e3f1fd126',
 FXNBoostEscrow:'9c94a1b4392aef1a9b1bf026a46821d60a28a7108cff1571b548521200245f52',
 FXNBoostShareMerchant:'e4fae5e8c7863a113160896b9bbd06c299ffc7c6a69432006a2c97e29bb5945e'
};
const leaseSourcePrefix='src/integrations/fxn/';
const leaseProbeSource='// SPDX-License-Identifier: UNLICENSED\n'+
'pragma solidity 0.8.28;\n'+
'import {FXNBoostAccountant, IFXNBoostPaymentReader} from "./FXNBoostAccountant.sol";\n'+
'// Test-only stand-in for unresolved excess policy; prepayment and valuation only, no custody qualification.\n'+
'contract LeaseAccountantCompileProbe is FXNBoostAccountant {\n'+
' uint256 immutable n;\n'+
' constructor(address m,address v,address l,IFXNBoostPaymentReader e,uint256 x) FXNBoostAccountant(m,v,l,e) {n=x;}\n'+
' function unearned(uint256 id,uint256 at,uint256 end) external view returns(uint256){return _unearnedPrepayment(id,at,end);}\n'+
' function collateralValue(address gauge,uint256 lp) external view returns(uint256){return _collateralValueFXN(gauge,lp);}\n'+
' function _excessCharge(uint256,Lease storage,uint256,uint256,uint256) internal view override returns(uint256){return n;}\n'+
'}\n'+
'// Synthetic receipts for isolated accounting assertions; no token custody.\n'+
'contract LeasePrepayReceipt is IFXNBoostPaymentReader {\n'+
' mapping(uint256=>DepositRecord) private records;\n'+
' function set(uint256 id,address depositor,uint256 paid) external {records[id]=DepositRecord(depositor,address(0),address(0),1e24,paid,0,0,0);}\n'+
' function bookkeeping(uint256 id) external view returns(DepositRecord memory){return records[id];}\n'+
'}\n'+
'// Equal-behavior custody/lease fixtures for storage-vs-read gas only. No assets.\n'+
'contract LeaseGasReceipt {\n'+
' mapping(uint256=>address) public depositor; mapping(uint256=>uint256) public paid;\n'+
' function put(uint256 id,address owner) external {require(depositor[id]==address(0));depositor[id]=owner;paid[id]=1e18;}\n'+
' function clear(uint256 id) external {delete depositor[id];delete paid[id];}\n'+
' function bookkeeping(uint256 id) external view returns(address,uint256){return(depositor[id],paid[id]);}\n'+
'}\n'+
'contract LeaseGasPacked {\n'+
' struct Key {address customer;uint64 fee;}\n'+
' mapping(uint256=>Key) private keys; LeaseGasReceipt immutable escrow;\n'+
' event Checked(uint256 indexed id,uint256 value);\n'+
' constructor(LeaseGasReceipt e){escrow=e;}\n'+
' function open(uint256 id,uint64 fee) external {require(keys[id].fee==0);keys[id]=Key(msg.sender,fee);escrow.put(id,msg.sender);}\n'+
' function check(uint256 id,uint8 mode) external {uint256 paid; if(mode==1) paid=escrow.paid(id); else if(mode==2) (,paid)=escrow.bookkeeping(id);Key memory k=keys[id];require(k.customer==msg.sender);emit Checked(id,paid+k.fee);}\n'+
' function close(uint256 id) external {require(keys[id].customer==msg.sender);delete keys[id];escrow.clear(id);}\n'+
'}\n'+
'contract LeaseGasRemote {\n'+
' mapping(uint256=>uint64) private fees; LeaseGasReceipt immutable escrow;\n'+
' event Checked(uint256 indexed id,uint256 value);\n'+
' constructor(LeaseGasReceipt e){escrow=e;}\n'+
' function open(uint256 id,uint64 fee) external {require(fees[id]==0);fees[id]=fee;escrow.put(id,msg.sender);}\n'+
' function check(uint256 id,uint8 mode) external {uint256 paid;address owner;if(mode==2)(owner,paid)=escrow.bookkeeping(id);else{if(mode==1)paid=escrow.paid(id);owner=escrow.depositor(id);}require(owner==msg.sender);emit Checked(id,paid+fees[id]);}\n'+
' function close(uint256 id) external {require(escrow.depositor(id)==msg.sender);delete fees[id];escrow.clear(id);}\n'+
'}\n';
// Blueprint v3 increment; source identity is immutable for this receipt.
const RAW_LP=process.env.LEASE_RAW_LP==='true';
const MERCHANT_COMPILE_REF=RAW_LP?'f2c65b0ce1f407b18f8256dd5efd95559c3ce980':'e8c14399704600d27c73e9d5fb337f021c3b1b28';
const MERCHANT_COMPILE_HASHES=RAW_LP?{...{"FXNBoostAccountant":"548f7f5f3b1480de0a343d87d8fdb127b7b481457701857fdb5ab6d795003696","FXNBoostEscrow":"a5ea7a180c62748730d328d8cb5502a02974709831c4d9c03fcd8dcc53a299f8","FXNBoostShareMerchant":"4071adabe5a60d9186108efa1ed009ed8a15bb0d71e7447a295880162ae7a4e3","FXNBoostHolderAdapter":"d580d1d915b287db09e75c36f32a27cd3f0c85169b0cfc114145ef1cce042df0","FXNBoostFeeSplitter":"e5c74c41d636f9d01082a1afd4f16678b4ac32366c8b0fd7baddcbe0ae9e2938","FXNReserveAllocator":"4e0f97d08fbd3a1bb576d05efc6267f7ff14d4ea6a30dc31918523710bce4759","FXNOnlyBoostAllocatorBase":"799d0bf65432c0511b5d863291508a1b04739240040472b4debbc87c1622fe72"},...{"FXNBoostAccountant":"f110852063ebe0447b2074a9d5ad941d1a04b40ca934003e855583cb65e24e07","FXNBoostEscrow":"ffcc2ec8c0981d173c34ea9b62c3ad530336b8eff82659fb468378ffff8a6a6c","FXNBoostShareMerchant":"bbf37ff218bd2137655fe3d07ab01157d83676a95bc9655ecc44f055c959b8b8"}}:{"FXNBoostAccountant":"548f7f5f3b1480de0a343d87d8fdb127b7b481457701857fdb5ab6d795003696","FXNBoostEscrow":"a5ea7a180c62748730d328d8cb5502a02974709831c4d9c03fcd8dcc53a299f8","FXNBoostShareMerchant":"4071adabe5a60d9186108efa1ed009ed8a15bb0d71e7447a295880162ae7a4e3","FXNBoostHolderAdapter":"d580d1d915b287db09e75c36f32a27cd3f0c85169b0cfc114145ef1cce042df0","FXNBoostFeeSplitter":"e5c74c41d636f9d01082a1afd4f16678b4ac32366c8b0fd7baddcbe0ae9e2938","FXNReserveAllocator":"4e0f97d08fbd3a1bb576d05efc6267f7ff14d4ea6a30dc31918523710bce4759","FXNOnlyBoostAllocatorBase":"799d0bf65432c0511b5d863291508a1b04739240040472b4debbc87c1622fe72"};

// Component fixtures only. No custody, commercial parameters, native writes or executable security reproductions.
const sampleFixtureSource=`// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;
import {FXNBoostAccountant, IFXNBoostPaymentReader} from "./FXNBoostAccountant.sol";
contract SampleGauge {
 uint256 public deposited;
 function set(uint256 value) external { deposited=value; }
 function balanceOf(address) external view returns(uint256){ return deposited; }
 function workingBalanceOf(address) external view returns(uint256){ return deposited; }
 function ve() external view returns(address){return address(this);}
 function calc_withdraw_one_coin(uint256 amount,int128) external pure returns(uint256){return amount;}
}
contract SampleReceipt is IFXNBoostPaymentReader {
 address public depositor;
 uint256 public deposited=1e22;
 uint256 public taxed;
 uint256 public paid=1e24;
 function set(address customer,uint256 principal,uint256 priorTax,uint256 paidFXN) external {
   depositor=customer;deposited=principal;taxed=priorTax;paid=paidFXN;
 }
 function collect(uint256 increment) external {taxed+=increment;}
 function bookkeeping(uint256) external view returns(DepositRecord memory){
   return DepositRecord(depositor,address(0),address(0),deposited,paid,0,taxed,0);
 }
}
contract HolderRegistryFixture {
 address immutable admitted; address immutable holder;
 constructor(address gauge_,address locker_){admitted=gauge_;holder=locker_;}
 function locker(bytes4) external view returns(address){return holder;}
 function gauge(address gauge_) external view returns(address,address,address,bytes4,bool){
   require(gauge_==admitted);
   return(admitted,address(0),address(0),bytes4(keccak256("FXN")),false);
 }
}
contract SampleMerchant {
 event Result(uint8 reason,uint256 tax);
 function configure(FXNBoostAccountant a,address gauge) external {
   a.configurePool(gauge,FXNBoostAccountant.Pool(gauge,2,0));
 }
 function open(FXNBoostAccountant a,address gauge,address customer) external {
   a.open(customer,FXNBoostAccountant.Pricing(gauge,customer,2,100,5000,5000,10e18,0,100e18,100e18,1e18,1e18,1e18));
 }
 function check(FXNBoostAccountant a,SampleReceipt r) external {
   (,uint8 reason,uint256 tax)=a.check(1);
   if (tax!=0) {
     require(a.assetDisposition(1).taxedLP==r.taxed()+tax);
     r.collect(tax);
     a.confirmExcess(1);
   }
   emit Result(reason,tax);
 }
}`;

async function holderComponent(){
 await verifyFork();
 const pin=Number(process.env.FORK_BLOCK), hash=process.env.FORK_HASH;
 const block=await P.getBlock(pin);
 eq(block.hash,hash);
 eq(hash,'0x115e0ab0a794b518f815dba91b4a11c82c9bd3408c187cbb8e93900ac6571ba6');
 build=out();
 const merchant=await P.getSigner(0), borrower=await P.getSigner(1), outsider=await P.getSigner(2);
 const m=await merchant.getAddress(), b=await borrower.getAddress();
 const gauge=pairs['fxn-sdfxn'][0];
 for(const [address,expected] of [[A.voter,'0x8e049ab6786aed854df7ef672bfd0c6b9e006a4df566814113c4d88984e3150c'],[A.locker,'0x9a991ab9bf049b3d50404203e61b5854f0bcc87012f9e7d20e4b92a4b20ea2c8']]) eq(E.keccak256(await P.getCode(address,pin)),expected);
 assert((await P.getCode(A.safe,pin)).length>2&&(await P.getCode(gauge,pin)).length>2);
 const voter=new E.Contract(A.voter,['function locker() view returns(address)','function governance() view returns(address)'],P);
 const locker=new E.Contract(A.locker,['function governance() view returns(address)'],P);
 eq(await voter.locker(),A.locker);eq(await voter.governance(),A.safe);eq(await locker.governance(),A.voter);
 const g=new E.Contract(gauge,['function isStakerAllowed(address,address) view returns(bool)',
   'function getStakerVoteOwner(address) view returns(address)','function acceptSharedVote(address)',
   'function governanceToken() view returns(address)','function balanceOf(address) view returns(uint256)',
   'function workingBalanceOf(address) view returns(uint256)'],borrower);
 eq(await g.governanceToken(),A.fxn);
 const reports=[];
 const state=async()=>({allowed:await g.isStakerAllowed(A.locker,b),voteOwner:await g.getStakerVoteOwner(b),
   borrowerLP:await g.balanceOf(b),borrowerWorkingLP:await g.workingBalanceOf(b),holderLP:await g.balanceOf(A.locker)});
 let v=await state();eq(v.allowed,false);eq(v.voteOwner,Z);eq(v.borrowerLP,0n);
 const fixture=await deploy('HolderRegistryFixture',merchant,[gauge,A.locker]);
 const adapter=await deploy('FXNBoostHolderAdapter',merchant,[m,A.safe,A.voter,A.locker,A.fxn,await fixture.getAddress()]);
 const adapterAddress=await adapter.getAddress();
 const safeSigner=await imp(A.safe);
 const safe=new E.Contract(A.safe,['function enableModule(address)','function disableModule(address,address)',
   'function isModuleEnabled(address) view returns(bool)'],safeSigner);
 const apply=async(label,p)=>{
   const r=await tx(label,p);
   const st=await state();
   reports.push({label,hash:r.hash,blockNumber:r.blockNumber,gas:r.gasUsed,state:st});
   return st;
 };
 eq(await safe.isModuleEnabled(adapterAddress),false);
 const reject=async (call, error)=>{
   const before=json(await state());
   await assert.rejects(call,e=>e.code==='CALL_EXCEPTION'&&(error==null||e.revert?.name===error));
   eq(json(await state()),before);
   reports.push({label:'rejected '+(error||'disabled module'),state:await state()});
 };
 await reject(()=>adapter.connect(outsider).admitGauge.staticCall(gauge),'Unauthorized');
 await apply('admit native gauge via fork-local Safe',adapter.connect(safeSigner).admitGauge(gauge));
 eq(await adapter.admittedGauge(gauge),true);
 await reject(()=>adapter.shareBoost.staticCall(gauge,b),null);
 await apply('enable narrow module on isolated fork only',safe.enableModule(adapterAddress));
 eq(await safe.isModuleEnabled(adapterAddress),true);
 await reject(()=>adapter.connect(outsider).shareBoost.staticCall(gauge,b),'Unauthorized');
 v=await apply('grant native sharing through Safe, Voter and Locker',adapter.shareBoost(gauge,b));
 eq(v.allowed,true);eq(v.voteOwner,Z);
 await reject(()=>adapter.shareBoost.staticCall(gauge,b),'ExistingShare');
 v=await apply('recipient accepts through native gauge',g.acceptSharedVote(A.locker));
 eq(v.allowed,true);eq(v.voteOwner,A.locker);eq(v.borrowerLP,0n);
 v=await apply('revoke native sharing',adapter.cancelBoost(gauge,b));
 eq(v.allowed,false);eq(v.voteOwner,Z);
 const z=v;
 v=await apply('repeat revoke leaves native state unchanged',adapter.cancelBoost(gauge,b));
 eq(json(v),json(z));
 await apply('disable fork-local module',safe.disableModule('0x0000000000000000000000000000000000000001',adapterAddress));
 eq(await safe.isModuleEnabled(adapterAddress),false);
 await rpc('anvil_stopImpersonatingAccount',[A.safe]);
 const report={scope:'D09 native fixture: actual Safe, Voter, Locker and Ethereum gauge. Unfunded borrower and registry fixture; no trade, custody, funded checkpoint, upstream authorization or production writes.',candidate:MERCHANT_COMPILE_REF,pin,hash,gauge,borrower:b,module:adapterAddress,reports};
 fs.writeFileSync(process.env.RUNNER_TEMP+'/sdfxn-holder-component.json',json(report));
 record('FXN_NATIVE_HOLDER_RESULT',{pin,hash,gauge,checks:reports.length,moduleDisabled:true});
}

async function sampledAccounting(){
 await verifyFork();
 const pin=Number(process.env.FORK_BLOCK), hash=process.env.FORK_HASH;
 eq((await P.getBlock(pin)).hash,hash);
 assert((await P.getCode(pairs['fxn-sdfxn'][0],pin)).length>2,'native gauge missing at pin');
 build=out();
 const wallet=await P.getSigner(0), owner=await wallet.getAddress();
 const W=604800n,U=10n**18n,R=1000000031777n,Y=R*2n+123n;
 const receipts=[];
 const apply=async (label,p)=>{const r=await tx(label,p);receipts.push({label,hash:r.hash,block:r.blockNumber,gas:r.gasUsed});return r;};
 const time=t=>rpc('evm_setNextBlockTimestamp',[Number(t)]);
 const state=async c=>{const z=await c.openLease(1n);return {rent:z.rent,excess:z.excess,through:z.through,observedAt:z.observedAt,deposit:z.deposited,origin:z.excessSegmentStart};};
 const rent=(a,r,dt,f)=>((a*r*dt/U)*f*3n)/(5n*U);
 const g=await deploy('SampleGauge',wallet), receipt=await deploy('SampleReceipt',wallet);
 const p=await deploy('FXNBoostAccountant',wallet,[owner,owner,A.locker,await receipt.getAddress()]);
 const addr=await g.getAddress(), allocation=10n*U, first=U+127n, second=2n*U+53n;
 await apply('configure component',p.configurePool(addr,[addr,2,0]));
 const e=BigInt((await P.getBlock('latest')).timestamp)/W+1n;
 await time(e*W+100n);
 await apply('opening rate',p.recordRates(e,[addr],[R]));
 await apply('fixture open receipt',receipt.set(owner,10n**22n,0,10n**24n));
 await apply('open',p.open(owner,[addr,owner,2,100,2000,5000,allocation,0,100n*U,100n*U,U,0,U]));
 const terms=await p.leaseTerms(1n), start=terms.start, end=terms.end, next=(e+1n)*W;
 const results=[];
 await apply('observed deposit',g.set(allocation+first));
 await time(start+61n); await apply('sample one',p.check(1n));
 let z=await state(p); eq(z.excess,rent(first,R,61n,terms.fee));eq(z.deposit,allocation+first);eq(z.observedAt,start+61n);
 results.push({label:'fresh interval',state:z});
 await time(start+62n); await apply('sample unchanged',p.check(1n));
 z=await state(p);eq(z.excess,rent(first,R,62n,terms.fee));eq(z.origin,start);
 // A static call at the just-mined timestamp must return the same sampled LP; it can accrue no new duration.
 eq((await p.check.staticCall(1n))[0],first);
 results.push({label:'cumulative rounding and same timestamp',state:z});
 await time(next+17n);await rpc('evm_mine');
 await assert.rejects(p.check.staticCall(1n),x=>x.revert?.name==='IncompleteAccounting');
 eq(json(await state(p)),json(z));
 await apply('rent-only reconciliation',p.reconcile([1n]));
 let mid=await state(p);eq(mid.through,next);eq(mid.observedAt,start+62n);
 results.push({label:'missing rate and independent cursors',state:mid});
 await apply('backfilled rate',p.recordRates(e+1n,[addr],[Y]));
 await apply('new sample balance',g.set(allocation+second));
 const t=next+300n;
 await time(t);await apply('sample across two epochs',p.check(1n));
 z=await state(p);
 const expected=z=>rent(first,R,62n,terms.fee)+rent(second,R,next-start-62n,terms.fee)+rent(second,Y,z-next,terms.fee);
 eq(z.excess,expected(t));eq(z.observedAt,t);eq(z.origin,start+62n);
 results.push({label:'cross-epoch retrospective sampling',state:z});
 await time(end+10n);await apply('post-expiry gauge balance',g.set(0));
 await apply('settle observed tail',p.check(1n));
 z=await state(p);eq(z.deposit,allocation+second);eq(z.observedAt,end);eq(z.through,end);eq(z.excess,expected(end));
 results.push({label:'expiry clamp and last valid sample',state:z});

 // A prior deduction is seeded as an input. The next exact deduction uses transient authorization
 // and acknowledgement atomically; underlying custody behavior is not represented by this fixture.
 const sm=await deploy('SampleMerchant',wallet), sg=await deploy('SampleGauge',wallet), sr=await deploy('SampleReceipt',wallet);
 const ap=await deploy('FXNBoostAccountant',wallet,[await sm.getAddress(),owner,A.locker,await sr.getAddress()]);
 const sa=await sg.getAddress();
 await apply('D03 configure component',sm.configure(await ap.getAddress(),sa));
 await apply('D03 seed fixture receipt',sr.set(owner,100n,89n,1000n));
 await apply('D03 seed native read fixture',sg.set(allocation+4n));
 const te=BigInt((await P.getBlock('latest')).timestamp)/W+1n;
 await time(te*W+100n);
 await apply('D03 opening rate',ap.recordRates(te,[sa],[U]));
 await apply('D03 open component',sm.open(await ap.getAddress(),sa,owner));
 const st=(await ap.leaseTerms(1n)).start;
 const ds=async (label,at,reason,tax)=>{
   await time(at);
   const r=await apply(label,sm.check(await ap.getAddress(),await sr.getAddress()));
   const event=r.logs.map(l=>{try{return sm.interface.parseLog(l);}catch{return null;}}).find(l=>l?.name==='Result');
   assert(event);eq(event.args.reason,reason);eq(event.args.tax,tax);
   results.push({label,at,reason,tax,actualTaxed:await sr.taxed(),state:await state(ap)});
 };
 await ds('D03 equality permits deduction',st+1n,0n,1n);
 eq(await sr.taxed(),90n);eq((await state(ap)).excess,0n);
 await ds('D03 above cumulative threshold',st+2n,2n,0n);
 eq(await sr.taxed(),90n);eq((await state(ap)).excess,1n);
 eq((await ap.assetDisposition(1n)).taxedLP,90n);

 // Independent rent threshold, with no gauge excess or prior deductions.
 const rg=await deploy('SampleGauge',wallet), rr=await deploy('SampleReceipt',wallet);
 const rp=await deploy('FXNBoostAccountant',wallet,[owner,owner,A.locker,await rr.getAddress()]);
 const ra=await rg.getAddress();
 await apply('rent configure component',rp.configurePool(ra,[ra,2,0]));
 await apply('rent receipt principal',rr.set(owner,100n,0,0));
 const re=BigInt((await P.getBlock('latest')).timestamp)/W+1n;
 await time(re*W+100n);
 await apply('rent opening rate',rp.recordRates(re,[ra],[285n*U/100n]));
 await apply('rent opening',rp.open(owner,[ra,owner,2,100,5000,5000,100n,0n,1000n,1000n,U,0n,100n]));
 const rs=(await rp.leaseTerms(1n)).start;
 const checkRent=async(label,at,reason,wantRent)=>{
   await time(at);
   const x=await apply(label,rp.check(1));
   const ev=x.logs.map(l=>{try{return rp.interface.parseLog(l);}catch{return null;}}).find(l=>l?.name==='Observed');
   assert(ev);eq(ev.args.liquidationReason,reason);
   const st=await state(rp);
   eq(st.rent,wantRent);eq(st.excess,0n);eq(await rr.taxed(),0n);
   results.push({label,at,reason,state:st});
 };
 await checkRent('rent at 85 percent is not forced',rs+1n,0n,85n);
 // Increase paid credit so the next accrual leaves precisely 86 raw FXN overdue.
 await apply('rent paid credit fixture',rr.set(owner,100n,0,170));
 await checkRent('rent at 85 percent plus one is forced',rs+3n,1n,256n);

 // Ordinary ring maintenance: an unreconciled observation keeps the old rate live
 // even after rent catches up, then completing both cursors permits archival turnover.
 await time((re+16n)*W+100n);
 await rpc('evm_mine');
 for(let i=1n;i<16n;i++)await apply('sequential historical rate '+i,rp.recordRates(re+i,[ra],[285n*U/100n]));
 await apply('ring rent reconciliation only',rp.reconcile([1]));
 const rb=await state(rp), rend=(await rp.leaseTerms(1n)).end;
 eq(rb.through,rend);eq(rb.observedAt,rs+3n);
 await assert.rejects(rp.recordRates.staticCall(re+16n,[ra],[R]),e=>e.revert?.name==='RateInUse');
 eq(await rp.rewardRate(ra,re),285n*U/100n);
 await apply('ring sample catches up through expiry',rp.check(1));
 eq((await state(rp)).observedAt,rend);
 await apply('ring recycles after both cursors reach expiry',rp.recordRates(re+16n,[ra],[R]));
 eq(await rp.rewardRate(ra,re+16n),R);
 await assert.rejects(rp.rewardRate(ra,re),e=>e.revert?.name==='MissingRate');
 results.push({label:'rate ring preserves oldest dependency, then retires it',state:await state(rp),firstEpoch:re,newEpoch:re+16n});
 const report={scope:'D02/D03 component assertions only: exact Accountant; synthetic gauge/ve/valuation/receipt/rate boundaries on authenticated Ethereum Anvil fork. No token assets, upstream permissions, full lifecycle or real holder validation.',candidate:MERCHANT_COMPILE_REF,pin,hash,receipts,results};
 fs.writeFileSync(process.env.RUNNER_TEMP+'/sdfxn-merchant-component.json',json(report));
 record('MERCHANT_D03_RESULT',{pin,hash,checks:results.length,receipts:receipts.length});
}

async function compileLease(merchant=false,sample=false){
 const solc=require(process.env.RUNNER_TEMP+'/sdfxn-deps/node_modules/solc');
 const sha256=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
 const raw=fs.readFileSync(process.env.RUNNER_TEMP+'/sdfxn-input.json');
 eq(sha256(raw),'1e4a57eb9bdf13b724423cead1aa331c08f7477fda47de8d3929a930c729c0c7');
 async function compile(ref,hashes,probe){
  const input=JSON.parse(raw.toString('utf8'));
  const sel={};
  for(const [name,hash] of Object.entries(hashes)){
   const res=await fetch('https://raw.githubusercontent.com/curveyield3/Smart-Contracts/'+ref+'/sdFXN/contracts/'+name+'.sol',{signal:AbortSignal.timeout(60000)});
   assert(res.ok,'Source download failed '+name+' '+res.status);
   const bytes=Buffer.from(await res.arrayBuffer());eq(sha256(bytes),hash);
   if(name==='FXNOnlyBoostAllocatorBase'){
    input.sources[leaseSourcePrefix+'OnlyBoostAllocator.sol']={content:bytes.toString('utf8')};
    continue;
   }
   const path=leaseSourcePrefix+name+'.sol';input.sources[path]={content:bytes.toString('utf8')};
   sel[path]={'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','storageLayout']};
  }
  if(probe){const path=leaseSourcePrefix+'LeaseGasProbe.sol';input.sources[path]={content:leaseProbeSource};sel[path]={'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','storageLayout']};}
  if(sample){const path=leaseSourcePrefix+'SampleFixtures.sol';input.sources[path]={content:sampleFixtureSource};sel[path]={'*':['abi','evm.bytecode.object']};}
  input.settings.outputSelection=sel;
  const result=JSON.parse(solc.compile(JSON.stringify(input)));
  const errors=(result.errors||[]).filter(x=>x.severity==='error').map(x=>x.formattedMessage);
  if(errors.length){record('lease compiler errors',{ref,errors});return {ref,errors}}
  const sizes={}, abiHashes={}, runtimeHashes={};
  for(const name of Object.keys(hashes)){
   if(name==='FXNOnlyBoostAllocatorBase')continue;
   const a=result.contracts[leaseSourcePrefix+name+'.sol'][name];
   sizes[name]={creation:a.evm.bytecode.object.length/2,runtime:a.evm.deployedBytecode.object.length/2,abstract:a.evm.bytecode.object.length===0};
   abiHashes[name]=sha256(Buffer.from(JSON.stringify(a.abi)));
   runtimeHashes[name]=sha256(Buffer.from(a.evm.deployedBytecode.object,'hex'));
  }
  const types=result.contracts[leaseSourcePrefix+'FXNBoostAccountant.sol'].FXNBoostAccountant.storageLayout.types;
  const terms=Object.values(types).find(x=>x.label==='struct FXNBoostAccountant.Terms');
  const fields=terms?.members?.filter(x=>x.label==='customer'||x.label==='fee');
  const report={ref,hashes,sizes,abiHashes,runtimeHashes,ownerFeeLayout:fields,errors};
  record('lease compile',{...report,compiler:solc.version()});
  if(probe||sample)fs.writeFileSync(process.env.BUILD_OUTPUT,JSON.stringify(result));
  return report;
 }
 if(merchant){
  let candidate;
  const dst=process.env.RUNNER_TEMP+'/sdfxn-merchant-compile.json';
  try {
   candidate=await compile(MERCHANT_COMPILE_REF,MERCHANT_COMPILE_HASHES,false);
   fs.writeFileSync(dst,json({scope:'compile-only merchant development increment; no fork deployment or functional qualification',compiler:solc.version(),evmVersion:'cancun',optimizerRuns:200,viaIR:false,candidate}));
   assert(candidate.errors.length===0,'Candidate compilation failed');
  } catch (e) {
   if(!candidate) fs.writeFileSync(dst,json({scope:'compile-only',ref:MERCHANT_COMPILE_REF,hashes:MERCHANT_COMPILE_HASHES,error:safeErr(e)}));
   throw e;
  }
  return;
 }
 const candidate=await compile(LEASE_REF,LEASE_HASHES,true);
 assert(candidate.errors.length===0,'Candidate compilation failed');
 const baseline=await compile(LEASE_BASE,LEASE_BASE_HASHES,false);
 fs.writeFileSync(process.env.RUNNER_TEMP+'/sdfxn-lease-compile.json',json({compiler:solc.version(),evmVersion:'cancun',optimizerRuns:200,viaIR:false,baseline,candidate}));
}
async function leaseGas(){
 await verifyFork();const upstreamHash=process.env.FORK_HASH;assert(/^0x[0-9a-f]{64}$/i.test(upstreamHash));
 const fork=await P.getBlock(Number(process.env.FORK_BLOCK));eq(fork.hash,upstreamHash);
 build=out();const signer=await P.getSigner(0),owner=await signer.getAddress(),id=1n,fee=200000000000000000n;
 const report={scope:'isolated prepayment accounting assertions, storage/read microbenchmark and native valuation; synthetic receipts and rates; no production lifecycle qualification',chain:1,forkChain:31337,block:process.env.FORK_BLOCK,blockHash:upstreamHash,compiler:JSON.parse(fs.readFileSync(process.env.RUNNER_TEMP+'/sdfxn-lease-compile.json','utf8')),measurements:{}};
 for(const [variant,name] of [['packed','LeaseGasPacked'],['remote','LeaseGasRemote']]){
  const receipt=await deploy('LeaseGasReceipt',signer),lease=await deploy(name,signer,[await receipt.getAddress()]);
  const result={};const measure=async(label,p)=>{const r=await tx(variant+' '+label,p);result[label]={gas:r.gasUsed.toString(),hash:r.hash};return r};
  await measure('open',lease.open(id,fee));eq(await receipt.depositor(id),owner);eq(await receipt.paid(id),E.parseEther('1'));
  for(const [mode,label] of [[0,'coldIdentity'],[1,'warmEscrowSeparateIdentity'],[2,'combinedReceipt']]){
   const r=await measure(label,lease.check(id,mode));
   const event=r.logs.map(x=>{try{return lease.interface.parseLog(x)}catch{return null}}).find(x=>x?.name==='Checked');
   assert(event,'Missing proof of equivalent verification');eq(event.args[1],fee+(mode===0?0n:E.parseEther('1')));
  }
  await measure('close',lease.close(id));eq(await receipt.depositor(id),Z);eq(await receipt.paid(id),0n);
  report.measurements[variant]=result;
 }
 const p=report.measurements.packed,r=report.measurements.remote;
 report.deltaRemoteMinusPacked=Object.fromEntries(Object.keys(p).map(k=>[k,(BigInt(r[k].gas)-BigInt(p[k].gas)).toString()]));
 report.lifecycle={};for(const n of [0,1,4,16])for(const mode of ['coldIdentity','warmEscrowSeparateIdentity','combinedReceipt']){
  const total=x=>BigInt(x.open.gas)+BigInt(n)*BigInt(x[mode].gas)+BigInt(x.close.gas);
  report.lifecycle[n+'_'+mode]={packed:total(p).toString(),remote:total(r).toString(),delta:(total(r)-total(p)).toString()};
 }

 // Actual native pool inputs, verified on Ethereum and read again from the pinned fork.
 const probe=await deploy('LeaseAccountantCompileProbe',signer,[owner,owner,A.locker,owner,0n]);
 const router=new E.Contract('0xa4a533025fef8d3446e7cb8a434824e1ee865b00',[
  'function price_oracle(address,address) view returns(uint256)','function routeLength(address,address) view returns(uint256)'
 ],P);
 const cases=[
  ['fxn-sdfxn',pairs['fxn-sdfxn'][1],2,0],
  ['fxn-cvxfxn',pairs['fxn-cvxfxn'][1],2,0],
  ['eth-fxn','0xc15f285679a1ef2d25f53d4cbd0265e1d02f2a92',3,1],
  ['gho-fxusd',pairs['gho-fxusd'][1],1,0],
  ['usdc-fxusd',pairs['usdc-fxusd'][1],1,0]
 ];
 report.valuation=[];
 for(const [name,pool,kind,index] of cases){
  const [gauge,asset]=pairs[name];
  const g=new E.Contract(gauge,GAUGE,P);
  eq(await g.stakingToken(),asset);
  eq(await new E.Contract(asset,ERC,P).decimals(),18n);
  const c=new E.Contract(pool,['function coins(uint256) view returns(address)','function token() view returns(address)',
   'function get_virtual_price() view returns(uint256)',
   'function calc_withdraw_one_coin(uint256,int128) view returns(uint256)',
   'function calc_withdraw_one_coin(uint256,uint256) view returns(uint256)'],P);
  if(kind===3)eq(await c.token(),asset);else eq(pool,asset);
  if(kind!==1)eq(await c.coins(index),A.fxn);
  const cfg=await tx('valuation configure '+name,probe.configurePool(gauge,[pool,kind,index]));
  eq(await probe.collateralValue(gauge,0n),0n);
  const entry={name,gauge,asset,pool,kind,index,configureTx:cfg.hash,zeroPrincipal:0};
  if(kind===1){
   entry.virtualPrice=await c.get_virtual_price();
   entry.routeLength=await router.routeLength(A.fxn,A.usdc);
   if(entry.routeLength===0n){
    try{await probe.collateralValue(gauge,E.parseEther('1'));assert.fail('Absent oracle route unexpectedly returned a valuation')}
    catch(e){assert(e.code==='CALL_EXCEPTION','Expected actual native oracle revert: '+safeErr(e));entry.revertData=e.data;}
    entry.status='BLOCKED_ROUTE_CONFIGURATION';report.valuation.push(entry);record('valuation check',entry);continue;
   }
   entry.fxnUsd=await router.price_oracle(A.fxn,A.usdc);
   assert(entry.fxnUsd>0n);
  }else{
   entry.quote=await c[kind===2?'calc_withdraw_one_coin(uint256,int128)':'calc_withdraw_one_coin(uint256,uint256)'](E.parseEther('1'),index);
   assert(entry.quote>0n);
  }
  entry.checks=[];
  for(const lp of [E.parseEther('1'),E.parseEther('3'),E.parseEther('0.125')]){
   const expected=kind===1?lp*entry.virtualPrice/entry.fxnUsd:lp*entry.quote/E.parseEther('1');
   const actual=await probe.collateralValue(gauge,lp);eq(actual,expected);
   entry.checks.push({lp,actual,expected});
  }
  entry.status='PASS';report.valuation.push(entry);record('valuation check',entry);
 }

 // Prepayment policy only: synthetic rate records and receipts, real read-only gauge snapshots.
 const W=604800n,U=10n**18n,R=1000000000000n;
 const min=(a,b)=>a<b?a:b;
 const [pg,pa]=pairs['fxn-sdfxn'];
 const setTime=async t=>{await verifyFork();await rpc('evm_setNextBlockTimestamp',[Number(t)]);};
 const atBlock=async r=>BigInt((await P.getBlock(r.blockNumber)).timestamp);
 const rent=(a,rate,seconds,fee)=>((a*rate*seconds/U)*fee*3n)/(5n*U);
 report.prepayment=[];
 for(const [name,nextRate,bps,topup,expiry] of [
  ['rate-drop-70',R/2n,7000,false,false],
  ['rate-rise-70',R*3n/2n,7000,false,false],
  ['future-topup-70',R/2n,7000,true,false],
  ['rate-drop-100',R/2n,10000,false,false],
  ['ordinary-expiry',R/2n,7000,false,true]
 ]){
  const receipts=await deploy('LeasePrepayReceipt',signer);
  const p=await deploy('LeaseAccountantCompileProbe',signer,[owner,owner,A.locker,await receipts.getAddress(),0n]);
  await tx('prepayment configure '+name,p.configurePool(pg,[pa,2,0]));
  const e=BigInt((await P.getBlock('latest')).timestamp)/W+1n;
  await setTime(e*W+100n);
  await tx('prepayment opening rate '+name,p.recordRates(e,[pg],[R]));
  const pricing=[pg,owner,expiry?2:4,100,2000,5000,100n*U,0,1000n*U,1000n*U,U,0,3n*U];
  const opened=await tx('prepayment open '+name,p.open(owner,pricing));
  const t=(await p.openLease(1n)).terms;
  const start=t.start,end=t.end,next=(e+1n)*W;
  eq(start,await atBlock(opened));eq(t.customer,owner);
  const currentNominal=rent(t.chargeable,R,next-start,t.fee);
  const nextNominal=rent(t.chargeable,R,W,t.fee);
  let paid=currentNominal+nextNominal,additional=0n;
  await tx('prepayment initial receipt '+name,receipts.set(1n,owner,paid));
  eq(await p.unearned(1n,start,end),paid);
  await setTime(next+100n);
  await tx('prepayment next epoch rate '+name,p.recordRates(e+1n,[pg],[nextRate]));
  if(topup){
   await setTime(next+W/4n);
   additional=rent(t.chargeable,nextRate,W/2n,t.fee);
   const pay=await tx('prepayment topup '+name,p.beforePayment(1n,additional));
   const ts=await atBlock(pay);
   const elapsed=currentNominal+rent(t.chargeable,nextRate,ts-next,t.fee);
   eq((await p.openLease(1n)).rent,elapsed);
   paid+=additional;
   await tx('prepayment topup receipt '+name,receipts.set(1n,owner,paid));
   eq(await p.unearned(1n,ts,end),nextNominal*(next+W-ts)/W+additional);
  }
  if(!expiry){
   await setTime(next+W/3n);
   await tx('prepayment reconcile '+name,p.reconcile([1n]));
   const target=next+W/2n;
   eq(await p.unearned(1n,target,end),nextNominal/2n+additional);
   await setTime(target);
  }else await setTime(next+W);
  const closed=await tx('prepayment close '+name,p.closeLease(1n,owner,bps));
  const ts=await atBlock(closed),elapsed=expiry?W:ts-next;
  const accrued=currentNominal+rent(t.chargeable,nextRate,elapsed,t.fee);
  const credit=paid>accrued?paid-accrued:0n;
  const unused=expiry?0n:min(credit,nextNominal*(W-elapsed)/W+additional);
  const expectedRefund=credit-unused+unused*BigInt(bps)/10000n;
  const a=await p.assetDisposition(1n);
  eq(a.refundFXN,expectedRefund);eq(a.retainedFXN,paid-expectedRefund);eq(a.returnLP,10n**24n);
  eq(a.ready,true);eq(await p.leaseOf(pg,owner),0n);eq(await p.reserved(pg),0n);
  eq(await p.unearned(1n,start,end),0n);
  await tx('prepayment collected '+name,p.collected(1n));
  const result={name,start,closedAt:ts,end,paid,accrued,unused,ordinaryCredit:credit-unused,refund:a.refundFXN,expectedRefund,retained:a.retainedFXN,openGas:opened.gasUsed,closeGas:closed.gasUsed,openTx:opened.hash,closeTx:closed.hash,status:'PASS'};
  report.prepayment.push(result);record('prepayment check',result);
 }
 fs.writeFileSync(process.env.RUNNER_TEMP+'/sdfxn-lease-gas.json',json(report));record('LEASE_GAS_RESULT',report);
}


async function splitterComponent() {
 const report={scope:'Exact FXNBoostFeeSplitter; real FXN and WETH on isolated Ethereum fork; no vault, Convex, or live action. Not integrated Escrow/T20 qualification.', source:MERCHANT_COMPILE_REF, compilerInput:MERCHANT_COMPILE_HASHES, commit:process.env.GITHUB_SHA, block:Number(process.env.FORK_BLOCK), actions:[]};
 const dst=process.env.RUNNER_TEMP+'/sdfxn-splitter-component.json', save=()=>fs.writeFileSync(dst,json(report));
 report.status='running';save();
 try {
  report.stage='check exact fork pin'; await verifyFork();build=out();
  report.blockHash=(await P.getBlock(report.block)).hash;
  eq(report.blockHash,process.env.FORK_HASH);
  eq(report.blockHash,'0x115e0ab0a794b518f815dba91b4a11c82c9bd3408c187cbb8e93900ac6571ba6');
  const actor=await P.getSigner(0), caller=await P.getSigner(1), callerAddress=await caller.getAddress();
  const cy='0x47623c62f281807d615eeb4a2ceee9d97f9d3c49', sd=A.safe, donor='0xabc6a4e345801cb5f57629e79cd5eb2e9e514e98';
  const wethAddress='0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', assetABI=[...ERC,'function allowance(address,address) view returns(uint256)'];
  const fxn=new E.Contract(A.fxn,assetABI,P), weth=new E.Contract(wethAddress,[...assetABI,'function deposit() payable'],caller);
  for(const addr of [cy,sd,A.fxn,wethAddress]) assert.notEqual(await P.getCode(addr),'0x','expected real Ethereum contract '+addr);
  const art=artifact('FXNBoostFeeSplitter'), abi=art.abi.filter(x=>x.type==='function').map(x=>x.name).sort();
  eq(json(abi),json(['curveYieldSafe','distribute','owner','setStakeDaoBps','stakeDaoBps','stakeDaoSafe'].sort()));
  const factory=new E.ContractFactory(art.abi,'0x'+art.evm.bytecode.object,actor);
  for(const args of [[Z,sd,cy],[cy,Z,cy],[cy,sd,Z],[cy,sd,sd]]){
   report.stage='reject invalid constructor';
   await assert.rejects(()=>factory.deploy(...args),e=>e.code==='CALL_EXCEPTION');report.actions.push({label:report.stage,args,status:'rejected before broadcast'});save();
  }
  report.stage='deploy exact fee splitter';
  const split=await factory.deploy(cy,sd,cy);
  const deployed=await split.deploymentTransaction().wait();eq(deployed.status,1);
  const addr=await split.getAddress(), runtime=await P.getCode(addr);
  report.deployed={addr,hash:deployed.hash,block:deployed.blockNumber,codeHash:E.keccak256(runtime),runtimeBytes:(runtime.length-2)/2};
  eq(await split.owner(),cy);eq(await split.stakeDaoSafe(),sd);eq(await split.curveYieldSafe(),cy);eq(await split.stakeDaoBps(),8000n);
  const snapshot=async()=>{
   const result={bps:await split.stakeDaoBps(),assets:{}};
   for(const t of [fxn,weth]) {
    const key=await t.getAddress();
    result.assets[key]={split:await t.balanceOf(addr),sd:await t.balanceOf(sd),cy:await t.balanceOf(cy),caller:await t.balanceOf(callerAddress),donor:await t.balanceOf(donor),supply:await t.totalSupply()};
   }
   return result;
  };
  const step=async(label,expected,send,assertions)=>{
    report.stage=label;const entry={label,expected,pre:await snapshot(),status:'pending'};report.actions.push(entry);save();
    const t=await send();entry.hash=t.hash;save();const r=await t.wait();
    entry.receipt={hash:r.hash,block:r.blockNumber,blockHash:r.blockHash,gas:r.gasUsed,status:r.status,logs:r.logs.map(x=>({address:x.address,data:x.data,topics:x.topics}))};
    entry.post=await snapshot();save();eq(r.status,1);assertions(entry.pre,entry.post,r);entry.status='pass';save();
  };
  const reject=async(label,action)=>{
    report.stage=label;const pre=await snapshot();await assert.rejects(action,e=>e.code==='CALL_EXCEPTION');const post=await snapshot();eq(json(pre),json(post));report.actions.push({label,pre,post,status:'rejected preflight; no broadcast'});save();
  };
  const fk=await fxn.getAddress(),wk=await weth.getAddress();
  const donorSigner=await imp(donor);
  try {await step('Fund test account from real fork FXN',{fxn:70n},()=>fxn.connect(donorSigner).transfer(callerAddress,70n),(a,b)=>{
    eq(b.assets[fk].caller-a.assets[fk].caller,70n);eq(a.assets[fk].donor-b.assets[fk].donor,70n);eq(a.assets[fk].supply,b.assets[fk].supply);eq(json(a.assets[wk]),json(b.assets[wk]));
  });} finally {await rpc('anvil_stopImpersonatingAccount',[donor]);}
  await step('Wrap native fork ETH into real WETH',{weth:60n},()=>weth.deposit({value:60n}),(a,b)=>{eq(b.assets[wk].caller-a.assets[wk].caller,60n);eq(b.assets[wk].supply-a.assets[wk].supply,60n);eq(json(a.assets[fk]),json(b.assets[fk]));});
  const owner=await imp(cy);
  try {
   const ownerSplit=split.connect(owner);
   await reject('Unprivileged caller cannot change ratio',()=>split.connect(caller).setStakeDaoBps.staticCall(7500));
   await reject('Owner cannot set ratio over 100%',()=>ownerSplit.setStakeDaoBps.staticCall(10001));
   const change=async (ratio)=>step('Authorized ratio '+ratio,{ratio},()=>ownerSplit.setStakeDaoBps(ratio),(a,b,r)=>{
    eq(b.bps,BigInt(ratio));eq(json(a.assets),json(b.assets));
    const e=r.logs.filter(x=>x.address.toLowerCase()===addr.toLowerCase()).map(x=>split.interface.parseLog(x)).find(x=>x?.name==='SplitRatioSet');assert(e);eq(e.args.stakeDaoBps,BigInt(ratio));
   });
   const fund=async(t,k,n)=>step('Transfer fixture inventory '+k,{raw:n},()=>t.connect(caller).transfer(addr,n),(a,b)=>{
    eq(b.assets[k].split-a.assets[k].split,n);eq(a.assets[k].caller-b.assets[k].caller,n);
    eq(a.assets[k].sd,b.assets[k].sd);eq(a.assets[k].cy,b.assets[k].cy);eq(a.assets[k].supply,b.assets[k].supply);
   });
   const dist=async(k,n,bps)=>{const l=n*BigInt(bps)/10000n, r=n-l;await step('Permissionless in-kind split '+k,{raw:n,sd:l,cy:r,ratio:bps},()=>split.connect(caller).distribute(k),(a,b,receipt)=>{
    eq(a.assets[k].split,n);eq(b.assets[k].split,0n);eq(b.assets[k].sd-a.assets[k].sd,l);eq(b.assets[k].cy-a.assets[k].cy,r);eq(a.assets[k].donor,b.assets[k].donor);eq(a.assets[k].caller,b.assets[k].caller);eq(b.assets[k].supply,a.assets[k].supply);
    const other=k===fk?wk:fk;eq(json(a.assets[other]),json(b.assets[other]));eq(a.bps,b.bps);
    const events=receipt.logs.filter(x=>x.address.toLowerCase()===addr.toLowerCase()).map(x=>split.interface.parseLog(x)).filter(x=>x?.name==='Distributed');
    if(n===0n)eq(events.length,0);else {eq(events.length,1);eq(events[0].args.token,k);eq(events[0].args.toStakeDao,l);eq(events[0].args.toCurveYield,r);}
   });};
   await fund(fxn,fk,11n);await fund(weth,wk,13n);await dist(fk,11n,8000);await dist(wk,13n,8000);
   await fund(fxn,fk,1n);await dist(fk,1n,8000);await dist(fk,0n,8000);
   await change(0);await fund(weth,wk,5n);await dist(wk,5n,0);
   await change(10000);await fund(fxn,fk,7n);await dist(fk,7n,10000);
   await change(3333);await fund(fxn,fk,17n);await fund(weth,wk,19n);await dist(wk,19n,3333);await dist(fk,17n,3333);
  } finally {await rpc('anvil_stopImpersonatingAccount',[cy]);}
  report.status='pass';report.stage='complete';save();record('splitter component complete',{actions:report.actions.length,addr});
 }catch(e){report.status='failed';report.error={short:safeErr(e),code:e.code||null};save();throw e}
}
(process.argv[2]==='splitter-component'?splitterComponent():process.argv[2]==='setup'?setup():process.argv[2]==='funded-component'?setup(true):process.argv[2]==='funded-custody'?setup(true,true):process.argv[2]==='serve'?gateway():process.argv[2]==='compile-lease'?compileLease():process.argv[2]==='compile-merchant'?compileLease(true):process.argv[2]==='compile-merchant-component'?compileLease(true,true):process.argv[2]==='merchant-component'?sampledAccounting():process.argv[2]==='holder-component'?holderComponent():process.argv[2]==='lease-gas'?leaseGas():Promise.reject(Error('Unknown mode'))).catch(e=>{console.error(safeErr(e));process.exitCode=1});
