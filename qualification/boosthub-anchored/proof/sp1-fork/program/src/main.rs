// Adapted from the official Succinct SP1 project template (d1b0924587efd7f4b6c2797d6fdd8282da71d088).
#![no_main]
sp1_zkvm::entrypoint!(main);

pub fn main() {
    let history = sp1_zkvm::io::read::<Vec<u8>>();
    let anchor = sp1_zkvm::io::read::<Vec<u8>>();
    let witness = serde_json::from_slice(&history).expect("fork witness");
    let anchor: serde_json::Value = serde_json::from_slice(&anchor).expect("fork anchor");
    let result = curveyield_alloy_preflight::verify(&witness, &anchor).expect("authenticated application result");
    let app = result["derivation"]["commitment"].as_str().expect("32-byte staking context");
    let terminal = anchor["terminal"].as_str().expect("terminal hash");
    let origin = anchor["firstParent"].as_str().expect("origin parent hash");
    let height = anchor["anchorHeight"].as_u64().expect("origin parent height");
    let mut journal = [0u8; 128];
    hex::decode_to_slice(app.trim_start_matches("0x"), &mut journal[..32]).expect("staking context");
    hex::decode_to_slice(terminal.trim_start_matches("0x"), &mut journal[32..64]).expect("execution anchor");
    hex::decode_to_slice(origin.trim_start_matches("0x"), &mut journal[64..96]).expect("origin parent");
    journal[120..128].copy_from_slice(&height.to_be_bytes());
    // The staking call obtains both anchors independently of this witness.
    sp1_zkvm::io::commit_slice(&journal);
}
