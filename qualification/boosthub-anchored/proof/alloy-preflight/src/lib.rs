mod derive;
use alloy_consensus::proofs::{calculate_receipt_root, calculate_transaction_root};
use alloy_rpc_types_eth::{Block, TransactionReceipt};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};

pub fn verify(witness: &Value, anchor: &Value) -> Result<Value> {
    let blocks: Vec<Block> = serde_json::from_value(witness["headers"].clone())?;
    let receipts: Vec<Vec<TransactionReceipt>> = serde_json::from_value(witness["receipts"].clone())?;
    ensure!(!blocks.is_empty() && blocks.len() == receipts.len(), "block/receipt inventory");
    let mut expected_parent = anchor["firstParent"].as_str().context("parent")?.to_string();
    let terminal = anchor["terminal"].as_str().context("terminal")?;
    let mut expected_height = anchor["anchorHeight"].as_u64().context("height")? + 1;
    let mut last_time = 0;
    let mut tx_count = 0;
    let mut log_count = 0;
    for (block, receipts) in blocks.iter().zip(receipts.iter()) {
        let h = &block.header.inner;
        let hash = block.header.hash;
        ensure!(h.hash_slow() == hash, "header hash at {}", h.number);
        ensure!(h.parent_hash.to_string() == expected_parent && h.number == expected_height, "noncontiguous block {}", h.number);
        ensure!(h.timestamp >= last_time, "nonmonotonic timestamp");
        let full = block.transactions.as_transactions().context("need full transactions")?;
        let tx = full.iter().map(|e| e.clone().into_inner()).collect::<Vec<_>>();
        ensure!(calculate_transaction_root(&tx) == h.transactions_root, "transaction root at {}", h.number);
        let re = receipts.iter().map(|r| r.inner.clone().map_logs(|log| log.inner)).collect::<Vec<_>>();
        ensure!(calculate_receipt_root(&re) == h.receipts_root, "receipt root at {}", h.number);
        ensure!(full.len() == receipts.len(), "receipt count at {}", h.number);
        for (i, (tx, r)) in tx.iter().zip(receipts.iter()).enumerate() {
            ensure!(*tx.tx_hash() == r.transaction_hash && r.block_hash == Some(hash)
                && r.transaction_index == Some(i as u64), "receipt association at {} index {}", h.number, i);
            log_count += r.inner.logs().len();
        }
        tx_count += full.len();
        expected_parent = hash.to_string();
        expected_height += 1;
        last_time = h.timestamp;
    }
    ensure!(expected_parent == terminal, "terminal hash differs from independently read local RPC");
    let m = &witness["metadata"];
    let start = m["start"].as_u64().context("start")?;
    let end = m["end"].as_u64().context("end")?;
    let from = m["coveredFrom"].as_u64().context("from")?;
    let through = m["coveredThrough"].as_u64().context("through")?;
    let funded = m["fundedAt"].as_u64().context("funded")?;
    ensure!(end.checked_sub(start) == Some(14*86400)
        && start.checked_sub(from).unwrap_or(0)>=600
        && through.checked_sub(end).unwrap_or(0)>=600
        && through.checked_sub(from).unwrap_or(0)>=14*86400+1800
        && blocks[0].header.inner.timestamp <= from
        && last_time >= through && funded<=through, "time window");
    let derived = derive::derive(m, &blocks, &receipts)?;
    Ok(json!({"derivation":derived,"blocks":blocks.len(),"transactions":tx_count,"receipts":tx_count,"logs":log_count,"terminal":terminal}))
}


