//! Runs contracts/chromium-samples.json: texts and signatures from real Chromium
//! code, approved automatically. The web app tests them too.

use super::*;
use serde_json::Value;

const SAMPLES: &str = include_str!("../../../../contracts/chromium-samples.json");
/// 5.00, the amount of every sample.
const AMOUNT: i128 = 50_000_000;

fn samples() -> Value {
    serde_json::from_str(SAMPLES).unwrap()
}

fn named<'a>(samples: &'a Value, case: &str) -> std::vec::Vec<&'a Value> {
    let found: std::vec::Vec<&Value> = samples["samples"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|sample| sample["case"] == case)
        .collect();
    assert!(!found.is_empty(), "no sample for {case}");
    found
}

fn decode(value: &Value) -> std::vec::Vec<u8> {
    let mut bytes = std::vec::Vec::new();
    let (mut buffer, mut bits) = (0u32, 0);
    for letter in value.as_str().unwrap().bytes() {
        let digit = match letter {
            b'A'..=b'Z' => letter - b'A',
            b'a'..=b'z' => letter - b'a' + 26,
            b'0'..=b'9' => letter - b'0' + 52,
            b'-' => 62,
            b'_' => 63,
            _ => panic!("not base64url"),
        };
        buffer = buffer << 6 | u32::from(digit);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            bytes.push((buffer >> bits) as u8);
        }
    }
    bytes
}

/// Joins the three parts of the captured `authenticatorData`.
fn authenticator_data(sample: &Value) -> std::vec::Vec<u8> {
    let parts = &sample["authenticator"];
    let mut data = decode(&parts["rpIdHash"]);
    data.push(parts["flags"].as_u64().unwrap().try_into().unwrap());
    let count: u32 = parts["signCount"].as_u64().unwrap().try_into().unwrap();
    data.extend(count.to_be_bytes());
    data
}

/// A wallet owned by the samples' key, on the page that opened their dialogs.
fn setup(samples: &Value) -> Fixture {
    let env = Env::default();
    let spki = decode(&samples["publicKeySpki"]);
    // The uncompressed point ends the SPKI encoding.
    let owner = BytesN::from_array(&env, spki[spki.len() - 65..].try_into().unwrap());
    let requested = &samples["samples"][0]["requested"];
    let text = |value: &Value| String::from_str(&env, value.as_str().unwrap());
    let site = Site {
        icon: text(&requested["instrument"]["icon"]),
        origin: text(&requested["origin"]),
        rp_id: text(&requested["rpId"]),
    };
    let karim = Address::generate(&env);
    Fixture::with_owner(env, karim, owner, site)
}

fn check(fixture: &Fixture, sample: &Value, call: Context) -> Result<(), Option<Error>> {
    let env = &fixture.env;
    let signature = Signature {
        authenticator_data: Bytes::from_slice(env, &authenticator_data(sample)),
        client_data_json: Bytes::from_slice(env, sample["text"].as_str().unwrap().as_bytes()),
        signature: BytesN::from_array(env, &decode(&sample["signatureLowS"]).try_into().unwrap()),
    };
    // The page drew a random challenge, which stands for the authorization hash.
    let payload = decode(&sample["requested"]["challenge"]);
    fixture.check(&payload.try_into().unwrap(), &signature, vec![env, call])
}

/// The address of the samples that are not for a contact.
fn unknown_address(fixture: &Fixture, samples: &Value) -> Address {
    let full = named(samples, "full-address")[0];
    Address::from_str(
        &fixture.env,
        full["requested"]["payeeName"].as_str().unwrap(),
    )
}

/// Requires each sample of `case` to authorize only `AMOUNT` to `payee`.
fn accepts_only(fixture: &Fixture, samples: &Value, case: &str, payee: &Address, other: &Address) {
    for sample in named(samples, case) {
        let name = &sample["name"];
        let verdict = |to, amount| check(fixture, sample, fixture.transfer(to, amount));
        assert_eq!(verdict(payee, AMOUNT), Ok(()), "{name}");
        assert_eq!(
            verdict(payee, AMOUNT + 1),
            Err(Some(Error::WrongAmount)),
            "{name}"
        );
        assert_eq!(
            verdict(other, AMOUNT),
            Err(Some(Error::WrongPayee)),
            "{name}"
        );
    }
}

#[test]
fn accepts_a_contact_signed_by_chromium() {
    let samples = samples();
    let fixture = setup(&samples);
    let other = unknown_address(&fixture, &samples);
    accepts_only(&fixture, &samples, "contact", &fixture.karim, &other);
}

#[test]
fn accepts_a_split_address_signed_by_chromium() {
    let samples = samples();
    let fixture = setup(&samples);
    let payee = unknown_address(&fixture, &samples);
    accepts_only(&fixture, &samples, "split-address", &payee, &fixture.karim);
}

#[test]
fn refuses_a_full_address_on_one_line() {
    let samples = samples();
    let fixture = setup(&samples);
    let payee = unknown_address(&fixture, &samples);
    for sample in named(&samples, "full-address") {
        let result = check(&fixture, sample, fixture.transfer(&payee, AMOUNT));
        assert_eq!(result, Err(Some(Error::WrongPayee)), "{}", sample["name"]);
    }
}

#[test]
fn refuses_the_signature_of_another_sample() {
    let samples = samples();
    let fixture = setup(&samples);
    let contacts = named(&samples, "contact");
    let mut swapped = contacts[0].clone();
    swapped["signatureLowS"] = contacts[1]["signatureLowS"].clone();
    let result = check(&fixture, &swapped, fixture.transfer(&fixture.karim, AMOUNT));
    assert_eq!(result, Err(None));
}
