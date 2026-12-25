#!/usr/bin/env python3
"""Preserve only Anvil's immutable pinned upstream RPC cache in private controller evidence."""
import gzip, hashlib, json, pathlib, re, subprocess, sys
PIN=26709259
BLOCK_HASH="0xca44f0ca329f06f20d7ed7ae7371f477830cca199d5a326d1a0593181164b997"
LIMIT=8_000_000
ANVIL_VERSION="1.5.1"
BASE=pathlib.PurePosixPath("Functional-Qualification-Reports/qualification-cyd-v44/fork-cache") / ("ethereum-1-"+str(PIN)+"-"+BLOCK_HASH[2:]) / ANVIL_VERSION
def digest(v): return hashlib.sha256(v).hexdigest()
def numeric(v): return int(v,0) if isinstance(v,str) else int(v)
def validate(raw,secret):
    if not 0<len(raw)<=LIMIT: raise ValueError("SIZE")
    if re.search(rb'https?://',raw,re.I) or (secret and secret.encode() in raw): raise ValueError("CREDENTIAL_OR_URL")
    if re.search(rb'"(?:private_key|privateKey|mnemonic|password|api_key|apiKey|authorization|token|signed_transaction)"\s*:',raw,re.I): raise ValueError("SENSITIVE_FIELD")
    d=json.loads(raw)
    if not isinstance(d,dict) or not isinstance(d.get("meta"),dict):raise ValueError("UNRECOGNIZED_META")
    meta=d["meta"]
    try:
        # foundry-fork-db 0.21.0 (Anvil 1.5.1) serializes optional meta.chain,
        # and Anvil's config creates BlockchainDbMeta without setting that field.
        # Chain identity is additionally bound by the pinned run and manifest.
        chain=meta.get("chain")
        if chain is not None and chain not in (1,"1","0x1","mainnet"):raise ValueError("CHAIN_OR_BLOCK")
        if numeric(meta["block_env"]["number"])!=PIN:raise ValueError("CHAIN_OR_BLOCK")
        hosts=meta.get("hosts")
        from urllib.parse import urlsplit
        if not isinstance(hosts,list) or urlsplit(secret).hostname not in hosts:raise ValueError("PROVIDER_HOST_MISMATCH")
    except (KeyError,TypeError):raise ValueError("UNRECOGNIZED_META") from None
    return d
def provider(work):
    p=json.loads((work/"rpc-preflight.json").read_text())
    label=p.get("selected_provider")
    if not isinstance(label,str) or not re.fullmatch(r"(?:public_[a-z0-9_]+|RPC_ETHEREUM(?:_ARCHIVE)?(?:_[23])?)",label):raise ValueError("INVALID_PROVIDER")
    if p.get("chain_id")!=1 or p.get("block_number")!=PIN or p.get("block_hash")!=BLOCK_HASH:raise ValueError("INVALID_PIN")
    return label
class CacheReadError(Exception):pass
def git_read(repo,path):
    # A partial clone can need a credential-backed lazy fetch for a cache blob.
    # Distinguish genuinely absent paths from a failed remote object read.
    t=subprocess.run(["git","-C",str(repo),"ls-tree","HEAD","--",str(path)],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=False)
    if t.returncode!=0:raise CacheReadError()
    if not t.stdout.strip():raise FileNotFoundError(str(path))
    r=subprocess.run(["git","-C",str(repo),"show","HEAD:"+str(path)],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=False)
    if r.returncode!=0:raise CacheReadError()
    return r.stdout
