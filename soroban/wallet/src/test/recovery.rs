use super::*;
use soroban_sdk::{
    testutils::{MockAuth, MockAuthInvoke},
    token::TokenClient,
};

/// Lets the recovery address approve one call, and nobody else.
fn as_recovery(fixture: &Fixture, function: &str, argument: &Address) {
    fixture.env.mock_auths(&[MockAuth {
        address: &fixture.recovery,
        invoke: &MockAuthInvoke {
            contract: &fixture.wallet,
            fn_name: function,
            args: (argument,).into_val(&fixture.env),
            sub_invokes: &[],
        },
    }]);
}

fn start(fixture: &Fixture, to: &Address) {
    as_recovery(fixture, "start_recovery", to);
    fixture.client().start_recovery(to);
}

#[test]
fn moves_the_funds_only_after_the_delay() {
    let fixture = Fixture::new();
    let client = fixture.client();
    let token = TokenClient::new(&fixture.env, &fixture.usd);
    let safe = Address::generate(&fixture.env);
    start(&fixture, &safe);
    assert_eq!(client.recovery().unwrap().to, safe);

    as_recovery(&fixture, "finish_recovery", &fixture.usd);
    fixture.wait(RECOVERY_DELAY - 1);
    assert_eq!(
        client.try_finish_recovery(&fixture.usd),
        Err(Ok(Error::RecoveryNotReady))
    );
    fixture.wait(1);
    client.finish_recovery(&fixture.usd);
    assert_eq!(token.balance(&safe), 10_000_000_000);
    assert_eq!(token.balance(&fixture.wallet), 0);
}

#[test]
fn lets_the_owner_cancel_through_the_dialog() {
    let fixture = Fixture::new();
    let client = fixture.client();
    start(&fixture, &Address::generate(&fixture.env));

    let shown = Dialog::new(
        "Cancel recovery",
        "0.00",
        "XXX",
        "Truepane wallet",
        "Stellar testnet",
    );
    fixture.approve("cancel_recovery", vec![&fixture.env], &shown);
    client.cancel_recovery();
    fixture.wait(RECOVERY_DELAY);
    as_recovery(&fixture, "finish_recovery", &fixture.usd);
    assert_eq!(
        client.try_finish_recovery(&fixture.usd),
        Err(Ok(Error::NoRecovery))
    );
    assert_eq!(client.try_cancel_recovery(), Err(Ok(Error::NoRecovery)));
}

#[test]
fn restarts_the_delay_when_the_destination_changes() {
    let fixture = Fixture::new();
    start(&fixture, &Address::generate(&fixture.env));
    fixture.wait(RECOVERY_DELAY);
    start(&fixture, &Address::generate(&fixture.env));
    as_recovery(&fixture, "finish_recovery", &fixture.usd);
    assert_eq!(
        fixture.client().try_finish_recovery(&fixture.usd),
        Err(Ok(Error::RecoveryNotReady))
    );
}

#[test]
fn needs_the_recovery_address() {
    let fixture = Fixture::new();
    let client = fixture.client();
    let thief = Address::generate(&fixture.env);
    assert!(client.try_start_recovery(&thief).is_err());
    start(&fixture, &fixture.karim.clone());
    fixture.wait(RECOVERY_DELAY);
    fixture.env.set_auths(&[]);
    assert!(client.try_finish_recovery(&fixture.usd).is_err());
    assert!(client.try_cancel_recovery().is_err());

    as_recovery(&fixture, "start_recovery", &fixture.wallet);
    assert_eq!(
        client.try_start_recovery(&fixture.wallet),
        Err(Ok(Error::InvalidRecovery))
    );
}
