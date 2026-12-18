// Bounded, localhost-only Ethereum-fork gas comparison for the pinned SDTETH pair.
// Adapted to the existing BoostHub Ethereum Anvil job's pinned-source/receipt pattern.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { ethers } = require(process.env.ETHERS_PATH);
const solc = require(process.env.SOLC_PATH);
const [root, output] = process.argv.slice(2);
const rpc = 'http://127.0.0.1:8545';
const request = new ethers.FetchRequest(rpc); request.timeout=60000;
const provider = new ethers.JsonRpcProvider(request, 1, { staticNetwork: true, cacheTimeout: -1 });
provider.pollingInterval = 50;
const SDT = '0x73968b9a57c6E53d41345FD57a6E6ae27d6CDB2F';
const LP = '0xA19bf6fBf05624282cb6ed498f4761f22e084Edd';
const YEARN = '0x0df3604071c080edd761c4bb19e5dc909df5c8f2';
const GUARD = '0xab989d9daa0279e123d453204545be556f2d3072';
const U = ethers.parseEther;
const abiToken = ['function balanceOf(address) view returns(uint256)','function approve(address,uint256) returns(bool)','function transfer(address,uint256) returns(bool)','function owner() view returns(address)','function mint(address,uint256)'];
const abiYearn = [...abiToken,'function totalAssets() view returns(uint256)','function pricePerShare() view returns(uint256)'];
const abiCurve = [...abiToken,'function add_liquidity(uint256[2],uint256) returns(uint256)'];
const json = x => JSON.stringify(x, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2);
const report = { status:'INCOMPLETE', sourceCommit:process.env.SOURCE_COMMIT, runnerCommit:process.env.GITHUB_SHA, forkBlock:process.env.FORK_BLOCK, forkHash:process.env.FORK_HASH, compiler:solc.version(), variants:{}, comparison:[] };
const save = () => fs.writeFileSync(output, json(report)+'\n');
function compile(label) {
  const dir=path.join(root,label), deps=JSON.parse(fs.readFileSync(path.join(root,'verified-dependencies.json'),'utf8'));
  const sources={...deps};
  for(const name of ['CurveYieldVaultSDTETH.sol','StrategyCurveSDTYearnRebindable.sol','interfaces/IStrategyBoostHubV1.sol']) {
    const key='contracts/'+name; if(fs.existsSync(path.join(dir,key))) sources[key]={content:fs.readFileSync(path.join(dir,key),'utf8')};
  }
  const settings=JSON.parse(fs.readFileSync(path.join(dir,'compiler-settings_v1.json'),'utf8')).settings;
  settings.outputSelection={'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}};
  const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings})));
  const errors=(result.errors||[]).filter(e=>e.severity==='error');
  if(errors.length) throw Error(label+' compiler errors: '+errors.map(e=>e.formattedMessage).join('\n'));
  const take=(name)=>result.contracts['contracts/'+name+'.sol'][name];
  const vault=take('CurveYieldVaultSDTETH'),strategy=take('StrategyCurveSDTYearnRebindable');
  const sizes={};for(const [name,a] of Object.entries({vault,strategy})) sizes[name]={creation:a.evm.bytecode.object.length/2,runtime:a.evm.deployedBytecode.object.length/2};
  return {vault,strategy,sizes};
}
async function main(){
  assert.equal(await provider.send('eth_chainId',[]),'0x1');
  const pinned=await provider.send('eth_getBlockByNumber',[ethers.toQuantity(BigInt(report.forkBlock)),false]);
  assert.equal(pinned.hash.toLowerCase(),report.forkHash.toLowerCase());
  for(const addr of [SDT,LP,YEARN,GUARD]) assert.notEqual(await provider.getCode(addr),'0x',addr+' missing on fork');
  const mode=JSON.parse(fs.readFileSync(path.join(path.dirname(output),'request.json'),'utf8')).purpose;
  const red=mode.startsWith('RED:'); const router=mode.startsWith('ROUTER:');
  const builds={baseline:compile(red?'candidate':'baseline'),candidate:compile('candidate')};
  if(mode.startsWith('EXPORT-V11:')) { const a=builds.baseline; report.sizes=a.sizes; report.status='PASS'; report.mode='exact compiler artifact export only'; fs.writeFileSync(path.join(path.dirname(output),'sdteth-v11-compiler-artifacts.json'),json({sourceCommit:report.sourceCommit,compiler:report.compiler,sizes:a.sizes,vault:a.vault,strategy:a.strategy})+'\n'); save(); return; }
  // Both variants use the direct v11 constructor and unchanged Yearn strategy for the reward comparison.
  report.sizes={baseline:builds.baseline.sizes,candidate:builds.candidate.sizes};console.log('SDT_SIZE',JSON.stringify(report.sizes));save();
  const accounts=await Promise.all(Array.from({length:7},(_,i)=>provider.getSigner(i)));
  const [owner,admin,a,b,c,d,fixture]=accounts;
  const [O,A,X,Y,Z,W,F]=await Promise.all(accounts.map(s=>s.getAddress()));
  const token=new ethers.Contract(SDT,abiToken,provider), yearn=new ethers.Contract(YEARN,abiYearn,provider), pool=new ethers.Contract(LP,abiCurve,provider);
  const guard=new ethers.Contract(GUARD,['function quoteDeposit(address,uint8,uint256,uint16) view returns(uint256,uint256)'],provider);
  // Fund only local fork test actors using the actual token's authorized mint API.
  const minter=await token.owner(); assert.notEqual(minter,ethers.ZeroAddress,'SDT owner unavailable');
  await provider.send('anvil_setBalance',[minter,ethers.toQuantity(U('100'))]);
  await provider.send('anvil_impersonateAccount',[minter]);
  const mintSigner=new ethers.JsonRpcSigner(provider,minter);
  for(const [actor,amount] of [[X,U('200')],[Y,U('200')],[Z,U('5')],[F,U('20000')]]) {
    const before=await token.balanceOf(actor);
    await (await token.connect(mintSigner).mint(actor,amount,{gasLimit:500000})).wait(1,90000);
    assert.equal(await token.balanceOf(actor),before+amount);
  }
  await provider.send('anvil_stopImpersonatingAccount',[minter]);
  const startTs=Number((await provider.getBlock('latest')).timestamp);
  let snapshot=await provider.send('evm_snapshot',[]);
  for(const label of ['baseline','candidate']) {
    if(label==='candidate') assert.equal(await provider.send('evm_revert',[snapshot]),true,'fork snapshot restore');
    const artifacts=builds[label];
    const rows=[], checks={}; report.variants[label]={rows,checks,errors:[]};save();
    let ts=startTs;
    const next=async()=>provider.send('evm_setNextBlockTimestamp',[++ts]);
    async function tx(key,signature,sender,to,data,value=0n){
      try {
        await next();
        console.log(label,key,'sending');
        const hash=await sender.sendUncheckedTransaction({to,data,value,gasLimit:15000000n});
        console.log(label,key,'submitted',hash);
        let receipt; for(let i=0;i<90&&!receipt;i++){receipt=await provider.getTransactionReceipt(hash); if(!receipt) await new Promise(resolve=>setTimeout(resolve,1000));} assert(receipt,'Receipt timeout: '+hash); assert.equal(receipt.status,1);
        const row={key,signature,gas:receipt.gasUsed.toString(),hash:receipt.hash,status:'PASS'};
        rows.push(row);console.log(label,key,row.gas,receipt.hash);save();return receipt;
      }catch(e){const row={key,signature,status:'FAIL',error:String(e.shortMessage||e.message||e),gas:e.receipt?.gasUsed?.toString()||null};rows.push(row);report.variants[label].errors.push(row);console.error(label,key,row.error);save();throw e;}
    }
    async function raw(sender,to,data){await next();return (await sender.sendTransaction({to,data,gasLimit:15000000n})).wait(1,90000);}
    async function deploy(key,artifact,args){const f=new ethers.ContractFactory(artifact.abi,'0x'+artifact.evm.bytecode.object,owner);const req=await f.getDeployTransaction(...args);const rc=await tx(key,'constructor',owner,null,req.data);assert(rc.contractAddress);return rc.contractAddress;}
    try{
      let clone,strat;
      {
        const nonce=await provider.getTransactionCount(O,'pending');
        const predicted=ethers.getCreateAddress({from:O,nonce:nonce+1});
        strat=await deploy('deploy.strategy',artifacts.strategy,[predicted,YEARN,GUARD,O]);
        clone=await deploy('deploy.wrapper',artifacts.vault,[strat,'CurveYieldVaultSDT-ETH','cySDT-ETH',50,A,O]);
        assert.equal(clone.toLowerCase(),predicted.toLowerCase(),'direct vault address');
      }
      const v=new ethers.Contract(clone,artifacts.vault.abi,provider), s=new ethers.Contract(strat,artifacts.strategy.abi,provider);
      const call=async(key,sig,sender,args=[])=>{
        const receipt=await tx(key,sig,sender,clone,v.interface.encodeFunctionData(sig,args));
        if(router&&/^(deposit|withdraw|emergencyWithdraw|exit\.)/.test(key)) {
          checks['settlement:'+key]=receipt.logs.filter(l=>l.address.toLowerCase()===strat.toLowerCase()).map(l=>{
            try {const parsed=s.interface.parseLog(l);return parsed?[parsed.name,...parsed.args.map(String)]:null;}catch{return null;}
          }).filter(x=>x&&['Invested','Withdrawn'].includes(x[0]));
          save();
        }
        return receipt;
      };
      const sendToken=(signer,contract,sig,args)=>raw(signer,contract.target,contract.interface.encodeFunctionData(sig,args));
      async function mark(key){const values=await Promise.all([v.totalSupply(),v.balance(),v.rewardReserve(),v.rewardPerShare(),s.highWatermarkPPS(),yearn.balanceOf(strat),token.balanceOf(strat),pool.balanceOf(strat),token.balanceOf(clone),token.balanceOf(A),yearn.balanceOf(A),...([X,Y,Z,W].flatMap(i=>[v.balanceOf(i),v.claimable(i),token.balanceOf(i)]))]);checks[key]=values.map(String);save();}
      assert.equal((await v.strategy()).toLowerCase(),strat.toLowerCase());assert.equal((await s.vault()).toLowerCase(),clone.toLowerCase());
      ts=startTs+100;
      for(const signer of [a,b,c]) await sendToken(signer,token,'approve',[clone,ethers.MaxUint256]);
      await sendToken(fixture,token,'approve',[LP,ethers.MaxUint256]);
      await call('setDepositFeeBps','setDepositFeeBps(uint256)',owner,[100]);
      await call('setDistributionBps.initial','setDistributionBps(uint256)',owner,[4000]);
      await call('deposit.first','deposit(uint256)',a,[U('20')]);
      await call('deposit.second','deposit(uint256)',b,[U('10')]);
      await call('setDepositFeeBps.zero','setDepositFeeBps(uint256)',owner,[0]);
      await call('deposit.zeroFee','deposit(uint256)',a,[U('1')]);
      await call('setDepositFeeBps.restore','setDepositFeeBps(uint256)',owner,[100]);
      await call('depositAll','depositAll()',c);
      await mark('after_deposits');
      await sendToken(fixture,token,'transfer',[clone,U('1')]);
      await call('harvest.donation','harvestYield()',a);
      assert((await v.claimable(X))>0n,'donation not allocated');
      const dueA=await v.claimable(X), dueB=await v.claimable(Y);
      await call('approve','approve(address,uint256)',a,[Y,U('2')]);
      await call('transfer.fresh','transfer(address,uint256)',a,[W,U('0.5')]);
      if(label==='candidate'&&!router) {
        assert.equal(await v.claimable(W),0n,'SDT_ATTACHED_TO_TRANSFER');
        assert.equal(await v.claimable(X),dueA,'SDT_SENDER_CREDIT_CHANGED');
      }
      await call('transfer.existing','transfer(address,uint256)',a,[Y,U('0.5')]);
      await call('transferFrom','transferFrom(address,address,uint256)',b,[X,Y,U('0.5')]);
      if(label==='candidate'&&!router) assert.equal(await v.claimable(Y),dueB,'SDT_RECIPIENT_CREDIT_CHANGED');
      await call('claim.positive','claim()',a);
      await call('claim.zero','claim()',a);
      await call('harvest.notDue','harvestYield()',a);
      await sendToken(fixture,token,'transfer',[clone,U('1')]);
      await call('harvest.donation.repeat','harvestYield()',a);
      await call('withdraw.partial','withdraw(uint256)',a,[U('1')]);
      await call('emergencyWithdraw','emergencyWithdraw(uint256,uint256)',a,[U('1'),0]);
      for(const [signer,addr] of [[c,Z],[d,W],[b,Y],[a,X]]) {
        const due=await v.claimable(addr), held=await v.balanceOf(addr);
        if(held>0n) await call('exit.'+addr,'withdrawAll()',signer);
        assert.equal(await v.balanceOf(addr),0n);
        if(label==='candidate'&&!router) assert.equal(await v.claimable(addr),due,'SDT_EXIT_CREDIT_CHANGED');
      }
      assert.equal(await v.totalSupply(),0n);
      assert.equal(await v.balance(),0n);
      for(const [signer,addr] of [[c,Z],[d,W],[b,Y],[a,X]]) {
        const due=await v.claimable(addr), prev=await token.balanceOf(addr);
        await call('claim.afterExit.'+addr,'claim()',signer);
        assert.equal(await token.balanceOf(addr),prev+due);
        assert.equal(await v.claimable(addr),0n);
      }
      if(label==='candidate'&&!router) assert((await v.rewardReserve())<16n,'above rounding dust');
      await mark('after_final_exit');
    }catch(e){report.variants[label].errors.push(String(e.stack||e));console.error(label,e);save();}
  }
  const base=report.variants.baseline,cand=report.variants.candidate;
  const cmap=new Map(cand.rows.map(x=>[x.key,x]));
  for(const r of base.rows){const v=cmap.get(r.key);if(r.status==='PASS'&&v?.status==='PASS'){const before=BigInt(r.gas),after=BigInt(v.gas);report.comparison.push({key:r.key,signature:r.signature,before:before.toString(),after:after.toString(),saved:(before-after).toString(),baselineHash:r.hash,candidateHash:v.hash});}}
  const comparable=Object.keys(base.checks).filter(k=>Object.hasOwn(cand.checks,k));
  report.differences=comparable.filter(k=>json(base.checks[k])!==json(cand.checks[k]));
  report.equivalent=json(base.checks.after_deposits)===json(cand.checks.after_deposits)&&comparable.length>0;
  if(router) {
    const keys=Object.keys(base.checks).filter(k=>k.startsWith('settlement:'));
    report.settlement=keys.map(k=>({key:k,before:base.checks[k],after:cand.checks[k]}));
    const close=(a,b)=>BigInt(a)>=BigInt(b)?BigInt(a)-BigInt(b)<=1000000n:BigInt(b)-BigInt(a)<=1000000n;
    report.equivalent=keys.length>=7&&keys.every(k=>{
      const a=base.checks[k],b=cand.checks[k];
      return b&&a.length===b.length&&a.every((row,i)=>row[0]===b[i][0]&&row.slice(1).every((v,j)=>close(v,b[i][j+1])));
    });
    console.log('ROUTER_SETTLEMENT',json(report.settlement).replace(/\n/g,''));
  }
  report.removedOrChangedSelectors=base.rows.filter(r=>!cmap.has(r.key)).map(r=>r.signature);
  report.deploymentGas=Object.fromEntries(['baseline','candidate'].map(l=>[l,report.variants[l].rows.filter(r=>r.key.startsWith('deploy.')||r.key==='initialize').reduce((n,r)=>n+BigInt(r.gas||0),0n).toString()]));
  report.status=base.errors.length===0&&cand.errors.length===0&&report.equivalent&&cand.rows.every(r=>r.status==='PASS'&&base.rows.some(b=>b.key===r.key&&b.status==='PASS'))?'PASS':'INCOMPLETE';
  save();console.log('SDT_GAS',JSON.stringify(report.comparison));console.log('comparison status',report.status,'matched gas rows',report.comparison.length,'economic outputs equivalent',report.equivalent);
  if(report.status!=='PASS')process.exitCode=1;
}
main().catch(e=>{report.error=String(e.stack||e);console.error(e);save();process.exitCode=1;}).finally(()=>provider.destroy());
