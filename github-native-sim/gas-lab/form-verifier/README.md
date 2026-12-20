# CurveYield Gas Lab Form Verifier (v1)

This workflow is a deterministic **form-only** gate. It uses the existing Gas Lab
completion-index rules without inspecting what prose means or opening evidence
references. A passing workflow proves a specific JSON form is structurally
complete and parameter-compliant, **not** that optimization, an audit or
independent evidence review was completed.

## Submit a form without asking the operator to verify it

- Fill the existing approved Gas Lab `completion-index.json`. Submit public-safe
  material only to Contract-Automation. Do not submit private evidence, secrets,
  confidential locators or private address lists here.
- In the approved pilot branch `gas-lab-form-verifier-v1`, commit only
  `github-native-sim/gas-lab/forms/<slug>/completion-index.json`. Use a one-file
  commit whose message begins `[gas-lab-form] `. That push automatically runs
  the validator. Use one slug per run and a new commit for each correction.
- After this workflow exists on `main`, agents can open a same-repository form-only
  PR and submit `/gas-lab form <exact 40-character PR head SHA>` without requiring
  a human to grade it. The command must come from an authorized repository
  owner/member/collaborator. The PR is a form delivery channel, not something to
  merge. The existing alternative, manually dispatching a reviewed form path
  already on `main`, also works.
- Open the workflow's run summary and download `gas-lab-form-receipt`
  (`status.json` and `summary.md`, 30-day artifact retention). On rejected rows,
  fix the named field using **Why it failed** and **What to do next**. Check the
  verifier and form commit and form SHA-256 on receipts. A new submission needs
  its own receipt. Use an existing matching run if the job is already queued.
- If an agent pauses for a queued run it should save the run ID and set a
  continuation within five minutes, not have the operator chase it. If a
  submission fails, the next action is to fix and resubmit; do not tell the
  operator the form, let alone the optimization, is complete.

## What it checks

All S01–S37 have one row, PASS status, observed text and a reference; each
approved deliverable has a nonblank reference. Checks also cover contract,
function, and flow units, all unit × cost-family entries, known IDs and
dispositions, isolated and combination test fields, one consistent final
decision, integer 100-gas threshold, and arithmetic for scope-aligned gas/size
ledgers. The canonical `check_completion.py` is vendored verbatim from the
existing Gas Lab completion schema. Intake detects several missing fields at
once; when a dependent ledger fails, its first invalid rule is reported
without pretending to evaluate prose. A valid syntactically filled form can
still contain a false assertion. This gate intentionally does not attempt to
detect that.

| Result | Meaning |
| --- | --- |
| `FORM_COMPLETE` | Required sections and approved structural rules pass. |
| `FORM_INCOMPLETE` | One or more required fields or relationships fail. The job fails and preserves a fix-it receipt. |
| `INPUT_ERROR` | Invalid/missing JSON, request outside the approved lane, or a technical intake failure. The job fails and preserves next steps. |

The receipt explicitly sets `evidence_reviewed: false` and
`audit_completion_certified: false`, regardless of outcome. The workflow uses
read-only GitHub permissions, no archive/RPC keys, never checks out a form PR,
and never reads submitted references. It does not start a benchmark, edit the
source, mark an audit complete, or merge anything.
