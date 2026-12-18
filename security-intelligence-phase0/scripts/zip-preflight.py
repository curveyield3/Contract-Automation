#!/usr/bin/env python3
"""Data-only front door for the standalone Phase 0 ZIP workflow."""
import argparse
import hashlib
import json
import os
import posixpath
import re
import shutil
import stat
import subprocess
import sys
import time
import tomllib
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
SKIP = {"node_modules", ".git", "artifacts", "cache", "out", "dist", "build"}
DEPS = {"vendor", "lib", "dependencies", "node_modules"}
HARDHAT = re.compile(r"hardhat\.config\.(js|cjs|mjs|ts)$")
IMPORT = re.compile(r"\bimport\s+(?:[^;]*?\sfrom\s*)?[\"']([^\"']+)[\"']\s*;", re.S)
FIX = {
    "REQUEST_SCHEMA": "Use curveyield-security-preflight-request-v1 and runMode SOURCE_PREFLIGHT.",
    "SOURCE_PIN": "Provide repository, a full 40-character commit SHA, a repository-relative .zip path, and its SHA-256.",
    "SOURCE_ACCESS": "Check that the pinned ZIP exists and this workflow has read access to its repository.",
    "CHECKSUM": "Recompute SHA-256 from the intended ZIP and pin the same file and commit.",
    "ARCHIVE": "Use a nonempty, readable, unencrypted ZIP with valid CRCs, safe unique paths, and no symlinks.",
    "ROOT": "Include one unambiguous Solidity project root with its real source tree and build configuration.",
    "CONFIG": "Correct the reported build configuration and include its referenced files.",
    "COMPILER": "Declare the exact compiler required by the project, using its real build configuration.",
    "PLAN": "Correct the unsupported source or dependency inputs reported by the canonical planner.",
    "IMPORTS": "Bundle the listed source files or correct the project's existing remappings.",
    "SIZE": "Use a runner with enough workspace space to extract the original archive."
}

class CheckError(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)

def need(ok, code, message):
    if not ok:
        raise CheckError(code, message)

def safe_path(name):
    return bool(name and not name.startswith("/") and "\\" not in name
                and not re.match(r"^[A-Za-z]:", name)
                and all(p not in ("", ".", "..") for p in name.split("/")))

def source_request(filename):
    try:
        req = json.loads(filename.read_text())
    except (ValueError, OSError) as exc:
        raise CheckError("REQUEST_SCHEMA", f"Cannot read the request: {exc}") from exc
    need(isinstance(req, dict) and req.get("schemaVersion") == "curveyield-security-preflight-request-v1"
         and req.get("runMode") == "SOURCE_PREFLIGHT"
         and re.fullmatch(r"[A-Za-z0-9._-]{6,100}", str(req.get("requestId", ""))),
         "REQUEST_SCHEMA", "Wrong request schema, mode or request ID.")
    s = req.get("source")
    need(isinstance(s, dict) and re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", str(s.get("repository", "")))
         and re.fullmatch(r"[a-f0-9]{40}", str(s.get("commit", "")))
         and re.fullmatch(r"[a-f0-9]{64}", str(s.get("archiveSha256", "")))
         and isinstance(s.get("archivePath"), str) and len(s["archivePath"]) <= 512
         and s["archivePath"].endswith(".zip") and ".." not in s["archivePath"] and safe_path(s["archivePath"]),
         "SOURCE_PIN", "Invalid source repository, immutable commit, ZIP path, or checksum.")
    return req["requestId"], {k: s[k] for k in ("repository", "commit", "archivePath", "archiveSha256")}

def fetch(s, dest):
    def gh(endpoint, jq, token, output=None):
        env = {**os.environ, "GH_TOKEN": token}
        return subprocess.run(["gh", "api", endpoint, "--jq", jq], stdout=output or subprocess.PIPE,
                              stderr=subprocess.PIPE, timeout=20, check=True, env=env)
    tokens = [("runner", os.getenv("GH_TOKEN"))]
    if s["repository"].casefold() == "curveyield3/audit-controller":
        tokens.append(("controller read fallback", os.getenv("AUDIT_CONTROLLER_READ_TOKEN")))
    attempts = []
    for label, token in tokens:
        if not token:
            continue
        try:
            blob = gh(f"repos/{s['repository']}/contents/{quote(s['archivePath'], safe='/')}?ref={s['commit']}", ".sha", token).stdout.decode().strip()
            need(re.fullmatch(r"[a-f0-9]{40}", blob), "SOURCE_ACCESS", "The pinned path is not a readable Git blob.")
            with dest.with_suffix(".b64").open("wb") as f:
                gh(f"repos/{s['repository']}/git/blobs/{blob}", ".content", token, f)
            with dest.open("wb") as f:
                subprocess.run(["base64", "--decode", dest.with_suffix(".b64")], stdout=f, stderr=subprocess.PIPE,
                               timeout=15, check=True)
            dest.with_suffix(".b64").unlink()
            attempts.append({"lane": label, "status": "ok"})
            return blob, attempts
        except (CheckError, subprocess.SubprocessError, OSError) as exc:
            raw = getattr(exc, "stderr", b"") or b""
            raw = raw.decode(errors="replace") if isinstance(raw, bytes) else raw
            http = re.search(r"\bHTTP \d{3}\b", raw)
            attempts.append({"lane": label, "status": http.group() if http else type(exc).__name__})
    raise CheckError("SOURCE_ACCESS", "Cannot read the pinned ZIP. Credential attempts: " + json.dumps(attempts))

