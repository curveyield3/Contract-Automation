import { collectAdmittedInventoryV1 } from './phase0-compiled-source-resolve-v1.mjs';
import { canonicalJsonV1, digestCanonicalV1, sha256HexV1 } from './canonical-json-v1.mjs';

function hexDigest(value){ if(typeof value!=='string'||!/^0x[0-9a-fA-F]*$/.test(value))return null; return sha256HexV1(Buffer.from(value.slice(2),'hex')); }
function withoutDigest(sbom){ const {sbomDigest,...rest}=sbom; return rest; }

export function computeBuildSbomDigestV1(sbom){ return digestCanonicalV1(withoutDigest(sbom)); }

export async function generateBuildSbomV1({projectRoot,request,build,admittedInventory=null}){
  if(typeof projectRoot!=='string'||!projectRoot) throw new TypeError('projectRoot is required');
  const inventory=admittedInventory??await collectAdmittedInventoryV1(projectRoot);
  const sourceFiles=inventory.sources.map(({path,language,sha256,bytes})=>({path,language:language.toLowerCase(),sha256,bytes}));
  const dependencyFiles=inventory.dependencyFiles;
  const artifacts=(build?.artifacts??[]).map((artifact)=>({
    sourceName:String(artifact.sourceName??''), contractName:String(artifact.contractName??''),
    artifactSha256:digestCanonicalV1(artifact), bytecodeSha256:hexDigest(artifact.bytecode), deployedBytecodeSha256:hexDigest(artifact.deployedBytecode)
  })).sort((a,b)=>`${a.sourceName}:${a.contractName}`.localeCompare(`${b.sourceName}:${b.contractName}`));
  const source=request?.source??{};
  // Native Hardhat/Foundry builds expose exact compilation units rather than
  // compilerDescriptors. Preserve that verified compiler identity in the SBOM
  // instead of silently emitting empty compiler metadata and viaIR=false.
  const units=build?.compilationUnits??[];
  const compilerDescriptors=build?.compilerDescriptors??units.map(unit=>({
    compilerVersion:unit.compilerVersion??null,
    compilerPackage:unit.compilerPackage??null,
    profile:unit.profile??null,
    compilerInputSha256:unit.compilerInputSha256??null,
    compilerOutputSha256:unit.compilerOutputSha256??null
  }));
  const configuration=request?.configuration??{};
  const sbom={ schemaVersion:'audit-v7-build-sbom-v1', source:{ repository:source.repository??null, commit:source.commit??build?.sourceCommit??null, archivePath:source.archivePath??null, archiveSha256:source.archiveSha256??null, projectPath:source.projectPath??'.' },
    buildIdentity:{compilerDescriptors:structuredClone(compilerDescriptors),
      optimizer:structuredClone(build?.optimizer??configuration.optimizer??null),
      evmVersion:build?.evmVersion??configuration.evmVersion??null,
      viaIR:(build?.viaIR??configuration.viaIR)===true},
    sourceFiles, dependencyFiles, artifacts };
  return {...sbom,sbomDigest:computeBuildSbomDigestV1(sbom)};
}

function mapBy(items,key){ return new Map((items??[]).map(x=>[key(x),x])); }
function changedKeys(prior,current,key){ const a=mapBy(prior,key), b=mapBy(current,key), out=[]; for(const k of [...new Set([...a.keys(),...b.keys()])].sort()){ if(a.has(k)&&b.has(k)&&canonicalJsonV1(a.get(k))!==canonicalJsonV1(b.get(k))) out.push(k); } return out; }
export function reconcileBuildSbomV1({prior,current}){
  const aSrc=mapBy(prior?.sourceFiles??[],x=>x.path), bSrc=mapBy(current?.sourceFiles??[],x=>x.path);
  const addedSourceFiles=[...bSrc.keys()].filter(k=>!aSrc.has(k)).sort();
  const removedSourceFiles=[...aSrc.keys()].filter(k=>!bSrc.has(k)).sort();
  const changedSourceFiles=changedKeys(prior?.sourceFiles??[],current?.sourceFiles??[],x=>x.path);
  const changedArtifacts=changedKeys(prior?.artifacts??[],current?.artifacts??[],x=>`${x.sourceName}:${x.contractName}`);
  const changedBuildIdentity=canonicalJsonV1(prior?.buildIdentity??null)!==canonicalJsonV1(current?.buildIdentity??null);
  const status=addedSourceFiles.length||removedSourceFiles.length||changedSourceFiles.length||changedArtifacts.length||changedBuildIdentity?'CHANGED':'IDENTICAL';
  return {status,addedSourceFiles,removedSourceFiles,changedSourceFiles,changedArtifacts,changedBuildIdentity};
}
