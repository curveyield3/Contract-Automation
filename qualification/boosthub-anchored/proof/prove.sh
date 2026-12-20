#!/usr/bin/env bash
set -euo pipefail
test "$#" = 3
alloy="$BOOSTHUB_ROOT/proof/alloy-preflight/target/release/curveyield-alloy-preflight"
sp1="$BOOSTHUB_ROOT/proof/sp1-fork/script/target/release/curveyield-sp1-fork-script"
timeout -k 5s 65s "$alloy" "$1" "$2" > "$EVIDENCE/alloy-preflight.json"
timeout -k 5s 525s "$sp1" groth16 "$1" "$2" "$EVIDENCE/alloy-preflight.json" "$3" "$BOOSTHUB_MEM"
jq -e '.sdkProofGenerated == true and .proofVerified == true and (.publicValues | length == 258)' "$3" >/dev/null
