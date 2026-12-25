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

/// The recoveries cancelled here are ready on 2023-11-15.
fn cancellation(to: &Address) -> Dialog {
    Dialog::about("Cancel recovery 2023-11-15", to)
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
    let safe = Address::generate(&fixture.env);
    start(&fixture, &safe);

    let ready_at = client.recovery().unwrap().ready_at;
    fixture.approve(
        "cancel_recovery",
        (safe.clone(), ready_at).into_val(&fixture.env),
        &cancellation(&safe),
    );
    client.cancel_recovery(&safe, &ready_at);
    fixture.wait(RECOVERY_DELAY);
    as_recovery(&fixture, "finish_recovery", &fixture.usd);
    assert_eq!(
        client.try_finish_recovery(&fixture.usd),
        Err(Ok(Error::NoRecovery))
    );
    assert_eq!(
        client.try_cancel_recovery(&safe, &ready_at),
        Err(Ok(Error::NoRecovery))
    );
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
    let ready_at = client.recovery().unwrap().ready_at;
    assert!(client
        .try_cancel_recovery(&fixture.karim, &ready_at)
        .is_err());

    as_recovery(&fixture, "start_recovery", &fixture.wallet);
    assert_eq!(
        client.try_start_recovery(&fixture.wallet),
        Err(Ok(Error::InvalidRecovery))
    );
}

#[test]
fn refuses_a_cancellation_approved_for_another_recovery() {
    let fixture = Fixture::new();
    let env = &fixture.env;
    let client = fixture.client();
    let (safe, other) = (Address::generate(env), Address::generate(env));
    // Approved while no recovery exists, for the time one could have.
    let ready_at = env.ledger().timestamp() + RECOVERY_DELAY;
    let args: Vec<Val> = (safe.clone(), ready_at).into_val(env);
    let kept = fixture.entry(
        &fixture.wallet,
        "cancel_recovery",
        args,
        &cancellation(&safe),
    );

    env.set_auths(std::slice::from_ref(&kept));
    assert_eq!(
        client.try_cancel_recovery(&safe, &ready_at),
        Err(Ok(Error::NoRecovery))
    );
    // Another destination at that time, then the same one a second later.
    for (to, wait) in [(&other, 0), (&safe, 1)] {
        fixture.wait(wait);
        start(&fixture, to);
        env.set_auths(std::slice::from_ref(&kept));
        assert_eq!(
            client.try_cancel_recovery(&safe, &ready_at),
            Err(Ok(Error::WrongRecovery))
        );
        // Naming the real recovery makes it another call than the approved one.
        let real = client.recovery().unwrap();
        assert!(client
            .try_cancel_recovery(&real.to, &real.ready_at)
            .is_err());
        assert_eq!(client.recovery(), Some(real));
    }
}

#[test]
fn shows_which_recovery_is_cancelled() {
    let fixture = Fixture::new();
    let safe = Address::generate(&fixture.env);
    let args = (safe.clone(), 1_700_006_400u64).into_val(&fixture.env);
    let call = fixture.call(&fixture.wallet, "cancel_recovery", args);
    assert_eq!(
        fixture.check_dialog(call.clone(), &cancellation(&safe)),
        Ok(())
    );
    for (shown, error) in [
        (
            Dialog::about("Cancel recovery 2023-11-16", &safe),
            Error::WrongPayee,
        ),
        (cancellation(&fixture.karim), Error::WrongInstrument),
    ] {
        assert_eq!(fixture.check_dialog(call.clone(), &shown), Err(Some(error)));
    }
}
