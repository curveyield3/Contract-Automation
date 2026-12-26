# CurveYield standalone defensive Phase 0 — main

Source revision: `22005c6df04a5d2d6660cc4bc420c20a081a2726` (original standalone branch remains unchanged). This is the main-branch copy of the source-bound preparatory collector, with Mythril removed. It preserves exact compiler preparation including Solidity 0.8.39, Slither, Wake, Semgrep, compiler advisories, Solhint, OpenZeppelin upgrade diagnostics, SMTChecker sanitized compiler diagnostics, scope inventory and source-bound evidence. No exploit reproduction, fuzzing, or deployment execution is performed.

Only required standalone collector dependencies are imported, not historical requests, controller dispatch records, campaign workflows or unrelated simulation scripts. No active request is included in the import. The existing request template and source SHA binding are preserved.

## Privacy

Contract-Automation is public. Its Actions artifacts contain the admitted source ZIP and source-bound reports. Verify the publication audience before submitting source. The original branch is not altered.

## Evidence

The main copy reports Mythril as disabled by configuration, never as successful or inapplicable. Other analyzer and build evidence requirements remain unchanged. The new cache scope does not inherit the old scanner layer. A source-only result or unavailable compiler is not a security verdict.

## Canonical private Phase 0 workflow

The actual workflow used by successful run 51624570158 attempt 2 (CYD V38) was `.github/workflows/private-phase0-source-review-v1.yml`. Its source bytes were unchanged at the 22005c6d compiler-cache repair. The main copy uses that exact private wrapper with Mythril-specific gates removed, main branch routing, and the separate main cache scope. It retains the same named stages, immutable private controller request, configured Audit-Controller credential, source-blind image build, isolated compiler, sanitized public progress, and private durable evidence push. The standalone public wrapper is separate; private source reviews use the private wrapper.
