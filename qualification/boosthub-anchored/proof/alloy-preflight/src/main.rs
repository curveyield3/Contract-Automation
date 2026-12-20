use curveyield_alloy_preflight::verify;
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{env, fs};

fn main() -> Result<()> {
    let args = env::args().collect::<Vec<_>>();
    let data: Value = serde_json::from_str(&fs::read_to_string(args.get(1).context("witness file")?)?)?;
    let anchor: Value = serde_json::from_str(&fs::read_to_string(args.get(2).context("anchor file")?)?)?;
    let verified = verify(&data, &anchor)?;
    let mut rejected = Vec::new();
    let mut assert_rejected = |sample: Value, label: String| -> Result<()> {
        let err = verify(&sample, &anchor).err().context(format!("unexpected acceptance: {label}"))?;
        rejected.push(json!({"case":label,"reason":err.to_string()}));
        Ok(())
    };
    let with_receipts = data["receipts"].as_array().context("receipt blocks")?;
    for (i, block) in with_receipts.iter().enumerate().filter(|(_, b)| b.as_array().map(|a| !a.is_empty()).unwrap_or(false)).take(8) {
        let mut copy = data.clone();
        copy["receipts"][i].as_array_mut().context("receipt block")?.pop();
        assert_rejected(copy, format!("omit receipt from block {i}"))?;
        let mut copy = data.clone();
        let status = block[0]["status"].as_str().context("status")?;
        copy["receipts"][i][0]["status"] = json!(if status=="0x1" {"0x0"} else {"0x1"});
        assert_rejected(copy, format!("change receipt status one bit in block {i}"))?;
    }
    for i in [2,4,6,8] {
        let mut copy = data.clone();
        let t = copy["headers"][i]["timestamp"].as_str().context("timestamp")?;
        let n = u64::from_str_radix(t.trim_start_matches("0x"), 16)?;
        copy["headers"][i]["timestamp"] = json!(format!("0x{:x}",n^1));
        assert_rejected(copy, format!("change header timestamp one bit in block {i}"))?;
    }
    ensure!(rejected.len()==20,"expected 20 host-side cases");
    println!("{}", serde_json::to_string_pretty(&json!({"verified":verified,"rejectedHostWitnesses":rejected,"applicationProof":false,"scope":"native official Alloy preprocessing; no zkVM, no public ledger activation"}))?);
    Ok(())
}
