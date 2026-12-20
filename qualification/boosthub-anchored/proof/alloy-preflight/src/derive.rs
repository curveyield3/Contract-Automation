//! CurveYield application logic for the existing isolated fork witness lane.
//! Ethereum consensus/receipt verification remains in the pinned Alloy caller.
//! Scope: starts before a freshly created staking proxy, not an imported census.
use alloy_primitives::{keccak256, Address, B256, U256};
use alloy_rpc_types_eth::{Block, TransactionReceipt};
use alloy_sol_types::SolValue;
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn string<'a>(m: &'a Value, k: &str) -> Result<&'a str> {
    m[k].as_str().with_context(|| format!("missing {k}"))
}
fn num(m: &Value, k: &str) -> Result<u64> {
    m[k].as_u64().with_context(|| format!("missing {k}"))
}
fn word(data: &[u8], n: usize) -> Result<U256> {
    Ok(U256::from_be_slice(data.get(n * 32..(n + 1) * 32).context("ABI word")?))
}
fn address(topic: &B256) -> Address { Address::from_slice(&topic.as_slice()[12..]) }
type Cutoff = (u64, B256, B256);
fn cutoff(value: &Value, blocks: &[Block], timestamp: u64) -> Result<Cutoff> {
    let number = num(value, "number")?;
    let hash: B256 = string(value, "hash")?.parse()?;
    let proposal = string(value, "proposal")?.parse()?;
    let header = blocks.iter().find(|b| b.header.inner.number == number).context("cutoff block")?;
    ensure!(header.header.hash == hash && header.header.inner.timestamp == timestamp, "cutoff time or hash");
    Ok((number, hash, proposal))
}

