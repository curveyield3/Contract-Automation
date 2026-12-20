#!/usr/bin/env bash
set -euo pipefail
cd "$BOOSTHUB_ROOT/benchmark"
timeout -k 5s 70s npm ci --ignore-scripts --no-audit --no-fund
timeout -k 5s 55s vyper --evm-version paris -f abi,bytecode,bytecode_runtime ../src/StakeDAOGaugeOwed.vy > gauge.jsonl
timeout -k 5s 55s node compile.mjs | tee "$EVIDENCE/compile.log"
sha256sum ../src/* ../BoostHub/contracts/BoostHub.sol "$BOOSTHUB_ROOT/proof/sp1-fork/"{program,script}/Cargo.lock > "$EVIDENCE/source.sha256"
export TEST_CHAIN=ethereum PORT=8766 FORK_BLOCK=26653878 FORK_HASH=0xf5a02aed9a5a4e845cf1617a1d05bd58c9643acf4efb5046c00bc32dab5b2cec GAUGE=0x7f50786A0b15723D741727882ee99a0BF34e3466
export FORK_SOURCE_MODE=anchored-public-qualification-candidate FORK_OFFICIAL_SP1=0xb69f2584CBcFf99a58C4e7002E8b89Af54a6f4e2 FORK_OFFICIAL_SP1_VERSION=v6.1.0
for endpoint in https://eth-mainnet.public.blastapi.io https://mainnet.gateway.tenderly.co https://rpc.mevblocker.io https://eth.drpc.org; do
  got="$(timeout 12s cast block "$FORK_BLOCK" --rpc-url "$endpoint" --json 2>/dev/null | jq -r .hash || true)"
  printf '%s %s\n' "$endpoint" "$got" | tee -a "$EVIDENCE/rpc-probes.txt"
  if [[ "$got" == "$FORK_HASH" ]]; then
    anvil --host 127.0.0.1 --port "$PORT" --chain-id 1 --fork-url "$endpoint" --fork-block-number "$FORK_BLOCK" > "$EVIDENCE/anvil.log" 2>&1 &
    pid=$!; trap 'kill "$pid" 2>/dev/null || true' EXIT
    for _ in {1..12}; do
      if [[ "$(timeout 2s cast chain-id --rpc-url "http://127.0.0.1:$PORT" 2>/dev/null || true)" == 1 ]]; then break 2; fi
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    tail -10 "$EVIDENCE/anvil.log" | tee -a "$EVIDENCE/anvil-startup-errors.log"
    kill "$pid" 2>/dev/null || true
    unset pid
  fi
done
test -n "${pid:-}" || { echo "No public archive endpoint produced a live pinned Anvil fork"; exit 2; }
timeout -k 5s "${FORK_TIMEOUT:-150}s" node capture-fork.mjs 2>&1 | tee "$EVIDENCE/fork.log"
test -s "$EVIDENCE/fork-history-summary.json"
if [[ -n "${REVIEWED_FORK_PROVER:-}" ]]; then
  jq -e 'select(.proofGenerated == true and .publicLedgerUpdated == true and .fullExits == 5)' "$EVIDENCE/mock-claim-result.jsonl"
fi
