#!/usr/bin/env python3
"""Bounded availability check of independently configured Ethereum archive RPCs.
Only standard read requests; no account credentials, private URLs, or raw error bodies are printed.
"""
import json, os, sys, time, urllib.request, urllib.error, urllib.parse, pathlib
PIN = 26709259
HASH = "0xca44f0ca329f06f20d7ed7ae7371f477830cca199d5a326d1a0593181164b997"
SAFE_FACTORY = "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67"
PUBLIC = [
    ("public_tenderly", "https://mainnet.gateway.tenderly.co"),
    ("public_nodies_pokt", "https://eth-pokt.nodies.app/"),
    ("public_reth", "https://ethereum.reth.rs/rpc"),
]
PRIVATE = [(key, os.environ.get(key, "").strip()) for key in (
    "RPC_ETHEREUM", "RPC_ETHEREUM_2", "RPC_ETHEREUM_3",
    "RPC_ETHEREUM_ARCHIVE", "RPC_ETHEREUM_ARCHIVE_2", "RPC_ETHEREUM_ARCHIVE_3"
)]
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
HTTP = urllib.request.build_opener(NoRedirect)
class ProbeError(Exception):
    pass
def call(url, method, params):
    req = urllib.request.Request(url, data=json.dumps({"jsonrpc":"2.0","id":1,"method":method,"params":params}).encode(), headers={"Content-Type":"application/json"}, method="POST")
    try:
        with HTTP.open(req, timeout=8) as resp:
            body = json.loads(resp.read(2_000_000))
    except urllib.error.HTTPError as e:
        raise ProbeError("HTTP_"+str(e.code)) from None
    except Exception:
        raise ProbeError("TRANSPORT_OR_INVALID_RESPONSE") from None
    if "error" in body:
        code=body["error"].get("code")
        raise ProbeError("RPC_"+str(code if isinstance(code,int) else "ERROR"))
    if "result" not in body or body["result"] is None:
        raise ProbeError("MISSING_RESULT")
    return body["result"]
def probe(label,url):
    if not url:
        return {"provider":label,"status":"NOT_CONFIGURED"}
    if urllib.parse.urlsplit(url).scheme != "https":
        return {"provider":label,"status":"UNSUPPORTED_TRANSPORT"}
    start=time.monotonic()
    method="eth_chainId"
    try:
        if int(call(url,method,[]),16)!=1:
            raise ProbeError("CHAIN_MISMATCH")
        time.sleep(.3)
        method="eth_getBlockByNumber"
        block=call(url,method,[hex(PIN),False])
        if str(block.get("hash","")).lower()!=HASH or int(block.get("number","0x0"),16)!=PIN:
            raise ProbeError("BLOCK_MISMATCH")
        for method,params in [
            ("eth_getCode",[SAFE_FACTORY,hex(PIN)]),
            ("eth_getStorageAt",[SAFE_FACTORY,"0x0",hex(PIN)]),
            ("eth_getBalance",[SAFE_FACTORY,hex(PIN)]),
            ("eth_getTransactionCount",[SAFE_FACTORY,hex(PIN)]),
        ]:
            time.sleep(.3)
            value=call(url,method,params)
            if not isinstance(value,str) or not value.startswith("0x"):
                raise ProbeError("UNEXPECTED_RESULT")
            if method=="eth_getCode" and value=="0x":
                raise ProbeError("CODE_MISSING")
            if method=="eth_getStorageAt" and len(value)!=66:
                raise ProbeError("STORAGE_FORMAT")
        return {"provider":label,"status":"QUALIFIED_AT_PIN","elapsed_ms":round((time.monotonic()-start)*1000)}
    except ProbeError as exc:
        return {"provider":label,"status":str(exc),"failed_method":method}
    except Exception:
        return {"provider":label,"status":"UNEXPECTED_RESPONSE","failed_method":method}
def main():
    work=pathlib.Path(sys.argv[1]); work.mkdir(parents=True,exist_ok=True)
    entries=PUBLIC+PRIVATE; results=[]; eligible=[]; seen=set()
    for label,url in entries:
        if url and url in seen:
            results.append({"provider":label,"status":"DUPLICATE_ENDPOINT"});continue
        if url:seen.add(url)
        if eligible and os.environ.get("DISCOVER_ALL_ARCHIVES")!="1":
            results.append({"provider":label,"status":"NOT_NEEDED_FOR_THIS_RUN" if url else "NOT_CONFIGURED"})
            continue
        row=probe(label,url);results.append(row)
        if row["status"]=="QUALIFIED_AT_PIN": eligible.append((label,url))
    # Public first for cost control; use the first independently authorized working provider.
    selection=eligible[0] if eligible else None
    report={"chain_id":1,"block_number":PIN,"block_hash":HASH,"providers":results,"selected_provider":selection[0] if selection else None}
    (work/"rpc-preflight.json").write_text(json.dumps(report,indent=2)+"\n")
    if selection:
        p=work/"selected-rpc";p.write_text(selection[1]);p.chmod(0o600)
    print(json.dumps({"selected_provider":report["selected_provider"],"qualified":sum(r["status"]=="QUALIFIED_AT_PIN" for r in results),"configured_private":sum(bool(x[1]) for x in PRIVATE)}))
    return 0 if selection else 1
if __name__=="__main__": sys.exit(main())