def select_root(files):
    candidates = set()
    for f in files:
        name = posixpath.basename(f)
        if name in {"package.json", "package-lock.json", "foundry.toml"} or HARDHAT.fullmatch(name):
            candidates.add(posixpath.dirname(f))
        m = re.fullmatch(r"(?:(.*?)/)?(?:contracts|src)/.+\.sol", f)
        if m:
            candidates.add(m[1] or "")
    ranked = []
    for rel in candidates:
        prefix = rel + "/" if rel else ""
        child = [f[len(prefix):] for f in files if f.startswith(prefix)]
        sol = sum(f.endswith(".sol") for f in child)
        if not sol:
            continue
        direct = {f for f in child if "/" not in f}
        foundry = "foundry.toml" in direct
        pkg = "package.json" in direct
        lock = "package-lock.json" in direct
        hardhat = any(HARDHAT.fullmatch(f) for f in direct)
        score = (240*foundry + 120*pkg + 110*lock + 70*hardhat + min(sol,80)
                 + sum(points*any(f.startswith(d) for f in child) for d,points in
                       (("contracts/",100),("tooling/",60),("vendor/",40))) - (rel.count("/")+1 if rel else 0))
        ranked.append((any(x in DEPS for x in rel.split("/")), -score, -sol, rel, foundry, hardhat, pkg, lock,
                       hardhat and pkg and lock and "audit-deployment.json" in direct))
    explicit = [r for r in ranked if r[-1]]
    need(len(explicit) <= 1, "ROOT", "Multiple explicit Hardhat deployment-profile roots.")
    ranked.sort()
    need(ranked, "ROOT", "No Solidity project root found.")
    need(explicit or len(ranked) == 1 or ranked[0][:3] != ranked[1][:3], "ROOT",
         "Ambiguous project roots: " + ", ".join(r[3] or "." for r in ranked[:2]))
    return explicit[0] if explicit else ranked[0]

