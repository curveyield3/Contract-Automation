# CurveYield standalone defensive Phase 0 — main

Source revision: `22005c6df04a5d2d6660cc4bc420c20a081a2726` (original standalone branch remains unchanged). This is the main-branch copy of the source-bound preparatory collector, with Mythril removed. It preserves exact compiler preparation including Solidity 0.8.39, Slither, Wake, Semgrep, compiler advisories, Solhint, OpenZeppelin upgrade diagnostics, SMTChecker sanitized compiler diagnostics, scope inventory and source-bound evidence. No exploit reproduction, fuzzing, or deployment execution is performed.

Only required standalone collector dependencies are imported, not historical requests, controller dispatch records, campaign workflows or unrelated simulation scripts. No active request is included in the import. The existing request template and source SHA binding are preserved.

## Privacy

Contract-Automation is public. Its Actions artifacts contain the admitted source ZIP and source-bound reports. The main copy refuses private-source intake; a private collector is needed for private packages. Do not supply private access credentials to this public workflow. The original branch is not altered.

## Evidence

The main copy reports Mythril as disabled by configuration, never as successful or inapplicable. Other analyzer and build evidence requirements remain unchanged. The new cache scope does not inherit the old scanner layer. A source-only result or unavailable compiler is not a security verdict.
