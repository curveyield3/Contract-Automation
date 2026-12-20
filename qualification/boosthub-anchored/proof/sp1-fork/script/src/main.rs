// Adapted from the official Succinct SP1 project template (d1b0924587efd7f4b6c2797d6fdd8282da71d088).
use sp1_sdk::{
    blocking::{ProveRequest, Prover, ProverClient}, include_elf, Elf,
    HashableKey, ProvingKey, SP1Stdin,
};
use std::fs;
const PROGRAM: Elf = include_elf!("curveyield-sp1-fork-program");

fn main() {
    sp1_sdk::utils::setup_logger();
    let a = std::env::args().collect::<Vec<_>>();
    if a.len()==3 && a[1]=="key" {
        let client = ProverClient::from_env();
        let pk = client.setup(PROGRAM).expect("program setup");
        fs::write(&a[2], pk.verifying_key().bytes32().to_string()).expect("store exact fork program key");
        return;
    }
    assert!(a.len()==7 && matches!(a[1].as_str(),"execute"|"groth16"), "mode witness anchor derivation output memory-kib");
    let witness = fs::read(&a[2]).expect("witness");
    let anchor = fs::read(&a[3]).expect("independently captured anchor");
    let native: serde_json::Value = serde_json::from_slice(&fs::read(&a[4]).expect("native evidence")).unwrap();
    let expected = native["verified"]["derivation"]["commitment"].as_str().unwrap();
    let terminal = native["verified"]["terminal"].as_str().unwrap();
    let anchor_fields: serde_json::Value = serde_json::from_slice(&anchor).expect("anchor JSON");
    assert_eq!(anchor_fields["terminal"].as_str().unwrap(),terminal);
    let origin = anchor_fields["firstParent"].as_str().expect("origin parent");
    let height = anchor_fields["anchorHeight"].as_u64().expect("origin parent height");
    let mut height_word = [0u8; 32];
    height_word[24..32].copy_from_slice(&height.to_be_bytes());
    let journal = [hex::decode(&expected[2..]).unwrap(),hex::decode(&terminal[2..]).unwrap(),
        hex::decode(&origin[2..]).unwrap(),height_word.to_vec()].concat();
    assert_eq!(journal.len(),128);
    let client = ProverClient::from_env();
    let mut stdin = SP1Stdin::new();
    stdin.write(&witness);
    stdin.write(&anchor);
    let (public, report) = client.execute(PROGRAM.clone(), stdin.clone()).run().expect("SP1 execution");
    assert_eq!(public.as_slice(),journal);
    let mut output=serde_json::json!({"phase":"execution", "publicValues":format!("0x{}",hex::encode(&journal)),
        "applicationProof": false,"proofVerified":false,"publicLedgerUpdated":false,
        "scope":"isolated source-bound proof candidate; staking context, terminal hash and receipt origin"});
    fs::write(&a[5],serde_json::to_vec_pretty(&output).unwrap()).unwrap();
    println!("SP1_EXECUTION_REPORT {report:?}");
    if a[1]=="execute" { return; }
    let memory: u64 = a[6].parse().expect("runner memory in KiB");
    if memory < 16_000_000 { panic!("Groth16 did not run: runner below configured 16 GB baseline"); }
    let pk = client.setup(PROGRAM).expect("program setup");
    let proof=client.prove(&pk,stdin).groth16().run().expect("genuine Groth16");
    client.verify(&proof,pk.verifying_key(),None).expect("SDK verifies proof");
    assert_eq!(proof.public_values.as_slice(),journal);
    let seal=proof.bytes();
    assert!(seal.len()>4);
    output["phase"]="groth16-source-bound".into();
    output["sdkProofGenerated"]=true.into();
    output["proofVerified"]=true.into();
    output["programVKey"]=pk.verifying_key().bytes32().to_string().into();
    output["proof"]=format!("0x{}",hex::encode(seal)).into();
    fs::write(&a[5],serde_json::to_vec_pretty(&output).unwrap()).unwrap();
}