pub fn derive(m: &Value, blocks: &[Block], receipts: &[Vec<TransactionReceipt>]) -> Result<Value> {
    ensure!(m["kind"] == "isolated-Anvil-Ethereum", "only fresh proxy on the isolated fixture");
    let staking: Address = string(m, "staking")?.parse()?;
    let ledger: Address = string(m, "ledger")?.parse()?;
    let want: Address = string(m, "want")?.parse()?;
    let hub: Address = string(m, "hub")?.parse()?;
    let distributor: Address = string(m, "distributor")?.parse()?;
    let admin: Address = string(m, "feeReceiver")?.parse()?;
    let period = U256::from(num(m, "period")?);
    let start = num(m, "start")?;
    let end = num(m, "end")?;
    let after = num(m, "submitAfter")?;
    let from = num(m, "coveredFrom")?;
    let through = num(m, "coveredThrough")?;
    let funded_at = num(m, "fundedAt")?;
    ensure!(end.checked_add(3600) == Some(after) && funded_at <= through, "ledger window coordinates");
    let opening = cutoff(&m["cutoffOpening"], blocks, start)?;
    let closing = cutoff(&m["cutoffClosing"], blocks, end)?;
    let series: B256 = string(m, "series")?.parse()?;
    let window = keccak256((series,period,start,end,after,from,through,opening,closing).abi_encode_params());
    let window_expected: B256 = string(m, "publicWindowDigest")?.parse()?;
    ensure!(window == window_expected, "window committed on fork");
    let transfer = keccak256(b"Transfer(address,address,uint256)");
    let harvest = keccak256(b"Harvested(uint256,uint256,bytes32)");
    let bounty_event = keccak256(b"ClaimBounty(address,uint256,uint256)");
    let fee_config = keccak256(b"HarvestSettings(uint256,uint256,address,uint256)");
    let mut balances = BTreeMap::<Address,U256>::new();
    let mut lows = None;
    let mut funding = None;
    let mut bps = U256::ZERO;
    for (block, block_receipts) in blocks.iter().zip(receipts) {
        let ts = block.header.inner.timestamp;
        if ts > through { break }
        if ts >= start && lows.is_none() { lows = Some(balances.clone()); }
        for receipt in block_receipts {
            let logs = receipt.inner.logs();
            let mut paid = None;
            let mut bounty = U256::ZERO;
            let mut caller = Address::ZERO;
            let mut moved = Vec::<(Address,Address,U256)>::new();
            let mut minted = U256::ZERO;
            for log in logs {
                let topics = log.inner.topics();
                let Some(topic) = topics.first() else { continue };
                let emitter = log.inner.address;
                let data = log.inner.data.data.as_ref();
                if *topic == transfer && (emitter == staking || emitter == want) {
                    ensure!(topics.len() == 3 && data.len() == 32, "Transfer shape");
                    let (sender, receiver, amount) = (address(&topics[1]),address(&topics[2]),word(data,0)?);
                    if emitter == want { moved.push((sender,receiver,amount)); continue }
                    if sender == Address::ZERO && receiver == staking {
                        minted = minted.checked_add(amount).context("escrow mint")?;
                    }
                    if sender == receiver { continue }
                    if sender != Address::ZERO {
                        let old = balances.entry(sender).or_default();
                        *old = old.checked_sub(amount).context("opening census underflow")?;
                        if ts >= start && ts < end {
                            if let Some(low) = lows.as_mut().and_then(|rows|rows.get_mut(&sender)) {
                                *low = (*low).min(*old);
                            }
                        }
                    }
                    if receiver != Address::ZERO {
                        let old = balances.entry(receiver).or_default();
                        *old = old.checked_add(amount).context("receipt balance")?;
                    }
                } else if emitter == staking && *topic == harvest {
                    ensure!(topics.len()==1 && data.len()==96, "Harvested shape");
                    if word(data,1)? == period {
                        ensure!(paid.is_none(), "multiple funding events in receipt");
                        paid = Some((word(data,0)?,B256::from_slice(&data[64..96])));
                    }
                } else if emitter == staking && *topic == bounty_event {
                    ensure!(topics.len()==3 && data.len()==32, "bounty shape");
                    if U256::from_be_slice(topics[2].as_slice()) == period {
                        ensure!(caller == Address::ZERO, "duplicate bounty");
                        caller = address(&topics[1]);
                        bounty = word(data,0)?;
                    }
                } else if emitter == staking && *topic == fee_config {
                    ensure!(data.len()==128, "fee configuration shape");
                    bps = word(data,1)?;
                }
            }
            if let Some((gross,digest)) = paid {
                ensure!(funding.is_none() && funded_at == ts && gross > U256::ZERO, "unique funding timestamp");
                let net = gross.checked_sub(bounty).context("funding bounty greater than payout")?;
                ensure!(minted == net && moved.contains(&(distributor,hub,gross))
                    && moved.contains(&(hub,staking,gross)) && moved.contains(&(staking,hub,net)), "funding route or net escrow");
                if !bounty.is_zero() { ensure!(moved.contains(&(staking,caller,bounty)), "bounty transfer"); }
                funding = Some((gross,bounty,digest,block.header.inner.number));
            }
        }
    }
    let mut lows = lows.context("missing qualifier")?;
    lows.remove(&staking); // escrow is tracked for transfer reconciliation, never gets an allocation.
    let mut total = U256::ZERO;
    let mut packed = Vec::new();
    for (a,amount) in lows.iter().filter(|(_,val)| !val.is_zero()) {
        if amount.bit_len() > 96 { bail!("qualifying balance does not fit ledger row") }
        total = total.checked_add(*amount).context("qualifying total")?;
        packed.push((U256::from_be_slice(a.as_slice()) << 96) | *amount);
    }
    let expected_total: U256 = string(m,"expectedTotal")?.parse()?;
    ensure!(total == expected_total, "aggregate qualifying total");
    let evidence = (period,total,packed).abi_encode_params();
    ensure!(format!("0x{}", alloy_primitives::hex::encode(&evidence)) == string(m,"expectedEvidence")?, "exact independently derived packed rows");
    let (gross,bounty,digest,funded_block) = funding.context("no authenticated, funded Want transfer")?;
    let key: B256 = string(m,"fundingKey")?.parse()?;
    // Scope: first funding in a fresh fixture, whose previous funding digest is zero.
    let computed_digest = keccak256((B256::ZERO,period,key,gross,bounty,U256::from(funded_block),U256::from(funded_at)).abi_encode_params());
    let expected_digest: B256 = string(m,"fundingDigest")?.parse()?;
    ensure!(computed_digest == digest && digest == expected_digest, "funding digests");
    let fee = gross.checked_mul(bps).context("fee amount")? / U256::from(10000);
    let expected_fee: U256 = string(m,"fee")?.parse()?;
    ensure!(fee == expected_fee, "Want fee from authenticated configuration event");
    let commitment = keccak256((U256::from(1),staking,ledger,U256::from(funded_at),window,key,gross,bounty,fee,admin,keccak256(&evidence)).abi_encode_params());
    let reference: B256 = string(m,"expectedCommitment")?.parse()?;
    ensure!(commitment == reference, "exact staking commitment");
    Ok(json!({"commitment":commitment.to_string(),"qualifyingTotal":total.to_string(),"gross":gross.to_string(),
        "firstFundingBlock":funded_block,"wallets":lows.iter().filter(|(_,a)|!a.is_zero()).count(),
        "openingBlock":opening.0,"closingBlock":closing.0,"phase":"native authenticated fork derivation; not an SP1 proof"}))
}

