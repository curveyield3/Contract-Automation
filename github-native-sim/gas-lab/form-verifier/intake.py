"""Read one same-repository JSON form via the GitHub API as bytes; never check out a PR."""
import argparse
import base64
import json
import os
import re
import subprocess
from pathlib import Path

import form_gate

REPOSITORIES={"curveyield3/Contract-Automation"}
ACTORS={"OWNER","MEMBER","COLLABORATOR"}
PATH=re.compile(r"github-native-sim/gas-lab/forms/[a-z0-9][a-z0-9-]{0,63}/completion-index[.]json")
SHA=re.compile(r"[0-9a-f]{40}")

class Rejected(ValueError):
    pass

def command(body, head):
    if not isinstance(head,str) or not SHA.fullmatch(head) or body!="/gas-lab form "+head:
        raise Rejected("Submit exactly /gas-lab form followed by the current 40-character PR head SHA.")
    return head

def changed_form(rows):
    if not isinstance(rows,list) or len(rows)!=1 or not isinstance(rows[0],dict):
        raise Rejected("Use a same-repository PR that adds or edits only one completion-index.json form.")
    row=rows[0]; path=row.get("filename","")
    if not isinstance(path,str) or not PATH.fullmatch(path) or row.get("status") not in ("added","modified"):
        raise Rejected("Add or edit only github-native-sim/gas-lab/forms/<slug>/completion-index.json; use lowercase letters, digits and hyphens for <slug>.")
    return path

def admission(event, pr, repo):
    comment=event.get("comment",{})
    if comment.get("author_association") not in ACTORS:
        raise Rejected("Have an authorized repository member submit the form command.")
    if (pr.get("state")!="open" or pr["base"]["ref"]!="main"
        or pr["base"]["repo"]["full_name"]!=repo or pr["head"]["repo"]["full_name"]!=repo):
        raise Rejected("Use an open same-repository submission PR targeting main; fork PRs are not accepted.")
    return command(comment.get("body"),pr["head"]["sha"])

def gh(endpoint):
    try:
        cp=subprocess.run(["gh","api",endpoint],capture_output=True,timeout=12,check=True)
        return json.loads(cp.stdout)
    except (subprocess.SubprocessError,OSError,ValueError,TypeError):
        raise Rejected("GitHub could not read the submitted PR or blob. Confirm the form exists at the current PR head, then retry.") from None

def blob(repo, sha, path):
    if not PATH.fullmatch(path) or not SHA.fullmatch(sha):
        raise Rejected("Provide an approved form path at a valid immutable commit.")
    # Tree entries prove this is a regular blob, not a symlink, submodule or directory.
    prefix=f"repos/{repo}/git"
    tree=gh(f"{prefix}/commits/{sha}")["tree"]["sha"]
    names=path.split("/")
    entry=None
    for i,part in enumerate(names):
        rows=gh(f"{prefix}/trees/{tree}")
        if rows.get("truncated"):
            raise Rejected("The repository tree listing was truncated. Use the approved form path and retry after the repository tree can be read.")
        hits=[x for x in rows["tree"] if x["path"]==part]
        if len(hits)!=1:
            raise Rejected("Form not found at the pinned commit. Add the requested JSON file and submit the new head SHA.")
        entry=hits[0]
        if i<len(names)-1 and entry["type"]!="tree":
            raise Rejected("The form path must be inside regular repo directories.")
        tree=entry["sha"]
    if entry["mode"]!="100644" or entry["type"]!="blob" or entry["size"]>form_gate.MAX_BYTES:
        raise Rejected("Use a regular, non-executable JSON file no larger than 4 MiB.")
    data=gh(f"{prefix}/blobs/{entry['sha']}")
    if data["encoding"]!="base64" or data["sha"]!=entry["sha"] or data["size"]!=entry["size"]:
        raise Rejected("Form blob identity did not match GitHub's pinned tree. Submit the current head again.")
    try:
        body=base64.b64decode("".join(data["content"].split()),validate=True)
    except (TypeError,ValueError):
        raise Rejected("GitHub did not return usable JSON form bytes. Retry the pinned submission.") from None
    if len(body)!=entry["size"]:
        raise Rejected("Form size didn't match the pinned tree. Retry the submission.")
    return body,entry["sha"]

def main():
    p=argparse.ArgumentParser()
    p.add_argument("form",type=Path)
    p.add_argument("provenance",type=Path)
    p.add_argument("status",type=Path)
    a=p.parse_args()
    try:
        repo=os.environ.get("GITHUB_REPOSITORY","")
        if repo not in REPOSITORIES:
            raise Rejected("Use the approved CurveYield Contract-Automation repository.")
        trigger=os.environ.get("GITHUB_EVENT_NAME")
        event=json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes())
        pr_number=None
        if trigger=="issue_comment":
            pr_number=event["issue"]["number"]
            if type(pr_number) is not int or pr_number<=0:
                raise Rejected("Submit the command on an approved pull request.")
            prefix=f"repos/{repo}/pulls/{pr_number}"
            pr=gh(prefix)
            sha=admission(event,pr,repo)
            if pr["changed_files"]!=1:
                raise Rejected("Put the form in a separate PR with exactly one changed file.")
            path=changed_form(gh(prefix+"/files?per_page=2"))
            if gh(prefix)["head"]["sha"]!=sha:
                raise Rejected("The PR changed during intake. Resubmit with its latest head SHA.")
        elif trigger=="push" and os.environ.get("GITHUB_REF")=="refs/heads/gas-lab-form-verifier-v1":
            sha=os.environ.get("GITHUB_SHA","")
            before=event.get("before","")
            if event.get("forced") or not SHA.fullmatch(sha) or not SHA.fullmatch(before) or before=="0"*40:
                raise Rejected("Submit a normal single-file commit to the approved pilot branch.")
            diff=gh(f"repos/{repo}/compare/{before}...{sha}?per_page=2")
            if diff.get("total_commits")!=1:
                raise Rejected("Submit one form in one commit. Do not batch changes or force-push.")
            path=changed_form(diff.get("files"))
        elif trigger=="workflow_dispatch" and os.environ.get("GITHUB_REF")=="refs/heads/main":
            sha=os.environ.get("GITHUB_SHA","")
            path=os.environ.get("FORM_REVIEWED_PATH","")
        else:
            raise Rejected("Use the approved PR command or the reviewed main-branch dispatch.")
        body, blob_sha = blob(repo,sha,path)
        a.form.write_bytes(body)
        form_gate.write(a.provenance,{"repository":repo,"request_commit":sha,"path":path,"pr":pr_number,
                     "blob_sha":blob_sha,"verifier_commit":os.environ.get("GITHUB_SHA"),"run_id":os.environ.get("GITHUB_RUN_ID"),
                     "run_attempt":os.environ.get("GITHUB_RUN_ATTEMPT")})
        return 0
    except (OSError,KeyError,TypeError,ValueError,AttributeError) as e:
        action=str(e) if isinstance(e,Rejected) else "Check the approved PR, submit its current head SHA, and retry. No verdict was issued."
        form_gate.write(a.status,form_gate.receipt("INPUT_ERROR",[form_gate.issue("submission",action)]))
        return 3

if __name__=="__main__":
    raise SystemExit(main())