def check_build(z, files, plan):
    _, _, _, root, foundry, hardhat, pkg, lock, _ = select_root(files)
    prefix = root + "/" if root else ""
    def txt(p):
        return z.read(prefix+p).decode("utf-8") if prefix+p in files else ""
    for name in ("package.json", "package-lock.json"):
        if prefix+name in files:
            try:
                need(isinstance(json.loads(txt(name)), dict), "CONFIG", f"{name} must contain an object.")
            except ValueError as exc:
                raise CheckError("CONFIG", f"{name} is invalid JSON: {exc}") from exc
    need(not hardhat or (pkg and lock), "CONFIG", "Hardhat requires both package.json and package-lock.json at the selected root.")
    prepared = {p["root"]: p for p in plan["packages"]}
    if hardhat and not foundry:
        need(prepared.get(root or ".", {}).get("lockSha256"), "PLAN",
             "Hardhat dependencies do not have a Phase 0 registry-bound prepared lock.")
    try:
        profile = tomllib.loads(txt("foundry.toml")).get("profile", {}).get("default") if foundry else {}
    except (ValueError, TypeError) as exc:
        raise CheckError("CONFIG", f"Invalid foundry.toml: {exc}") from exc
    need(isinstance(profile, dict), "CONFIG", "Foundry needs a [profile.default] section.")
    build_text = "\n".join(txt(n[len(prefix):]) for n in files if n.startswith(prefix)
                           and (HARDHAT.fullmatch(n[len(prefix):]) or n[len(prefix):] in
                                ("tooling/lib/compileSolc.mjs", "tooling/lib/compileSolc.js", "tooling/scripts/curveYieldDexBytecodeSize.mjs")))
    explicit = profile.get("solc") or profile.get("solc_version")
    declared = isinstance(explicit, str) and re.fullmatch(r"\d+\.\d+\.\d+", explicit)
    pkg_data = json.loads(txt("package.json") or "{}")
    lock_data = json.loads(txt("package-lock.json") or "{}")
    versions = [((pkg_data.get(k) or {}).get("solc")) for k in ("dependencies", "devDependencies")]
    versions.append((lock_data.get("packages") or {}).get("node_modules/solc", {}).get("version"))
    need(declared or any(re.fullmatch(r"\d+\.\d+\.\d+", str(v)) for v in versions)
         or re.search(r"""(?:solidity\s*:|SOLC_VERSION\s*=|version\s*:)\s*['"]\d+\.\d+\.\d+['"]""", build_text),
         "COMPILER", "No exact Solidity compiler in the selected project configuration or pinned solc package.")
    scope_text = txt("audit-scope.json")
    if scope_text:
        try:
            scope = json.loads(scope_text)
            need(scope.get("schemaVersion") == "curveyield-audit-scope-v1" and isinstance(scope.get("inScopePaths"), list)
                 and bool(scope["inScopePaths"]) and all(isinstance(p, str) and safe_path(p.removeprefix("./").rstrip("/"))
                 for p in scope["inScopePaths"] + (scope.get("excludedPaths") if isinstance(scope.get("excludedPaths"),list) else [])), "CONFIG",
                 "audit-scope.json needs the curveyield-audit-scope-v1 schema and safe, nonempty inScopePaths.")
        except (ValueError, AttributeError) as exc:
            raise CheckError("CONFIG", f"Invalid audit-scope.json: {exc}") from exc
    if foundry:
        src = profile.get("src", "src")
        need(isinstance(src, str) and safe_path(src.rstrip("/")) and
             any(f.startswith(prefix+src.rstrip("/")+"/") and f.endswith(".sol") for f in files),
             "CONFIG", f"Foundry source directory is missing or contains no Solidity files: {src}")
        remaps = profile.get("remappings", []) + txt("remappings.txt").splitlines()
        mappings = []
        for entry in remaps:
            entry = entry.strip()
            if not entry or entry.startswith("#"):
                continue
            need("=" in entry, "CONFIG", f"Malformed Foundry remapping: {entry}")
            left, dest = entry.split("=", 1)
            context, match = left.rsplit(":", 1) if ":" in left else ("", left)
            mappings.append((context, match, dest))
        seen, missing = set(), set()
        queue = [f for f in files if f.startswith(prefix+src.rstrip("/")+"/") and f.endswith(".sol")]
        while queue:
            f = queue.pop()
            if f in seen:
                continue
            seen.add(f)
            rel = f[len(prefix):]
            for imp in IMPORT.findall(re.sub(r"/\*[\s\S]*?\*/|//[^\r\n]*", "", txt(rel))):
                if imp.startswith("."):
                    target = posixpath.normpath(posixpath.join(posixpath.dirname(rel), imp))
                else:
                    matches = [(ctx,match,dest) for ctx,match,dest in mappings if rel.startswith(ctx) and imp.startswith(match)]
                    if matches:
                        _, match, dest = max(matches, key=lambda m: (len(m[0]),len(m[1])))
                        target = posixpath.normpath(dest + imp[len(match):])
                    else:
                        target = imp
                prepared_external = not imp.startswith(".") and bool(prepared) and (
                    target.startswith("node_modules/") or (not mappings and "/" in imp))
                if prefix+target in files and safe_path(target):
                    queue.append(prefix+target)
                elif not prepared_external:
                    missing.add(f"{rel} → {imp} (resolved as {target})")
        need(not missing, "IMPORTS", "Missing imports: " + "; ".join(sorted(missing)[:25]))
    return {"root": root or ".", "routeHint": "foundry" if foundry else "hardhat" if hardhat else "source/compiler plan",
            "solidityCompilers": plan["solidityCompilerCandidates"], "vyperCompilers": plan["vyperCompilerVersions"]}