def restore(work):
    label=provider(work); p=BASE/label; report={"provider":label,"status":"CACHE_MISS"}
    try:
        meta=json.loads(git_read(work/"input-repo",p/"manifest.json"));blob=git_read(work/"input-repo",p/"storage.json.gz")
        expected={"chain_id":1,"block_number":PIN,"block_hash":BLOCK_HASH,"anvil_version":ANVIL_VERSION,"provider":label}
        if any(meta.get(k)!=v for k,v in expected.items()) or digest(blob)!=meta.get("gzip_sha256") or len(blob)>LIMIT:raise ValueError("IDENTITY_OR_COMPRESSED_HASH")
        with gzip.GzipFile(fileobj=__import__("io").BytesIO(blob)) as g:raw=g.read(LIMIT+1)
        if digest(raw)!=meta.get("storage_sha256"):raise ValueError("CACHE_HASH")
        validate(raw,(work/"selected-rpc").read_text())
        dest=pathlib.Path.home()/".foundry/cache/rpc/mainnet"/str(PIN)/"storage.json"
        dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(raw);dest.chmod(0o600)
        report.update(status="RESTORED",bytes=len(raw),sha256=digest(raw))
    except FileNotFoundError:pass
    except CacheReadError:report["status"]="CACHE_READ_FAILED"
    except Exception as e:report["status"]="REJECTED_CACHE";report["reason"]=str(e) if isinstance(e,ValueError) and str(e) in ("SIZE","CREDENTIAL_OR_URL","SENSITIVE_FIELD","UNRECOGNIZED_META","CHAIN_OR_BLOCK","PROVIDER_HOST_MISMATCH","IDENTITY_OR_COMPRESSED_HASH","CACHE_HASH") else "INVALID_FORMAT"
    (work/"fork-cache-restore.json").write_text(json.dumps(report,indent=2)+"\n")
def capture(work):
    label=provider(work);report={"provider":label,"status":"NO_CACHE"}
    try:
        d=json.loads((work/"result/functional-evidence.json").read_text())["run"]
        if d.get("environment")!="PINNED_FORK" or d.get("fork_block_number")!=PIN or d.get("fork_block_hash")!=BLOCK_HASH:raise ValueError("UNVERIFIED_RUN_PIN")
        src=pathlib.Path.home()/".foundry/cache/rpc/mainnet"/str(PIN)/"storage.json"
        if not src.is_file() or src.is_symlink():raise FileNotFoundError()
        if src.stat().st_size>LIMIT:raise ValueError("SIZE")
        raw=src.read_bytes();validate(raw,(work/"selected-rpc").read_text())
        prev=work/"fork-cache-restore.json"
        if prev.exists():
            prior=json.loads(prev.read_text())
            if prior.get("status") in ("CACHE_READ_FAILED","REJECTED_CACHE"):raise ValueError("PRESERVE_UNVERIFIED_PREVIOUS")
            if prior.get("status")=="RESTORED" and len(raw)<prior.get("bytes",0):raise ValueError("PRESERVE_LARGER_PREVIOUS")
        blob=gzip.compress(raw,mtime=0); root=work/"cache-to-publish";root.mkdir(exist_ok=True)
        (root/"storage.json.gz").write_bytes(blob)
        m={"chain_id":1,"block_number":PIN,"block_hash":BLOCK_HASH,"anvil_version":ANVIL_VERSION,"provider":label,"source_run_id":d.get("origin_run_id"),"storage_bytes":len(raw),"storage_sha256":digest(raw),"gzip_sha256":digest(blob)}
        (root/"manifest.json").write_text(json.dumps(m,indent=2)+"\n")
        (work/"cache-destination").write_text(str(BASE/label));report.update(status="VALIDATED_PRIVATE_CACHE",bytes=len(raw),sha256=digest(raw))
    except FileNotFoundError:pass
    except Exception as e:report["status"]="CACHE_NOT_PUBLISHED";report["reason"]=str(e) if isinstance(e,ValueError) and str(e) in ("UNVERIFIED_RUN_PIN","SIZE","CREDENTIAL_OR_URL","SENSITIVE_FIELD","UNRECOGNIZED_META","CHAIN_OR_BLOCK","PROVIDER_HOST_MISMATCH","PRESERVE_LARGER_PREVIOUS","PRESERVE_UNVERIFIED_PREVIOUS") else "INVALID_FORMAT"
    (work/"fork-cache-capture.json").write_text(json.dumps(report,indent=2)+"\n")
if __name__=="__main__":
    action=sys.argv[1];work=pathlib.Path(sys.argv[2]);{"restore":restore,"capture":capture}[action](work)
