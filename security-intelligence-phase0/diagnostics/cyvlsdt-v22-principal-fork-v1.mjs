import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JsonRpcProvider, JsonRpcSigner, ContractFactory, Contract, getCreateAddress, parseEther, keccak256, ZeroAddress } from 'ethers';

const pin=26599198, blockHash='0x115e0ab0a794b518f815dba91b4a11c82c9bd3408c187cbb8e93900ac6571ba6';
const live={sdt:'0x73968b9a57c6e53d41345fd57a6e6ae27d6cdb2f',usdc:'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',vl:'0x94818a7baa7e9f5dc62ce4da1b52ef9a760b80b8',boost:'0xab05ca46d1c78cabb051effe35099714cad2adda',market:'0xbc38d256e559fed3fa95a6cdc633c667283fb6b8',router:'0x0f542fa75c871eb1b93ef881b73e46acf733392f',distSdt:'0x6d57d34259f6dc31c9a241c199822861940d38f9',distUsdc:'0xca94395469a88e9cac0d5e5e308910e298270d30',omni:'0xa4a533025fef8d3446e7cb8a434824e1ee865b00'};
const p=new JsonRpcProvider('http://127.0.0.1:8545',{name:'isolated-ethereum-fork',chainId:31337},{staticNetwork:true,cacheTimeout:-1});
const report={schema:'cyvlsdt-v22-rehearsal-v1',scope:'Pinned Ethereum fork: real native deposit and V22 staking and vault principal exits; no funded reward-distributor, swap or fleet coverage',pin,blockHash,archiveSourceSha256:'9866152b297a61b64a8fde4298bd47fe95754322cc42e9d4b5f2bcc8eb19b394',upstreams:[],transactions:[],status:'in_progress'};
const dump=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?v.toString():v,2);
function save(){const f='out/fork-receipt.json';fs.writeFileSync(f+'.tmp',dump(report)+'\n');fs.renameSync(f+'.tmp',f);}
save();
const compiled=JSON.parse(fs.readFileSync('build/standard-output.json'));
const art=name=>{const matched=Object.values(compiled.contracts??{}).filter(x=>Object.hasOwn(x,name));assert.equal(matched.length,1,name);return matched[0][name];};
const tokenAbi=['function balanceOf(address) view returns (uint256)','function allowance(address,address) view returns(uint256)','function transfer(address,uint256) returns(bool)','function approve(address,uint256) returns(bool)'];
const sdt=new Contract(live.sdt,tokenAbi,p),vl=new Contract(live.vl,['function balanceOf(address) view returns(uint256)','function SDT() view returns(address)'],p);
const ctx={};
const rc=r=>({status:r.status,hash:r.hash,block:r.blockNumber,blockHash:r.blockHash,gasUsed:r.gasUsed});
async function snapshot(){
 const keys=['owner','user','locker','staking','vault','strategy'];
 const addresses=keys.map(k=>ctx[k]).filter(Boolean);
 const s=await Promise.all(addresses.map(a=>sdt.balanceOf(a)));
 const y=ctx.token?await Promise.all(addresses.map(a=>ctx.token.balanceOf(a))):[];
 return {addresses, sdt:s, cyvlSdt:y,vl:ctx.locker?await vl.balanceOf(ctx.locker):null,
   receiptSupply:ctx.token?await ctx.token.totalSupply():null,
   stakingPrincipal:ctx.stakingContract?await ctx.stakingContract.totalActiveStake():null,
   vaultShares:ctx.vaultContract?await ctx.vaultContract.totalSupply():null,
   vaultAssets:ctx.vaultContract?await ctx.vaultContract.totalAssets():null};
}
async function step(label,expected,send,check){
 const x={label,expected,status:'started',before:await snapshot()};report.transactions.push(x);save();
 try{
  const tx=await send();x.hash=tx.hash;save();
  const r=await tx.wait(1,8000);x.receipt=rc(r);x.after=await snapshot();
  assert.equal(r.status,1);await check(x.before,x.after);x.status='passed';save();return r;
 }catch(e){x.status='failed';x.error={code:e.code??null,data:e.data??e.info?.error?.data??null,message:(e.shortMessage??e.message).slice(0,250)};try{x.after=await snapshot();}catch{}save();throw e;}
}
let owner,user;
async function deploy(name,args=[]){
 const a=art(name), factory=new ContractFactory(a.abi,'0x'+a.evm.bytecode.object,owner);
 let c;await step('deploy '+name,'creation receipt and nonempty code',async()=>{c=await factory.deploy(...args,{gasLimit:12_000_000n});return c.deploymentTransaction();},async()=>assert.notEqual(await p.getCode(await c.getAddress()),'0x'));
 return c;
}
async function main(){
 assert.equal(await p.send('eth_chainId',[]),'0x7a69');
 assert.equal((await p.getBlock(pin)).hash,blockHash);
 const nfo=await p.send('anvil_nodeInfo',[]);assert.ok(nfo.forkConfig??nfo.fork_config,'not an Anvil fork');
 [owner,user]=await Promise.all([p.getSigner(0),p.getSigner(1)]);
 [ctx.owner,ctx.user]=await Promise.all([owner.getAddress(),user.getAddress()]);
 assert.equal((await vl.SDT()).toLowerCase(),live.sdt);
 const da=['function REWARD_TOKEN() view returns(address)'];
 assert.equal((await new Contract(live.distSdt,da,p).REWARD_TOKEN()).toLowerCase(),live.sdt);
 assert.equal((await new Contract(live.distUsdc,da,p).REWARD_TOKEN()).toLowerCase(),live.usdc);
 for(const [role,address] of Object.entries(live)){const b=await p.getCode(address,pin);assert.notEqual(b,'0x',role);report.upstreams.push({role,address,codeHash:keccak256(b)});}save();
 const token=await deploy('CurveYieldVlSDTToken',[ctx.owner]);ctx.token=token;
 const li=await deploy('CurveYieldVlSDTLocker');
 const init=li.interface.encodeFunctionData('initialize',[ctx.owner,live.sdt,live.vl,live.boost,live.router,live.distUsdc,live.distSdt,live.market,token.target]);
 const prox=await deploy('ERC1967Proxy',[li.target,init]);ctx.locker=prox.target;
 const locker=new Contract(prox.target,li.interface,owner);
 const st=await deploy('CurveYieldvlSDTStaking',[ctx.owner,ctx.owner,token.target]);ctx.staking=st.target;ctx.stakingContract=st;
 const merchant=await deploy('CurveYieldVlSDTBoostMerchant',[ctx.owner,locker.target,live.market]);
 await step('set token Locker','proxy is the token minter',()=>token.setLocker(locker.target),async()=>assert.equal(await token.locker(),locker.target));
 await step('configure real Locker','staking and merchant bindings',()=>locker.configureAddresses(st.target,merchant.target,live.market,false,ZeroAddress),async()=>assert.equal(await locker.owner(),ctx.owner));
 const ownerNonce=await p.getTransactionCount(ctx.owner,'pending');
 const predicted=getCreateAddress({from:ctx.owner,nonce:ownerNonce+1});
 const strat=await deploy('CurveYieldRevenueStrategyV8',[ctx.owner,predicted,token.target,st.target,live.omni,0,0]);
 ctx.strategy=strat.target;
 const vault=await deploy('CurveYieldVaultV9cyvlSDT',[strat.target,'Fork cyvlSDT','fcyvlSDT',ctx.owner,ctx.owner]);
 ctx.vault=vault.target;ctx.vaultContract=vault;assert.equal(vault.target,predicted);
 const amount=parseEther('1');
 await p.send('anvil_impersonateAccount',[live.vl]);
 try{
  await p.send('anvil_setBalance',[live.vl,'0x56bc75e2d63100000']);
  await step('fund local user on isolated fork','transfer exactly 1 real SDT in local state',()=>sdt.connect(new JsonRpcSigner(p,live.vl)).transfer(ctx.user,amount),async(x,y)=>assert.equal(y.sdt[1]-x.sdt[1],amount));
 }finally{await p.send('anvil_stopImpersonatingAccount',[live.vl]);}
 await step('approve Locker for SDT','exact allowance',()=>sdt.connect(user).approve(locker.target,amount),async()=>assert.equal(await sdt.allowance(ctx.user,locker.target),amount));
 await step('deposit real SDT via V22 Locker','consume 1 SDT, mint 1 receipt, and increase Locker native vlSDT balance by 1',
   ()=>locker.connect(user).deposit(amount,ctx.user),async(x,y)=>{assert.equal(x.sdt[1]-y.sdt[1],amount);assert.equal(y.cyvlSdt[1]-x.cyvlSdt[1],amount);assert.equal(y.vl-x.vl,amount);});
 await step('approve Vault for cyvlSDT','exact allowance',()=>token.connect(user).approve(vault.target,amount),async()=>assert.equal(await token.allowance(ctx.user,vault.target),amount));
 await step('deposit receipt into V22 Vault','1 share and 1 cyvlSDT of Strategy principal',()=>vault.connect(user)['deposit(uint256,address)'](amount,ctx.user),async(_,y)=>{assert.equal(y.vaultShares,amount);assert.equal(y.vaultAssets,amount);assert.equal(y.stakingPrincipal,amount);});
 await step('redeem full V22 Vault position','return 1 cyvlSDT; shares and Strategy principal both zero',()=>vault.connect(user).redeem(amount,ctx.user,ctx.user),async(_,y)=>{assert.equal(y.vaultShares,0n);assert.equal(y.vaultAssets,0n);assert.equal(y.stakingPrincipal,0n);assert.equal(y.cyvlSdt[1],amount);});
 report.status='passed';save();
}
main().catch(e=>{report.status='failed';report.error={code:e.code??null,message:(e.shortMessage??e.message).slice(0,350)};save();console.error(report.error);process.exitCode=1;}).finally(()=>p.destroy());
