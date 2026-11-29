# CurveYield Standalone Security Intelligence — clean fork v1

Source baseline: `curveyield3/Contract-Automation` @ `8e0a73c96286c25a06a1ca5fbfbb7009287a63ed` (primary source read-only).
Location: `security-intelligence-phase0/` on `machine-intelligence-audit-controller-v1`.
Dedicated workflow: `.github/workflows/security-intelligence-phase0-v1.yml`.

All previous standalone fork-specific implementations were discarded. A fresh copy of the current primary source collector, runner, taxonomy and required scripts has been made **inside** this folder. Primary files were not changed. The collector consumes an exact, SHA-verified ZIP through the existing private-source/public-execution bridge.

## Usage

Create `requests/active-request.json` from `requests/REQUEST_TEMPLATE_v1.json` with the immutable source commit, archive path and full ZIP SHA-256, then commit it to the standalone branch. Existing public source archives remain readable. Existing private archives in `curveyield3/Audit-Controller` can be referenced directly without copying them into a public repository.

The existing push trigger starts one runner job. Reusable scanner-tool layers are built and cached before any source is admitted. A trusted host step reads the exact archive using the existing `AUDIT_CONTROLLER_GITHUB_TOKEN` for the private controller repository, or the workflow read token for public source repositories. The archive stays in the ephemeral runner's temporary directory, outside the Docker build context. Only the validated, inert toolchain plan enters the per-source build. No per-source layer is exported to the shared cache or to public artifacts.

The existing collector runs inside the unchanged read-only, credential-free, network-disabled Docker sandbox, with the exact ZIP and validated toolchain plan mounted read-only. Its source-derived output and diagnostics are captured privately rather than printed in public Actions logs. The collector records available reports and each stage's actual outcome without an acceptance gate. Incomplete compilation, missing detector output and scanner failures are evidence limitations, not reasons to fail the collection workflow. The audit reviewer evaluates evidence completeness separately. No source ZIP, toolchain plan, or analysis report is uploaded through public GitHub Actions artifacts.

Evidence is published to the existing private `curveyield3/Audit-Controller` repository on `machine-intelligence-audit-controller-v1`, under `Phase 0 initialization data/<archive stem>/standalone-<requestId>/run-<runId>-attempt-<attempt>/`. This location contains the request, actual stage statuses, available native reports, diagnostics, SHA-256 evidence index and evidence ZIP. The publication step checks repository privacy, creates a single non-forced commit, and verifies each committed file's Git blob identity against its original bytes. Existing run-attempt evidence is never overwritten. The public workflow log identifies the verified private evidence commit, without printing the reports. A failed or partial analytical stage remains recorded as incomplete or partial in private status.json and the manifest. Workflow success means the available evidence was published, not that the analysis passed or the audit is complete. Actual private-publication failure remains an operational error.

Compilation private cache is disabled. Source compilation, Slither, Wake, Mythril, Semgrep with the pinned Decurity Solidity security rules, and source evidence are reported; partial native results produce warnings, never a false security verdict. Wake 4.21.0 runs its built-in Solidity detectors on source-only, isolated copies of the exact compiled source units (no source-authored Python detector plugins, wake.toml, tests or deployment). Its Solidity compilers are prepared and checksum-verified before the network-disabled collection step. Wake is not applicable to Vyper-only source; that limitation is reported explicitly.

Mythril 0.24.8 runs offline bytecode-level symbolic execution on every executable in-scope Solidity runtime artifact from the exact admitted build, using the source-bound audit-scope.json, without recompiling, onchain reads, deployment, tests or source-authored scripts. Its deliberately bounded configuration is 2 symbolic transactions, 64 maximum depth, 12 seconds execution time per contract and a 3-second SMT query bound. This is a finite static candidate-discovery scan, **not** full state-space verification or deployed-state analysis. The native report records exact contract/bytecode identity, per-contract completion, raw symbolic issues and explicit reasons for ineligible interfaces/abstract code or unresolved library links. Unlinked bytecode is never silently treated as scanned.

## Native detector evidence

The existing collector emits `SLITHER_v1.json`, `WAKE_v1.json` and `MYTHRIL_v1.json` separately. Semgrep 1.187.0 executes automatically against the in-scope source in the same isolated collector and preserves `SEMGREP_v1.json` as private remediation-review evidence; its findings are not passed to automated reproduction. The Semgrep report records its own status and coverage. `WAKE_v1.json` includes detector descriptions and source locations, impact, confidence, suppressed flags, compilation-unit coverage and errors. `PREFLIGHT_MANIFEST_v1.json` records `wakeStatus`, Wake findings and any incomplete scanner warnings; the evidence remains incomplete when Wake or Mythril fails on an eligible Solidity project. Static detections are investigation leads, never automatic confirmed vulnerabilities.

## Independent SMTChecker correctness review

The exact official npm Solidity 0.8.28 and 0.8.30 Emscripten payloads are integrity-pinned and qualified in GitHub Actions run 45831903727. Their embedded Z3 requires no external solver. The collector runs the compiler against its retained source units and scope, independently of the other scanners, with standard SMTChecker targets and both engines. The entire SMTChecker diagnostic stage shares a 180-second wall-clock budget, including the compiler-only control and process termination. An explicit 100 ms solver timeout was rejected after run 45843003283 returned a compiler system_error in every unit. The external stage deadline remains in force; inconclusive checks remain incomplete evidence. Generic compiler stage timing, CPU, memory, throttling and process-state telemetry is recorded; units not reached are explicitly reported as budget-exhausted. The evidence is `SMTCHECKER_v1.json`; it is not a security verdict or input to automated reproduction. No finding deduplicator is used.

## Scope

The standalone workflow ends after source preflight and publication of detector evidence. The failed AutoProver integration and its dedicated provider were removed; no model inference or formal proof job is part of this workflow.

## Isolation

Only the standalone fork directory and its dedicated workflow were replaced. Original primary files, other forks, shared workflows, controller records and source archives remain unchanged. No smart-contract tests or deployments are run by this reset. Previous fork history remains recoverable from Git.
