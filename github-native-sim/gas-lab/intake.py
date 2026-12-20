import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

PATTERN = re.compile(r"github-native-sim/gas-lab/requests/[a-z0-9][a-z0-9-]{0,63}/request\.json")
LIMIT = 900_000

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def gh(endpoint):
    try:
        return json.loads(subprocess.check_output(["gh", "api", endpoint],
                          text=True, stderr=subprocess.DEVNULL, timeout=18))
    except (subprocess.SubprocessError, ValueError):
        raise ValueError("GitHub API read failed for the PR file list or request blob") from None

def intake(event, name, repo, default_sha, manual_path, fetch):
    if name == "issue_comment":
        require("pull_request" in event["issue"], "Command must be on a pull request")
        comment = event["comment"]
        require(comment["author_association"] in {"OWNER","MEMBER","COLLABORATOR"}, "Commenter is not an authorized collaborator")
        command = re.fullmatch(r"/gas-lab run ([a-f0-9]{40})\s*", comment["body"])
        require(command, "Expected /gas-lab run <immutable PR head SHA>")
        number = event["issue"]["number"]
        p = fetch(f"repos/{repo}/pulls/{number}")
        require(p["state"] == "open" and p["head"]["sha"] == command.group(1), "PR is closed or head has changed")
        require(p["base"]["repo"]["full_name"] == repo and p["base"]["ref"] == "main", "Wrong base")
        require(p["head"]["repo"]["full_name"] == repo, "Fork PRs cannot run this workflow")
        # Authorization binds the trusted comment actor to the exact same-repo head.
        # PR author_association is viewer-relative; never substitute it for event authority.
        require(p["changed_files"] == 1, "PR must contain exactly one request file")
        rows = fetch(f"repos/{repo}/pulls/{p['number']}/files?per_page=2")
        require(isinstance(rows, list) and len(rows) == 1, "PR changed-file list did not match")
        require(rows[0]["status"] in {"added","modified"}, "Only add/modify a request")
        path, sha = rows[0]["filename"], p["head"]["sha"]
    else:
        require(name == "workflow_dispatch", "Unsupported trigger")
        path, sha = manual_path, default_sha
    require(bool(PATTERN.fullmatch(path)), "Request path is not canonical")
    require(bool(re.fullmatch(r"[a-f0-9]{40}", sha)), "Request commit is not immutable")
    obj = fetch(f"repos/{repo}/contents/{path}?ref={sha}")
    require(obj.get("type") == "file" and obj.get("encoding") == "base64" and obj.get("path") == path, "Not a regular request document")
    data = base64.b64decode(obj["content"])
    require(0 < len(data) <= LIMIT, "Request exceeds size limit or is empty")
    if name == "issue_comment":
        require(obj.get("sha") == rows[0]["sha"], "PR changed during intake; retry exact revision")
    return data, {"path":path,"request_commit":sha,"request_sha256":hashlib.sha256(data).hexdigest()}

if __name__ == "__main__":
    try:
        data, info = intake(json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes()),
                            os.environ["GITHUB_EVENT_NAME"], os.environ["GITHUB_REPOSITORY"],
                            os.environ["GITHUB_SHA"], os.getenv("GAS_LAB_MANUAL_PATH",""), gh)
        Path(sys.argv[1]).write_bytes(data)
        Path(sys.argv[2]).write_text(json.dumps(info,indent=2)+"\n")
    except (ValueError, KeyError, OSError) as error:
        raise SystemExit(f"Intake rejected: {error}")
