//! Runs contracts/dialog-examples.json, which the web app tests too.

use super::*;
use serde_json::Value;

const EXAMPLES: &str = include_str!("../../../../contracts/dialog-examples.json");
const PAYLOAD: [u8; 32] = [7; 32];

fn address(env: &Env, value: &Value) -> Address {
    Address::from_str(env, value.as_str().unwrap())
}

fn revision(call: &Value) -> u64 {
    call["revision"].as_str().unwrap().parse().unwrap()
}

fn setup(examples: &Value) -> Fixture {
    let env = Env::default();
    let karim = address(&env, &examples["contact"]["address"]);
    Fixture::with_karim(env, karim)
}

fn context(fixture: &Fixture, call: &Value) -> Context {
    let env = &fixture.env;
    let function = call["function"].as_str().unwrap();
    let args = match function {
        "transfer" => {
            let amount = call["amount"].as_str().unwrap().parse().unwrap();
            return fixture.transfer(&address(env, &call["to"]), amount);
        }
        "add_contact" => (
            fixture.string(call["name"].as_str().unwrap()),
            address(env, &call["address"]),
            revision(call),
        )
            .into_val(env),
        "remove_contact" => (address(env, &call["address"]), revision(call)).into_val(env),
        _ => {
            let ready_at = call["readyAt"].as_u64().unwrap();
            (address(env, &call["to"]), ready_at).into_val(env)
        }
    };
    fixture.call(&fixture.wallet, function, args)
}

#[test]
fn accepts_every_accepted_example() {
    let examples: Value = serde_json::from_str(EXAMPLES).unwrap();
    let fixture = setup(&examples);
    for example in examples["accepted"].as_array().unwrap() {
        let call = context(&fixture, &example["call"]);
        let signature = fixture.sign(example["text"].as_str().unwrap());
        let result = fixture.check(&PAYLOAD, &signature, vec![&fixture.env, call]);
        assert_eq!(result, Ok(()), "{}", example["name"]);
    }
}

#[test]
fn gives_the_expected_verdict_for_every_edit() {
    let examples: Value = serde_json::from_str(EXAMPLES).unwrap();
    let fixture = setup(&examples);
    let accepted = examples["accepted"].as_array().unwrap();
    for edit in examples["edits"].as_array().unwrap() {
        let base = accepted
            .iter()
            .find(|example| example["name"] == edit["base"])
            .unwrap();
        let text = base["text"].as_str().unwrap().replacen(
            edit["find"].as_str().unwrap(),
            edit["replace"].as_str().unwrap(),
            1,
        );
        let call = context(&fixture, &base["call"]);
        let result = fixture.check(&PAYLOAD, &fixture.sign(&text), vec![&fixture.env, call]);
        let verdict = match result {
            Ok(()) => Value::Null,
            Err(Some(error)) => format!("{error:?}").into(),
            Err(None) => "refused by the host".into(),
        };
        assert_eq!(verdict, edit["error"], "{}", edit["name"]);
    }
}

#[test]
fn refuses_every_cut_of_an_accepted_text() {
    let fixture = Fixture::new();
    let text = Dialog::contact("Karim", "5.00").text(&PAYLOAD);
    for end in 0..text.len() {
        let result = fixture.check(
            &PAYLOAD,
            &fixture.sign(&text[..end]),
            vec![&fixture.env, fixture.transfer(&fixture.karim, 50_000_000)],
        );
        assert!(matches!(result, Err(Some(_))), "cut at {end}");
    }
}

#[test]
fn reads_a_text_up_to_2048_bytes() {
    let fixture = Fixture::new();
    let mut text = Dialog::contact("Karim", "5.00").text(&PAYLOAD);
    text.pop();
    text.push_str(r#","later":""#);
    for (length, expected) in [(2048, Ok(())), (2049, Err(Some(Error::TextTooLong)))] {
        // Two more bytes close the text.
        let filler = "x".repeat(length - text.len() - 2);
        let text = format!(r#"{text}{filler}"}}"#);
        let call = fixture.transfer(&fixture.karim, 50_000_000);
        let result = fixture.check(&PAYLOAD, &fixture.sign(&text), vec![&fixture.env, call]);
        assert_eq!(result, expected, "{length}");
    }
}

#[test]
fn writes_amounts_in_full() {
    for (units, decimals, text) in [
        (1, 7, "0.0000001"),
        (10_000_000, 7, "1.00"),
        (15_000_000, 7, "1.50"),
        (1_234_567, 7, "0.1234567"),
        (100_000_000_000, 7, "10000.00"),
        (5, 0, "5.00"),
        (50, 1, "5.00"),
        (55, 1, "5.50"),
        (1, 10, "0.0000000001"),
        (
            i128::MAX as u128,
            0,
            "170141183460469231731687303715884105727.00",
        ),
        (
            i128::MAX as u128,
            10,
            "17014118346046923173168730371.5884105727",
        ),
    ] {
        let written = crate::display::amount_text(units, decimals);
        assert_eq!(written.as_slice(), text.as_bytes());
    }
}

#[test]
fn writes_days_in_utc() {
    for (seconds, text) in [
        (0, "1970-01-01"),
        (951_782_399, "2000-02-28"),
        (951_782_400, "2000-02-29"),
        (951_868_800, "2000-03-01"),
        (1_798_761_599, "2026-12-31"),
        (1_798_761_600, "2027-01-01"),
        (4_107_542_400, "2100-03-01"),
    ] {
        assert_eq!(
            crate::display::day_text(seconds).as_slice(),
            text.as_bytes()
        );
    }
}
