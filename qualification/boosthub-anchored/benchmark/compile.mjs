import fs from 'node:fs';
import solc from 'solc';
const root='contracts/BoostHub.sol', sources=JSON.parse(fs.readFileSync('verified.json'));
for(const file of ['BoostHub.sol','interfaces/IBoostHub.sol','interfaces/IStakeDaoGauge.sol','interfaces/IvlBoost.sol','libraries/BoostHubErrors.sol']) {
  sources.sources['contracts/'+file]={content:fs.readFileSync('../BoostHub/contracts/'+file,'utf8')};
}
for(const [name,file] of [
 ['dependencies/node_modules/@openzeppelin/contracts/utils/cryptography/MerkleProof.sol','MerkleProof.sol'],
 ['WantOwedLedger.sol','../src/WantOwedLedger.sol'],
 ['StakeDaoCutoffReference.sol','../src/StakeDaoCutoffReference.sol'],
 ['Fixture.sol','Fixture.sol']
]) sources.sources[name]={content:fs.readFileSync(file,'utf8')};
sources.settings.outputSelection={'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}};
const r=JSON.parse(solc.compile(JSON.stringify(sources)));
const errors=(r.errors??[]).filter(e=>e.severity==='error');
if(errors.length)throw Error(errors.map(e=>e.formattedMessage).join('\n'));
const flat={...r.contracts[root],...r.contracts['WantOwedLedger.sol'],...r.contracts['StakeDaoCutoffReference.sol'],...r.contracts['Fixture.sol']};
fs.writeFileSync('compiled.json',JSON.stringify(flat));
console.log(solc.version(),Object.fromEntries(Object.entries(flat).map(([n,c])=>[n,c.evm.deployedBytecode.object.length/2])));
