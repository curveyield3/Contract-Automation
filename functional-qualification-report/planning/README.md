# Balanced ordinary functional qualification planning

This data-only companion to the functional evidence reporter plans an explicitly reviewed set of ordinary isolated-fixture scenarios. It does not inspect networks, execute transactions, discover functions, or create an execution workflow.

- Each approved ordinary scenario appears once in the directed baseline. An explicitly repeatable successful transaction receives four or five valid seeded repetitions.
- Only declared fixture-only scenarios can be admitted; roles, preconditions, input ranges/tuples and dependencies must be provided by the caller. Directed expected business-rule rejections are never randomized.
- Scenario and function counts, skipped reasons, and target shortfall are explicit. A minimum target of 1,000 cannot justify duplicate scenarios or counting reads as transactions.
- The output is **planned**, never proof of actual execution. Actor native/token funding, allowances, role membership, dependency identity, and actual valid inputs require verification by the separately reviewed fixture test.
- No public transactions or arbitrary target selection.

Run the synthetic planner unit tests with `node --test balanced-ordinary-schedule.test.cjs`. Invoke the exported `plan(manifest,{seed:20261225,target:1000})` from an approved local planning context; archive real manifests and receipts privately through the existing functional qualification evidence workflow.

## Relevant reads only

A transaction can declare approved `contextReads.preflight` and `contextReads.readback` descriptors. Each is retained directly on its corresponding planned transaction, including approved literal inputs, meaningful purpose, and role; contextual reads never contribute to the transaction count and are not independently randomized. Standalone read scenarios must be explicitly classified as one-time fixture initialization or metadata with fixed inputs, a stated purpose, and successful expected outcome. Unlinked reads are not admitted.
