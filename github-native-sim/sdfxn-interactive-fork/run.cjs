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
async function setup(){
 await verifyFork();build=out();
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
(process.argv[2]==='setup'?setup():process.argv[2]==='serve'?gateway():Promise.reject(Error('Unknown mode'))).catch(e=>{console.error(safeErr(e));process.exitCode=1});
