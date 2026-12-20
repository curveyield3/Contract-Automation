# CurveYield Gas Detection

Start with the [Gas Lab Ethereum fork baseline](https://github.com/curveyield3/Contract-Automation/actions/workflows/gas-lab.yml).
Then run this separate static discovery job; **do not** use its findings as benchmark
results or as the full candidate census. Slither, Solhint and Wake only; no Semgrep,
no transaction broadcast, no archive secrets, no source-defined build hooks.
This v1 lane scans Solidity 0.8.x, not Vyper. Unsupported inputs stay open and use
Gas Lab's manual IR/trace path; never call them scanner-covered.

## Run it

1. Freeze the exact project revision and existing compiler settings. Use
   [fixture.json](fixture.json) as the schema example: replace the source map with
   the full relevant Solidity compilation unit (including imports as inline
   strings), mark 1–8 first-party files as scope, and include relative remappings
   if needed. Do not flatten or rewrite source to fit. Split large or mixed
   compiler units into multiple sequential requests; keep a whole-project scope
   reconciliation. Requests are limited to 96 source files and 900 KB each.
2. For explicitly public-safe code only, put the JSON at
   `github-native-sim/gas-detection/requests/<slug>.json` on a source branch in
   this repo; capture its full commit SHA. Do not push private source or secrets.
   For a private project run the identical pinned commands in its authorized
   checkout and retain evidence privately. The workflow consumes JSON, not
   project code, shell hooks or remote package manifests.
3. In [Actions → CurveYield Gas Detection](https://github.com/curveyield3/Contract-Automation/actions/workflows/gas-detection.yml)
   select **Run workflow**, branch **main**, set **source_commit** to the request
   commit and **request** to the lowercase slug. CLI:
   `gh workflow run gas-detection.yml --repo curveyield3/Contract-Automation --ref main -f source_commit=<full-sha> -f request=<slug>`.
   Blank inputs run the positive fixture only. Check for an in-flight job before dispatch.
4. Download **gas-detection-evidence**, retain the GitHub run/artifact ID, archive
   digest, source commit and request digest. Check `status.json` lists all
   three engines COMPLETE; `DETECTED_NOT_BENCHMARKED` is not Gas Lab completion.
   Raw outputs, exact tool commands, exit codes, elapsed times, compiler input
   and output are retained. A timeout/setup failure is a blocker, not zero findings.
   Preserve partial results before retrying; don't re-run unchanged failures.
   Scope is anchored by path and line. Check emitted origins against the baseline;
   compiler artifacts with unresolved links/immutables are not deployed-code matches.

## Candidate admission and measurement

Use the [rule-by-rule low-impact guide](low-impact-triage.md) for all 18 enabled rules. It gives concrete no-op, sub-100 proof and mandatory-benchmark conditions, plus a copyable evidence card. A detector label is never a waiver.

One disposition per detector ID, joined to the ordinary Gas Lab candidate ledger.
Never rank by detector severity or assume a rule saves gas. For each flag,
identify the **affected actual call path(s)** and reference the baseline trace,
optimized IR or bytecode region. Prove occurrence counts on representative and
maximum legal workloads (loops, batches, repeated calls, cold/warm access and
storage transitions). Use the applicable EVM schedule. If unsure of the maximum
or whether a change can remove it, **the candidate stays mandatory**. For example:
four redundant warm reads actually removed would already cross 100 gas; a source
warning alone cannot prove they survive optimizer passes or are removable.

- **BENCHMARK:** 100+ plausible anywhere or no reliable exclusion. Freeze
  affected paths and relevant cases before testing. Run paired same-fork baselines
  and patched candidates in the [existing workflow](../gas-lab/README.md);
  resolve each declared case to exact run/artifact hash, case, operation, and
  measurement method. Include failed or losing experiments. Distinguish measured
  transaction receipts from read estimates. When conditions differ, use separate cases.
- **BELOW_THRESHOLD:** No benchmark only when a documented conservative upper
  bound is **0–99 gas** for every relevant transaction/workload, including
  repetitions and interactions. Attach the actual code/opcode and workload-bound
  evidence; no guessed numbers or compiler estimate as sole proof.
- **IDENTICAL_RUNTIME:** Show exact affected compiled executables match at
  identical settings; examine construction gas where affected, and keep separate
  byte-size-only findings if relevant.
- **PROTECTED_BEHAVIOR:** Show why this interpretation violates a protected
  effect or security invariant and no equivalent version of that hypothesis is
  applicable; document the affected observable behavior.
- **DUPLICATE:** Link a real primary candidate testing the same edit and all
  affected paths. Common rule category/line proximity is not enough.

James's end-result rule permits process changes and diagnostic wording changes,
not functional or security regressions. A wording-only difference is eligible
only when the same calls still fail under the same conditions with identical
rollback/balances/state and the same externally consumed error contract; if an
integration relies on a selector, error shape, or exact message, preserve it.
Changing event topics, value movement, security checks, or success outputs is
not a wording exception. The current paired fork runner still compares its
observations strictly; do not weaken or mislabel that check. Where permitted
diagnostic text differs, retain both raw outcomes under identical failing input
and document the explicit comparison separately.

Copy `triage-template.json` and populate every row. For BENCHMARK, `cases`
contains keys into a JSON fork index: each key maps to
`{"signal_ids":["GD-…"],"method":"FORK_MINED","run_url":"https://github.com/curveyield3/Contract-Automation/actions/runs/<id>","artifact_sha256":"<64 lowercase hex>","case":"<case id>","operation":"<op id>"}`.
For each cited case also supply the relative local `artifact_path` (ZIP, within
the fork-index directory), `fork_block`, `fork_hash`, `baseline_source_sha256`,
`candidate_source_sha256`, `target`, exact `function` signature, and
`baseline_gas`/`candidate_gas`. A losing test is valid evidence; invented or
misbound gas is not. For example, an experiment that changes only compiler
configuration must hash the reproducible build package including that changed
configuration, not just a source file. Don't change the generated register. Run:
`python3 github-native-sim/gas-detection/detect.py check candidate-register.json triage.json fork-index.json`.
The guard checks coverage of register IDs and reconciles cited successful
benchmark cases against the hashed raw paired ZIP, but does not authenticate
GitHub, decide workload completeness or prove a gas bound. Independently fetch
and reconcile provenance, verify below-threshold proof, and retain a reviewed
disposition on every exclusion. Use the full Gas Lab verifier for final coverage
and separately retain negative-path evidence. No final closure with open rows,
missing receipt reconciliation, or unverified exclusions. Scanner silence
doesn't excuse the rest of Gas Lab's call/storage/logic/system/trace census.

The measurement workflow does not compile source. Compile exact versions
upstream for bytecode, ABI, layout and IR evidence, with the same settings on
both arms unless testing compiler configuration itself. `solc` static gas
estimates are optional diagnostic signals, never acceptance evidence or a
replacement for a historical fork receipt.
