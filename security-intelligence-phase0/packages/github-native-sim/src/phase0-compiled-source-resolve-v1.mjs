// Locates a compiled source by its solc source name inside the staged project, including
// remapped imports served from a vendored package's own node_modules.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { sourceIsInScope } from './phase0-audit-scope-v1.mjs';

async function isFile(file){try{return(await fs.stat(file)).isFile();}catch{return false;}}
const nestedNodeModulesCache=new Map();
async function nestedNodeModules(projectRoot,maxDepth=4){
  if(nestedNodeModulesCache.has(projectRoot))return nestedNodeModulesCache.get(projectRoot);
  const found=[];
  async function walk(dir,depth){
    let entries=[];try{entries=await fs.readdir(dir,{withFileTypes:true});}catch{return;}
    for(const e of entries.sort((x,y)=>x.name.localeCompare(y.name))){
      if(!e.isDirectory()||e.name==='.git')continue;
      const full=path.join(dir,e.name);
      if(e.name==='node_modules'){found.push(full);continue;}
      if(depth<maxDepth)await walk(full,depth+1);
    }
  }
  await walk(projectRoot,0);
  nestedNodeModulesCache.set(projectRoot,found);
  return found;
}
export async function resolveCompiledSourceFile(projectRoot, sourceName){
  const candidates=[
    path.resolve(projectRoot, sourceName),
    path.resolve(projectRoot, 'node_modules', sourceName)
  ];
  for(const candidate of candidates){
    if(await isFile(candidate))return candidate;
  }
  // Vendored packages keep their own node_modules (e.g. dep/node_modules/@scope/pkg), which a build
  // config may only link into the root at compile time; a cached build never runs that config.
  for(const dir of await nestedNodeModules(projectRoot)){
    const candidate=path.resolve(dir,sourceName);
    if(candidate.startsWith(dir+path.sep)&&await isFile(candidate))return candidate;
  }
  throw new Error(`compiled source is missing from staged project: ${sourceName}`);
}

// Single admitted-source inventory for all evidence projections. The archive
// may contain sibling vendor roots; compiler aliases retain their exact names
// only when their real files are part of the admitted extraction.
const INVENTORY_SKIP=new Set(['.git','node_modules','artifacts','cache','out','dist','build','.audit-hermetic-build','.audit-slither-export','.deep-assurance-work','.deep-assurance-work-v2']);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const isSource=name=>name.endsWith('.sol')||name.endsWith('.vy');
function dependencyKind(name){
  const lower=name.toLowerCase();
  if(lower.endsWith('package-lock.json'))return 'package-lock';
  if(lower.endsWith('foundry.lock'))return 'foundry-lock';
  if(lower.includes('requirements')&&lower.endsWith('.txt'))return 'requirements';
  return null;
}
export async function collectAdmittedInventoryV1(projectRoot,{build=null,admittedRoot=null,scope=null}={}){
  const rows=new Map(), dependencyFiles=[];
  function add(name,bytes){
    const hash=digest(bytes), prior=rows.get(name);
    if(prior&&prior.sha256!==hash)throw Error('Conflicting admitted source identity: '+name);
    if(!prior)rows.set(name,{path:name,language:name.endsWith('.vy')?'VYPER':'SOLIDITY',sha256:hash,bytes:bytes.length,content:bytes.toString('utf8')});
  }
  async function scan(dir){
    for(const entry of await fs.readdir(dir,{withFileTypes:true})){
      if(INVENTORY_SKIP.has(entry.name)||entry.name.startsWith('artifacts'))continue;
      const full=path.join(dir,entry.name);
      if(entry.isDirectory()){await scan(full);continue;}
      if(!entry.isFile())continue;
      const name=path.relative(projectRoot,full).split(path.sep).join('/');
      if(isSource(name)){add(name,await fs.readFile(full));continue;}
      const kind=dependencyKind(name);
      if(kind&&!name.split('/').some(part=>part==='.cache'||part==='coverage')){
        const bytes=await fs.readFile(full);
        dependencyFiles.push({path:name,sha256:digest(bytes),bytes:bytes.length,kind});
      }
    }
  }
  await scan(projectRoot);
  if(build&&admittedRoot){
    const archive=await fs.realpath(admittedRoot);
    const units=build.compilationUnits?.length?build.compilationUnits:[build];
    const observed=new Map();
    for(const unit of units){
      const names=new Set([...Object.keys(unit.sourceContents??{}),...Object.keys(unit.sourceAsts??{}),...(unit.artifacts??[]).map(a=>a.sourceName)]);
      for(const name of names){
        if(typeof name!=='string'||!isSource(name))continue;
        const content=unit.sourceContents?.[name];
        if(!observed.has(name))observed.set(name,[]);
        if(typeof content==='string')observed.get(name).push(content);
      }
    }
    for(const [name,contents] of observed){
      if(path.isAbsolute(name)||name.includes('\\')||name.split('/').some(part=>part==='..'||!part))
        throw Error('Unsafe compiler source identity: '+name);
      let real;
      try{real=await fs.realpath(await resolveCompiledSourceFile(projectRoot,name));}
      catch(error){
        if(scope&&sourceIsInScope(name,scope))throw error;
        continue;
      }
      if(!real.startsWith(archive+path.sep)){
        if(scope&&sourceIsInScope(name,scope))throw Error('Scoped compiler source is outside admitted archive: '+name);
        continue; // registry-only dependencies are not represented as admitted ZIP files
      }
      const bytes=await fs.readFile(real);
      if(contents.some(content=>!Buffer.from(content,'utf8').equals(bytes)))
        throw Error('Compiler input differs from admitted source: '+name);
      add(name,bytes);
    }
    if(scope)for(const name of scope.inScopePaths??[]){
      if(isSource(name)&&sourceIsInScope(name,scope)&&!rows.has(name))
        throw Error('Declared source scope is missing from admitted inventory: '+name);
    }
  }
  const sources=[...rows.values()].sort((a,b)=>a.path.localeCompare(b.path))
    .map((row,index)=>({...row,sourceId:'SRC-'+String(index+1).padStart(3,'0')}));
  dependencyFiles.sort((a,b)=>a.path.localeCompare(b.path));
  return {sources,dependencyFiles};
}
// Historical callers retain the same interface, backed by the same collector.
export async function listAdmittedSourcesV1(projectRoot){
  return (await collectAdmittedInventoryV1(projectRoot)).sources;
}