def main():
    p = argparse.ArgumentParser()
    inputs = p.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--request", type=Path)
    inputs.add_argument("--archive", type=Path)
    p.add_argument("--out", type=Path, required=True)
    args = p.parse_args()
    start = time.monotonic()
    args.out.mkdir(parents=True, exist_ok=True)
    report = {"status": "failed", "stage": "request", "workflowCommit": os.getenv("GITHUB_SHA"),
              "runId": os.getenv("GITHUB_RUN_ID"), "limits": "Static intake only. No package code, build configs, compiler, deployer or scanner was executed."}
    try:
        if args.request:
            report["requestId"], report["source"] = source_request(args.request)
            report["stage"] = "fetch"
            archive = args.out.parent/"source.zip"
            report["gitBlob"], report["sourceReadAttempts"] = fetch(report["source"], archive)
        else:
            archive = args.archive
        report["stage"] = "checksum"
        need(archive.is_file() and archive.stat().st_size > 0, "ARCHIVE", "ZIP is absent or empty.")
        with archive.open("rb") as f:
            actual = hashlib.file_digest(f, "sha256").hexdigest()
        report.update(archiveSha256=actual, archiveBytes=archive.stat().st_size)
        need(not report.get("source") or actual == report["source"]["archiveSha256"], "CHECKSUM", "ZIP does not match its pinned digest.")
        report["stage"] = "archive"
        with zipfile.ZipFile(archive) as z:
            files, case, dirs = set(), {}, set()
            size = 0
            for member in z.infolist():
                name = member.filename.rstrip("/")
                need(safe_path(name) and not stat.S_ISLNK(member.external_attr >> 16) and not member.flag_bits & 1,
                     "ARCHIVE", f"Unsafe, encrypted, or symlink entry: {name}")
                need(name.casefold() not in case, "ARCHIVE", f"Duplicate or case-conflicting ZIP entry: {name}")
                case[name.casefold()] = name
                if member.is_dir():
                    dirs.add(name)
                else:
                    files.add(name)
                    size += member.file_size
            need(all(not any(str(parent) in files for parent in PurePosixPath(f).parents) for f in files | dirs),
                 "ARCHIVE", "A ZIP member is both a file and a parent directory.")
            need(size <= shutil.disk_usage(args.out).free, "SIZE", f"ZIP needs {size} extracted bytes, which exceeds this runner's free space.")
            need(z.testzip() is None, "ARCHIVE", "One or more ZIP entries failed CRC verification.")
            report.update(archiveEntries=len(files), declaredExtractedBytes=size)
            need(any(f.endswith((".sol", ".vy")) for f in files), "ROOT", "The ZIP contains no Solidity or Vyper source files.")
            report["stage"] = "canonical toolchain plan"
            plan_path = args.out.parent/"plan"
            run = subprocess.run([sys.executable, "-I", str(HERE/"source-toolchain-plan-v1.py"), str(archive), str(plan_path)],
                                 capture_output=True, text=True, timeout=35)
            need(run.returncode == 0, "PLAN", (run.stderr.strip().splitlines() or ["Canonical planner gave no diagnostic."])[-1][:600])
            plan = json.loads((plan_path/"toolchain-plan.json").read_text())
            need(plan["sourceZipSha256"] == actual, "CHECKSUM", "Canonical planner digest disagrees with the admitted ZIP.")
            report["stage"] = "project and compiler configuration"
            visible = {f for f in files if not set(f.split("/")) & SKIP
                        and not any(x.upper() == "ARCHIVE DO NOT USE" for x in f.split("/"))}
            report["build"] = check_build(z, visible, plan)
            root = report["build"]["root"]
            prefix = "" if root == "." else root+"/"
            warnings = plan["unsupported"]
            blockers = [item for item in warnings if not item.get("path") or
                        (item["path"].startswith(prefix) and
                         not set(item["path"][len(prefix):].split("/")) & DEPS)]
            if warnings:
                report["plannerWarnings"] = warnings[:25]
                report["plannerWarningCount"] = len(warnings)
            need(not blockers, "PLAN", json.dumps(blockers[:25], ensure_ascii=True))
        report.update(status="passed", stage="complete")
    except (CheckError, OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError, zipfile.BadZipFile, RuntimeError,
            subprocess.SubprocessError, NotImplementedError) as exc:
        code = getattr(exc, "code", "ARCHIVE" if report["stage"] == "archive" else "CONFIG")
        report.update(errorCode=code, reason=str(exc)[:3500], fix=FIX.get(code, "Inspect the stage and correct the input."))
    finally:
        report["elapsedSeconds"] = round(time.monotonic()-start, 3)
        report["exitStatus"] = int(report["status"] != "passed")
        (args.out/"report.json").write_text(json.dumps(report, indent=2, ensure_ascii=True)+"\n")
        title = "PASSED" if report["status"] == "passed" else "FAILED"
        summary = [f"# CurveYield Security phase 0 Pre Flight: {title}", "", f"Stage: {report['stage']}."]
        for k in ("reason","fix","build","plannerWarningCount"):
            if k in report:
                summary += ["", f"**{k.title()}**", "", "    "+json.dumps(report[k], ensure_ascii=True)]
        if report.get("archiveSha256"):
            summary += ["", f"ZIP SHA-256: `{report['archiveSha256']}`."]
        summary += ["", report["limits"], "A pass is not a Phase 0 compiler or deployment result."]
        (args.out/"summary.md").write_text("\n".join(summary)+"\n")
    return report["exitStatus"]

if __name__ == "__main__":
    sys.exit(main())
