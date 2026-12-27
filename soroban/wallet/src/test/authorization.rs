use super::*;
use soroban_sdk::{testutils::MuxedAddress as _, token::TokenClient, MuxedAddress};

const FIVE: i128 = 50_000_000;

#[test]
fn pays_a_contact_and_an_unknown_address_through_the_host() {
    let fixture = Fixture::new();
    let token = TokenClient::new(&fixture.env, &fixture.usd);
    let stranger = Address::generate(&fixture.env);
    for (to, dialog) in [
        (&fixture.karim, Dialog::contact("Karim", "5.00")),
        (&stranger, Dialog::unknown(&stranger, "5.00")),
    ] {
        let args = fixture.transfer_args(to, FIVE);
        let entry = fixture.entry(&fixture.usd, "transfer", args, &dialog);
        fixture.env.set_auths(&[entry]);
        token.transfer(&fixture.wallet, to, &FIVE);
        assert_eq!(token.balance(to), FIVE);
    }
}

#[test]
fn refuses_a_replayed_authorization() {
    let fixture = Fixture::new();
    let token = TokenClient::new(&fixture.env, &fixture.usd);
    let args = fixture.transfer_args(&fixture.karim, FIVE);
    let dialog = Dialog::contact("Karim", "5.00");
    let entry = fixture.entry(&fixture.usd, "transfer", args, &dialog);

    fixture.env.set_auths(std::slice::from_ref(&entry));
    token.transfer(&fixture.wallet, &fixture.karim, &FIVE);
    fixture.env.set_auths(&[entry]);
    let result = token.try_transfer(&fixture.wallet, &fixture.karim, &FIVE);
    assert!(result.is_err());
    let log = fixture.log();
    assert!(log.contains("nonce already exists for address"), "{log}");
    assert_eq!(token.balance(&fixture.karim), FIVE);
}

#[test]
fn refuses_a_call_hidden_under_the_expected_one() {
    let fixture = Fixture::new();
    let env = &fixture.env;
    let token = TokenClient::new(env, &fixture.usd);
    let args = fixture.transfer_args(&fixture.karim, FIVE);
    let mut shown = fixture.invocation(&fixture.usd, "transfer", args);
    let thief = Address::generate(env);
    let hidden = (&fixture.wallet, &thief, FIVE, 1_000u32).into_val(env);
    let hidden = fixture.invocation(&fixture.usd, "approve", hidden);
    shown.sub_invocations = std::vec![hidden].try_into().unwrap();
    let entry = fixture.sign_entry(shown, &Dialog::contact("Karim", "5.00"));

    env.set_auths(&[entry]);
    let result = token.try_transfer(&fixture.wallet, &fixture.karim, &FIVE);
    assert!(result.is_err());
    let log = fixture.log();
    let reason = format!("Contract({})", Error::NotOneCall as u32);
    assert!(log.contains(&reason), "{log}");
    assert_eq!(token.balance(&fixture.karim), 0);
}

#[test]
fn refuses_a_signature_moved_to_another_authorization() {
    let fixture = Fixture::new();
    let signature = fixture.sign(&Dialog::contact("Karim", "5.00").text(&[1; 32]));
    let calls = vec![&fixture.env, fixture.transfer(&fixture.karim, FIVE)];
    assert_eq!(fixture.check(&[1; 32], &signature, calls.clone()), Ok(()));
    assert_eq!(
        fixture.check(&[2; 32], &signature, calls),
        Err(Some(Error::WrongChallenge))
    );
}

#[test]
fn refuses_a_dialog_asked_to_show_something_else() {
    let fixture = Fixture::new();
    let stranger = Address::generate(&fixture.env);
    let shown = Dialog::contact("Karim", "5.00");
    for (call, error) in [
        (
            fixture.transfer(&fixture.karim, 500 * FIVE),
            Error::WrongAmount,
        ),
        (
            fixture.transfer(&fixture.karim, FIVE + 1),
            Error::WrongAmount,
        ),
        (fixture.transfer(&stranger, FIVE), Error::WrongPayee),
    ] {
        assert_eq!(fixture.check_dialog(call, &shown), Err(Some(error)));
    }
}

#[test]
fn refuses_no_call_and_two_transfers() {
    let fixture = Fixture::new();
    let env = &fixture.env;
    let signature = fixture.sign(&Dialog::contact("Karim", "5.00").text(&[1; 32]));
    let transfer = fixture.transfer(&fixture.karim, FIVE);
    for calls in [vec![env], vec![env, transfer.clone(), transfer]] {
        assert_eq!(
            fixture.check(&[1; 32], &signature, calls),
            Err(Some(Error::NotOneCall))
        );
    }
}

