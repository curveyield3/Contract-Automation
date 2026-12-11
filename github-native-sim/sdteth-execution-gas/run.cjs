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
  const builds={baseline:compile('baseline'),candidate:compile('candidate')};
  // v11 deliberately removes legacy selectors and clone initialization.
  report.sizes={baseline:builds.baseline.sizes,candidate:builds.candidate.sizes};save();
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
        const receipt=await provider.waitForTransaction(hash,1,90000); assert.equal(receipt.status,1);
        const row={key,signature,gas:receipt.gasUsed.toString(),hash:receipt.hash,status:'PASS'};
        rows.push(row);console.log(label,key,row.gas,receipt.hash);save();return receipt;
      }catch(e){const row={key,signature,status:'FAIL',error:String(e.shortMessage||e.message||e),gas:e.receipt?.gasUsed?.toString()||null};rows.push(row);report.variants[label].errors.push(row);console.error(label,key,row.error);save();throw e;}
    }
    async function raw(sender,to,data){await next();return (await sender.sendTransaction({to,data,gasLimit:15000000n})).wait(1,90000);}
    async function deploy(key,artifact,args){const f=new ethers.ContractFactory(artifact.abi,'0x'+artifact.evm.bytecode.object,owner);const req=await f.getDeployTransaction(...args);const rc=await tx(key,'constructor',owner,null,req.data);assert(rc.contractAddress);return rc.contractAddress;}
    try{
      let clone,strat;
      if(label==='baseline'){
        const impl=await deploy('deploy.wrapper',artifacts.vault,[O]);
        const cloneCode='0x3d602d80600a3d3981f3363d3d373d3d3d363d73'+impl.slice(2)+'5af43d82803e903d91602b57fd5bf3';
        clone=(await tx('deploy.clone','EIP-1167',owner,null,cloneCode)).contractAddress;
        strat=await deploy('deploy.strategy',artifacts.strategy,[clone,YEARN,GUARD,O]);
      }else{
        const nonce=await provider.getTransactionCount(O,'pending');
        const predicted=ethers.getCreateAddress({from:O,nonce:nonce+1});
        strat=await deploy('deploy.strategy',artifacts.strategy,[predicted,YEARN,GUARD,O]);
        clone=await deploy('deploy.wrapper',artifacts.vault,[strat,'CurveYieldVaultSDT-ETH','cySDT-ETH',50,A,O]);
        assert.equal(clone.toLowerCase(),predicted.toLowerCase(),'direct vault address');
      }
      const v=new ethers.Contract(clone,artifacts.vault.abi,provider), s=new ethers.Contract(strat,artifacts.strategy.abi,provider);
      const call=(key,sig,sender,args=[])=>tx(key,sig,sender,clone,v.interface.encodeFunctionData(sig,args));
      const sendToken=(signer,contract,sig,args)=>raw(signer,contract.target,contract.interface.encodeFunctionData(sig,args));
      async function mark(key){const values=await Promise.all([v.totalSupply(),v.balance(),v.rewardReserve(),v.rewardPerShare(),s.highWatermarkPPS(),yearn.balanceOf(strat),token.balanceOf(strat),pool.balanceOf(strat),token.balanceOf(clone),token.balanceOf(A),yearn.balanceOf(A),...([X,Y,Z,W].flatMap(i=>[v.balanceOf(i),v.claimable(i),token.balanceOf(i)]))]);checks[key]=values.map(String);save();}
      if(label==='baseline')await call('initialize','initialize(address,string,string,uint256,address,address,bool,bool,bool)',owner,[strat,'CurveYieldVaultSDT-ETH','cySDT-ETH',50,A,O,false,false,true]);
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
      await call('approve','approve(address,uint256)',a,[Y,U('2')]);
      await call('increaseAllowance','increaseAllowance(address,uint256)',a,[Y,U('1')]);
      await call('decreaseAllowance','decreaseAllowance(address,uint256)',a,[Y,U('0.5')]);
      await call('transfer.fresh','transfer(address,uint256)',a,[W,U('0.5')]);
      await call('transfer.existing','transfer(address,uint256)',a,[Y,U('0.5')]);
      await call('transferFrom','transferFrom(address,address,uint256)',b,[X,Y,U('0.5')]);
      await call('claim.positive','claim()',a); await call('claim.zero','claim()',a);
      await call('harvest.notDue','harvestYield()',a);

      // Use genuine Curve LP transferred to the real forked Yearn vault to realize
      // a deterministic positive PPS-growth fixture. No protocol storage edits.
      async function growth(){
        const before=await yearn.pricePerShare(), target=(await yearn.totalAssets())*14n/10000n+1n;
        const [quote]=await guard.quoteDeposit(LP,1,U('1'),100);
        assert(quote>0n,'Curve LP quote unavailable');
        const amount=(target*U('1')+quote-1n)/quote*11n/10n+1n;
        assert(amount>0n&&amount<=(await token.balanceOf(F)),'growth fixture funding insufficient');
        const old=await pool.balanceOf(F);
        await sendToken(fixture,pool,'add_liquidity',[[0,amount],0]);
        const minted=(await pool.balanceOf(F))-old;assert(minted>0n);
        await sendToken(fixture,pool,'transfer',[YEARN,minted]);
        assert((await yearn.pricePerShare())>before,'actual Yearn PPS did not increase');
      }
      await growth();
      const beforeSDT=await token.balanceOf(A),beforeY=await yearn.balanceOf(A);
      await call('harvest.due','harvestYield()',a);
      assert((await token.balanceOf(A))>beforeSDT,'SDT performance fee missing');assert((await yearn.balanceOf(A))>beforeY,'Yearn performance fee missing');
      await mark('after_harvest');
      await growth(); await call('deposit.autoHarvest','deposit(uint256)',a,[U('1')]);
      await call('setHarvestThresholdBps','setHarvestThresholdBps(uint256)',owner,[300]);
      await growth(); await call('setDistributionBps.forced','setDistributionBps(uint256)',owner,[6000]);
      await call('setAutoHarvest.disable','setAutoHarvest(bool)',owner,[false]);
      await call('setAutoHarvest.enable','setAutoHarvest(bool)',owner,[true]);

      const beforeViews=ts;
      // Exercise all view/pure selectors through real mined transactions; separately
      // record return values so comparison also checks semantic equivalence.
      for(const frag of v.interface.fragments.filter(f=>f.type==='function'&&['view','pure'].includes(f.stateMutability)).sort((a,b)=>a.name==='available'?1:b.name==='available'?-1:a.format('sighash').localeCompare(b.format('sighash')))){
        const sig=frag.format('sighash');let args;
        if(frag.inputs.length===0)args=[];
        else if(frag.name==='allowance')args=[X,Y];
        else if(frag.inputs.length===1&&frag.inputs[0].type==='address')args=[X];
        else if(frag.name==='apySample')args=[0];
        else if(frag.inputs.length===1&&frag.inputs[0].type==='uint256')args=[U('1')];
        else throw Error('Unmapped view '+sig);
        const data=v.interface.encodeFunctionData(sig,args);
        const result=await provider.call({to:clone,from:X,data});
        if(!['strategy()','available()'].includes(sig)) checks['view:'+sig]=result;
        await call('view:'+sig,sig,a,args);
      }
      ts=beforeViews+100;
      await call('withdraw.partial','withdraw(uint256)',a,[U('1')]);
      await call('withdraw.second','withdraw(uint256)',b,[U('1')]);
      await call('emergencyWithdraw','emergencyWithdraw(uint256,uint256)',a,[U('1'),0]);
      await call('withdrawAll.partialHolder','withdrawAll()',c);
      await mark('after_exits');
      for(const [signer,addr] of [[d,W],[b,Y],[a,X]]){
        const held=await v.balanceOf(addr);if(held>0n)await call('withdrawAll.'+(addr===X?'final':'other'+addr.slice(-4)),'withdrawAll()',signer);
      }
      await mark('after_final_exit');
      if(label==='baseline'){await call('setStrategy','setStrategy(address,bool)',owner,[strat,true]);await call('earn','earn()',a);}
      await call('proposeAdminFeeReceiver','proposeAdminFeeReceiver(address)',admin,[W]);
      ts+=7*86400;await call('executeAdminFeeReceiverChange','executeAdminFeeReceiverChange()',admin);
      await call('transferOwnership','transferOwnership(address)',owner,[W]);
      await call('renounceOwnership','renounceOwnership()',d);
      const covered=new Set(rows.filter(r=>r.status==='PASS').map(r=>r.signature));
      const missing=v.interface.fragments.filter(f=>f.type==='function').map(f=>f.format('sighash')).filter(x=>!covered.has(x));
      report.variants[label].missing=missing;assert.deepEqual(missing,[],'unmeasured ABI selectors');
    }catch(e){report.variants[label].errors.push(String(e.stack||e));console.error(label,e);save();}
  }
  const base=report.variants.baseline,cand=report.variants.candidate;
  const cmap=new Map(cand.rows.map(x=>[x.key,x]));
  for(const r of base.rows){const v=cmap.get(r.key);if(r.status==='PASS'&&v?.status==='PASS'){const before=BigInt(r.gas),after=BigInt(v.gas);report.comparison.push({key:r.key,signature:r.signature,before:before.toString(),after:after.toString(),saved:(before-after).toString(),baselineHash:r.hash,candidateHash:v.hash});}}
  const comparable=Object.keys(base.checks).filter(k=>Object.hasOwn(cand.checks,k));
  report.differences=comparable.filter(k=>json(base.checks[k])!==json(cand.checks[k]));
  report.equivalent=report.differences.length===0&&comparable.length>0;
  report.removedOrChangedSelectors=base.rows.filter(r=>!cmap.has(r.key)).map(r=>r.signature);
  report.deploymentGas=Object.fromEntries(['baseline','candidate'].map(l=>[l,report.variants[l].rows.filter(r=>r.key.startsWith('deploy.')||r.key==='initialize').reduce((n,r)=>n+BigInt(r.gas||0),0n).toString()]));
  report.status=base.errors.length===0&&cand.errors.length===0&&report.equivalent&&cand.rows.every(r=>r.status==='PASS'&&base.rows.some(b=>b.key===r.key&&b.status==='PASS'))?'PASS':'INCOMPLETE';
  save();console.log('comparison status',report.status,'matched gas rows',report.comparison.length,'economic outputs equivalent',report.equivalent);
  if(report.status!=='PASS')process.exitCode=1;
}
main().catch(e=>{report.error=String(e.stack||e);console.error(e);save();process.exitCode=1;}).finally(()=>provider.destroy());
