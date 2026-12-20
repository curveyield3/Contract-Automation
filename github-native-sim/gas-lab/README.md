# Gas Lab Ethereum Fork — canonical automation lane

**Workflow:** [Gas Lab Ethereum Fork](https://github.com/curveyield3/Contract-Automation/actions/workflows/gas-lab.yml)
(`.github/workflows/gas-lab.yml`). This runner measures approved compiled
bytecode against Ethereum mainnet archive state using Anvil and only mines
transactions locally. It does not build Solidity or Vyper, publish contracts,
sign with a real key, or certify Gas Lab's full preservation/coverage gates.

## Agent trigger: exact steps

1. Check Actions and existing PRs for this same request, target and inputs.
   Reuse an active run. This runner is single-flight for Ethereum: no duplicate
   request while one is pending, no `run_id`-scoped isolation. Check the
   canonical workflow is present on `main` before submitting a request.
2. Compile/verify the exact baseline and candidate in the authorized source
   environment. Pin mainnet chain ID 1, block number and hash; confirm the
   active EVM fork at that block. Use SHA-256 of decoded deployed bytecode
   (not of the hex string) for each live dependency/override. Record actual
   toolchain, source archive hashes, ABI inventory and constructors separately.
3. **Public-data gate:** this repository, PR artifacts, calldata, source
   digests and results may be visible publicly. Use only inputs and derived
   outputs explicitly cleared for this audience. Do not put restricted
   contracts, proprietary bytecode, credentials, signatures or private
   addresses/results in a request. For restricted inputs stop and use an
   authorized private lane instead, not a public workaround.
4. Create a **same-repository** branch from main named e.g.
   `gas-lab-request/<slug>`. Add **only** one regular file,
   `github-native-sim/gas-lab/requests/<slug>/request.json`, with lowercase
   alphanumeric/hyphen slug of length 1–64. Open a PR to `main` from the
   same repo; do not merge a request PR. Its creator must be an owner,
   member or collaborator. An authorized owner, member or collaborator posts
   exactly `/gas-lab run <full 40-character PR head SHA>` as a PR comment.
   PR creation alone does not run anything. On any commit change, resolve the
   new head and use a new command after checking single-flight; stale commands
   are rejected. No label, workflow edit, private key or manual button.
   If GitHub skips the run on actor admission/event permissions, inspect
   the PR event; do not widen permissions or bypass actor admission.
5. Find the run under the workflow above, filtered to
    `issue_comment`. This event's run SHA is the trusted default-branch SHA rather
   than PR head; verify the artifact's `intake.json` matches the exact PR
   head commit and request SHA-256, not just the run SHA shown by Actions.
   Operator CLI, if already authorized:
   `gh run list -R curveyield3/Contract-Automation --workflow gas-lab.yml --event issue_comment --limit 20`;
   `gh run view RUN_ID -R curveyield3/Contract-Automation`;
   `gh run download RUN_ID -R curveyield3/Contract-Automation -n gas-lab-evidence`.
   GitHub connector: fetch run jobs/logs/steps and artifact list, then
   download the exact `gas-lab-evidence` ID. Don't repeatedly dispatch if the
   connector can't yet see the existing run. If available, manual dispatch
   is only for a previously reviewed canonical request path already on main.
6. Read `status.json`, `intake.json`, `observations.jsonl` and
   `comparisons.csv` and case-local `payer-totals.json`; preserve them in the authorized receipt location before
   cutoff. Confirm pinned chain/block/hash, expected source hashes and exact
   live bytecode identities, both ordered arms, exact gas and raw-state rows.
   `MEASURED_SHARD` means only the submitted shard passed declared parity.
   It is not full ABI coverage, optimized source verification, or security
   sign-off. Reconcile against the plugin's full report. Compare receipts
   only within matching state/method, never sum read estimates into paid totals.
   On failure retain partial evidence and diagnose the failing case/arm/step
   and status before one corrected retry. When evidence is secured and no retry
   is pending, close the trace-only PR and delete the branch.

## Request shape (sole PR file)

```json
{
  "schema": "curveyield-gas-lab/v1",
  "chain_id": 1,
  "block": 1,
  "block_hash": "<0x plus exact 64 hex characters; replace placeholder>",
  "hardfork": "prague",
  "live_code_sha256": {},
  "variants": {
    "baseline": {"source_sha256": "<64 lowercase hex>"},
    "candidate": {"source_sha256": "<64 lowercase hex>", "runtime_overrides": {}}
  },
  "cases": [{
    "id":"example",
    "steps":[{
      "id":"probe", "function":"decimals()", "kind":"read", "payer":"none",
      "from":"0x0000000000000000000000000000000000000001",
      "to":"0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
      "data":"0x313ce567",
      "expect":"success",
      "output":"0x0000000000000000000000000000000000000000000000000000000000000006"
    }]
  }]
}
```

This schematic example is not executable at block 1. Replace every placeholder,
pick a verified after-deployment block and active fork, add actual SHA-256 code
bindings, and use realistic production actors/paths. Fork names accepted by
the pinned runner: paris, shanghai, cancun, prague, osaka. If the actual
fork is not supported, the runner is blocked; don't substitute a different fork.

- **Existing deployments:** `live_code_sha256` maps lowercase bound addresses
  to original runtime SHA-256, including applicable proxy and implementation.
  Baseline is unmodified live fork state. `runtime_overrides` may exist only on
  the candidate and maps already bound addresses to exact linked candidate
  EVM runtime hex. Eligible only when the target's already-initialized layout
  and semantics are preserved; no constructor/deployment gas claims from
  an override. Evidence binds before/after code bytes but source digest is
  requester-declared; match it against compiler outputs separately.
- **Constructor runs:** `kind:"deploy"` omits `to`, binds
  `expect_created` to the expected sandbox CREATE address, and supplies
  fully linked `baseline_data` and `candidate_data` initcode plus encoded
  constructor inputs. Mint/fund/setup only through normal existing calls
  and authorized fork actors. Include constructor, initializer, and required
  configuration transactions if they are needed to price deployment fairly.
  Reference deterministic addresses in subsequent steps. Do not compare
  dry-run returned runtime code for equality after a successful deploy.
- **Write:** use `kind:"write"`, required `payer` (`user`, `keeper`,
  `setup`), caller already funded at the selected block, and pre-encoded
  `data` matching both arms. Declare `value` in wei and `gas` as integer
  if needed. The runner pins mined timestamps as previous block time plus
  `advance_seconds` (default 1) per write and fixes base fee to the fork
  block value for matching. Return/revert preview is read before mining; do
  not infer exact mined return data for a time-sensitive path from the preview
  alone. Use measured receipt events and before/after predicates for evidence.
  The sandbox impersonates only the declared sender. No private
  keys. `expect:"revert"` additionally requires exact `output` revert bytes
  from pre-execution call; mined status is checked independently. If the
  node rejects submission without mining, record a blocker rather than a
  revert gas measurement. Source-level error semantics still need review.
- **Before/after required on every write/deploy.** Each is an array of
  observations `{"id":"want","kind":"call","address":"<token>","data":"<balanceOf(address) ABI hex>","equals":"<optional exact ABI hex>"}`.
  Other kinds: `balance` for raw native ETH, and `storage` with exact 32-byte
  `slot`. Use token balance plus state that matters (shares, fees, allowances,
  owners, backing, reward debt). Never compare raw gas-payer ETH as a protected
  asset without explicitly accounting for gas and nonce separately.
- Each case has its own reset per arm and follows ordered steps. Paid
  measurements use `gasUsed` from mined local fork receipts; view estimates
  are separate. Use separate cases for first use, steady usage and warranted
  guards. Read revert cases have no quoted gas. Successful operation logs,
  matched observations and dry-call return data are compared; deploy bytecode
  may differ while CREATE address and declared state must match.
- Limit 12 cases per shard, 12 operations per case, 8 probes per before/after
  set, request file 900,000 bytes, job 5 minutes. Split slow suites into small
  sequential shards and cover every selector and critical flow across them.
  Record dry-run and actual receipt separately; proof of audit/security,
  complete function inventory, objective screening, and full-set winner remain
  Gas Lab report duties. Artifacts expire after 30 days; export promptly.

## Runner security model

`pull_request_target` checks out only the trusted default-branch event SHA and runs its
pinned tools. It reads one immutable PR-head JSON blob through the GitHub API,
not PR code, actions, scripts, URLs or packages. The archive RPC is for read
access and local fork hydration; transaction methods are hardwired to
loopback in the runner. Do not change the requester authorization or add
untrusted checkout/hooks to the privileged job. Artifacts contain only public
inputs cleared for this audience; the archive credential and private keys
are not stored or printed.
