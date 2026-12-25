# CurveYield Functional Qualification Evidence Report v1

A reusable **report-only** GitHub Actions workflow and offline CLI for completed, authorized ordinary functional QA evidence. It does not design, execute, replay or send transactions; it makes no RPC calls and does not generate tests. It deliberately separates local fixtures, pinned forks, actual-chain observations, historical source and unverified results. A report or green workflow is not a security verdict, public deployment approval or independent audit.

## Location and invocation

- Code and workflow: `curveyield3/Contract-Automation` **main**, `.github/workflows/functional-qualification-report-v1.yml`.
- Private input: `curveyield3/Audit-Controller` at an **exact commit**, `Functional-Qualification-Reports/inputs/<opaque-id>.json`. Write a completed authorized capture bundle to that directory using your existing private evidence pipeline. Use an opaque ID (no personal or secret information) because workflow dispatch metadata is public.
- Private output: Audit-Controller **main**, `Functional-Qualification-Reports/reports/<opaque-id>/<reporting-run-id>-<attempt>/`. Each invocation writes a new directory and verifies it after a non-force push. Existing credential selection (`scripts/select-audit-controller-token.sh`) and `AUDIT_CONTROLLER_GITHUB_TOKEN` are reused. No credential value is printed, and the public Contract-Automation workflow never uploads private evidence as Actions artifacts or writes it into the public repo. If a credential is unavailable, the workflow fails instead of publishing elsewhere.
- Dispatch from trusted Contract-Automation main using `input_id` and `source_commit` (40-character exact private input commit). Or call the reusable workflow from a separately authorized main-branch job after your simulation has durably written its evidence; pass the same inputs and existing scoped secret. No automatic trust of unrelated branches, PRs, external events or untrusted script inputs. Do not commit private data in workflow code, command arguments, logs or public Actions artifacts.

### CLI / reusable job step

`python3 functional-qualification-report/report.py --input /authorized/private/input.json --out /authorized/private/new-output-directory`

The CLI accepts a completed JSON data envelope and never accesses network or runs code from the input. If adding this to a simulation harness, append records as the harness already performs its authorized ordinary actions and readbacks. Persist partial evidence in the private input even when a qualification fails. Report only ordinary functional/deployment rehearsal data authorized for this private audience; do not include sensitive credentials, private keys, signed raw transactions or attack workflows. Input containing credential-like content is rejected without echo; retain restricted originals under their existing authorized storage and submit an appropriately scoped safe receipt bundle instead.

## Canonical data contract

`schema = curveyield-functional-qualification-input-v1` (see `example.json`, synthetic template only). `run.purpose = ORDINARY_AUTHORIZED_FUNCTIONAL_QA`. Supply `run.source.archive_sha256`, exact build identity and compiler profile, original run ID and attempt, and environment. For a `PINNED_FORK`, supply actual origin chain ID, block number and 32-byte block hash. The report only reconciles recorded provenance; it does not independently connect to that chain or prove that a declared run is genuine. Retain immutable original source/run receipt pointers in the input. Include `contracts` with stable identities, verified addresses/artifact hashes/runtime bytes when observed, `inventory` with each exact eligible/excluded function signature and explicit exclusion reason, and ordered `operations`.

For each ordinary operation use a unique ID and sequence, `kind` (`transaction`, `read`, `preflight`, `planned`), declared contract ID/signature, actual actor role, `inputs` typed raw values with units (`[]` for no inputs), `expected` outcome plus exact expected return/error when relevant, and `observed` outcome plus actual read `return`, error, receipt hash/status, measured gas, events, block/hash and immutable evidence pointer when available. A mined transaction requires actual before/after state or balance objects, gas, events (empty array if none); include state observations, event outputs, raw unit accounting, fee/reward/rounding data and checked expected/observed values. Keep admin operations in the same continuous sequence as ordinary user operations. Missing evidence remains incomplete rather than silently defaulting to zero. A deliberately expected ordinary rejection requires actual matching error identity. A preflight call is not a mined transaction. `checks` list pairs expected and observed JSON values without guessing scale. Add named limitations and exact source/F/L/D/E anchors when available. Distinct executed signatures are deduplicated against the declared inventory, separate from the number of operation instances.

Legacy `rows`, `receiptRows`, `transactions`, `reads`, and `checks` arrays or transaction receipt maps can also be retained. They are explicitly incomplete/legacy records; arrays may overlap, so no distinct transaction count or tested-function coverage is inferred without the canonical identity. Use canonical capture for new integrated qualification runs.

## Durable deliverables and review

- `normalized.json`: complete input operation content, normalized evidence status, original input digest, run/source metadata, per-contract coverage and limitations.
- `operations.jsonl`: every ordinary operation in sequence, with all inputs/returned values/errors, balances, event and comparison data supplied; failed and unexecuted rows never disappear.
- `coverage.csv`: exact function scope, tested/eligible/excluded and observed classifications.
- `report.md`: human-readable run, coverage, results and detailed operation ledger.
- `manifest.json`: byte size/SHA-256 for each output; publication context includes exact input commit/path, reporting workflow revision/run/attempt. Original input remains in immutable private Git history; output does not manufacture receipts or report itself as a security PASS. Use the final private commit as evidence reference for Security Intelligence v16.0.6 Phase 0 / R6 / R9 / R11. Do not publicly link private records or copy raw material to a public audit report without separate disclosure authority.

Local tests: `python3 -m unittest discover -s functional-qualification-report -p 'test_*.py'`. Tests are purely synthetic report-validation cases; no contracts, RPC or blockchain operation is performed.