#[test]
fn refuses_every_other_call() {
    let fixture = Fixture::new();
    let env = &fixture.env;
    let (wallet, usd, karim) = (&fixture.wallet, &fixture.usd, &fixture.karim);
    let other = Address::generate(env);
    let transfer = fixture.transfer_args(karim, FIVE);
    let mut longer = transfer.clone();
    longer.push_back(1u32.into());
    let shown = Dialog::contact("Karim", "5.00");
    for (contract, function, args, error) in [
        (
            usd,
            "approve",
            (wallet, karim, FIVE, 1_000u32).into_val(env),
            Error::CallNotAllowed,
        ),
        (
            usd,
            "burn",
            (wallet, FIVE).into_val(env),
            Error::CallNotAllowed,
        ),
        (
            usd,
            "transfer_from",
            (wallet, wallet, karim, FIVE).into_val(env),
            Error::CallNotAllowed,
        ),
        (usd, "transfer", longer, Error::CallNotAllowed),
        (
            usd,
            "transfer",
            (karim, karim, FIVE).into_val(env),
            Error::CallNotAllowed,
        ),
        (&other, "transfer", transfer.clone(), Error::TokenNotAllowed),
        (&other, "swap", transfer.clone(), Error::CallNotAllowed),
        (wallet, "transfer", transfer, Error::CallNotAllowed),
        (
            wallet,
            "start_recovery",
            (karim,).into_val(env),
            Error::CallNotAllowed,
        ),
    ] {
        let call = fixture.call(contract, function, args);
        assert_eq!(
            fixture.check_dialog(call, &shown),
            Err(Some(error)),
            "{function}"
        );
    }
}

#[test]
fn refuses_a_contract_creation() {
    use soroban_sdk::auth::{ContractExecutable, CreateContractHostFnContext};
    let fixture = Fixture::new();
    let hash = BytesN::from_array(&fixture.env, &[0; 32]);
    let call = Context::CreateContractHostFn(CreateContractHostFnContext {
        executable: ContractExecutable::Wasm(hash.clone()),
        salt: hash,
    });
    assert_eq!(
        fixture.check_dialog(call, &Dialog::contact("Karim", "5.00")),
        Err(Some(Error::CallNotAllowed))
    );
}

#[test]
fn pays_from_the_smallest_amount_to_the_largest() {
    let fixture = Fixture::new();
    for (amount, text) in [
        (1, "0.0000001"),
        (i128::MAX, "17014118346046923173168730371588.4105727"),
    ] {
        let call = fixture.transfer(&fixture.karim, amount);
        let dialog = Dialog::contact("Karim", text);
        assert_eq!(fixture.check_dialog(call, &dialog), Ok(()));
    }
}

#[test]
fn refuses_zero_negative_and_multiplexed_transfers() {
    let fixture = Fixture::new();
    for (amount, text) in [(0, "0.00"), (-FIVE, "-5.00")] {
        let call = fixture.transfer(&fixture.karim, amount);
        assert_eq!(
            fixture.check_dialog(call, &Dialog::contact("Karim", text)),
            Err(Some(Error::InvalidAmount))
        );
    }
    let muxed = MuxedAddress::generate(&fixture.env);
    let args = (fixture.wallet.clone(), muxed.clone(), FIVE).into_val(&fixture.env);
    let call = fixture.call(&fixture.usd, "transfer", args);
    assert_eq!(
        fixture.check_dialog(call, &Dialog::unknown(&muxed.address(), "5.00")),
        Err(Some(Error::MuxedPayee))
    );
}

#[test]
fn refuses_another_key_device_or_unverified_user() {
    let fixture = Fixture::new();
    let text = Dialog::contact("Karim", "5.00").text(&[1; 32]);
    let calls = vec![&fixture.env, fixture.transfer(&fixture.karim, FIVE)];
    let other = key(8);
    for (key, rp_id, flags, error) in [
        (&other, "localhost", 0x05, None),
        (
            &fixture.key,
            "evil.example",
            0x05,
            Some(Error::WrongRelyingParty),
        ),
        (
            &fixture.key,
            "localhost",
            0x01,
            Some(Error::UserNotVerified),
        ),
        (
            &fixture.key,
            "localhost",
            0x04,
            Some(Error::UserNotVerified),
        ),
    ] {
        let signature = fixture.sign_with(key, rp_id, flags, &text);
        assert_eq!(
            fixture.check(&[1; 32], &signature, calls.clone()),
            Err(error)
        );
    }

    let mut cut = fixture.sign(&text);
    cut.authenticator_data = cut.authenticator_data.slice(..36);
    assert_eq!(
        fixture.check(&[1; 32], &cut, calls.clone()),
        Err(Some(Error::InvalidAuthenticatorData))
    );
    // The text says one thing and the signature covers another.
    let mut swapped = fixture.sign(&Dialog::contact("Karim", "1.00").text(&[1; 32]));
    swapped.client_data_json = Bytes::from_slice(&fixture.env, text.as_bytes());
    assert_eq!(fixture.check(&[1; 32], &swapped, calls), Err(None));
}
