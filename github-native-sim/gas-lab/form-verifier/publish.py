"""Produce durable, actionable form status and the GitHub run summary."""
import argparse
import html
import json
import os
from pathlib import Path

from form_gate import issue, receipt, write

def publish(directory, summary=None):
    output=directory/"status.json"
    if output.is_file():
        status=json.loads(output.read_text(encoding="utf-8"))
    else:
        status=receipt("INPUT_ERROR", [issue("workflow","Open the first failed job step, fix intake or the validator failure, then resubmit the same form revision if its inputs are unchanged.",
            "The job stopped before it could produce a form receipt.")])
        write(output,status)
    safe=lambda v:html.escape(str(v)).replace("|","&#124;").replace("\n"," ").replace("\r"," ")
    lines=["# Gas Lab form validation","",f"**{safe(status['status'])}**", "",
           "Only the approved form rules were checked. No submitted explanation or evidence was graded or authenticated.",
           "This receipt is not an audit or a declaration that the optimization work is complete.",""]
    if status.get("input_sha256"):
        lines.extend([f"Form SHA-256: `{safe(status['input_sha256'])}`",""])
    if status.get("submission",{}).get("request_commit"):
        lines.extend([f"Form commit: `{safe(status['submission']['request_commit'])}`",""])
    if status["issues"]:
        lines += ["| Field | Why it failed | What to do next |","| --- | --- | --- |"]
        for i in status["issues"]:
            lines.append(f"| {safe(i['field'])} | {safe(i.get('reason','Form rule failed.'))} | {safe(i['next_action'])} |")
        lines.extend(["","When the form is corrected, submit its updated head SHA. Do not keep the old receipt as the current verdict.",""])
    else:
        lines.extend(["All required form sections and approved field rules passed.",""])
    text="\n".join(lines)
    (directory/"summary.md").write_text(text,encoding="utf-8")
    if summary:
        with summary.open("a",encoding="utf-8") as f:
            f.write(text+"\n")
    return status

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory",type=Path)
    a=p.parse_args()
    summary=os.environ.get("GITHUB_STEP_SUMMARY")
    publish(a.directory,Path(summary) if summary else None)
