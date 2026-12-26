//! The events that warn the owner of a change.

use super::*;
use crate::events::{
    ContactAdded, ContactRemoved, RecoveryCancelled, RecoveryFinished, RecoveryStarted,
};
use soroban_sdk::{testutils::Events as _, Event};

/// Requires `event` to be the only one the wallet published in the last call.
fn assert_published(fixture: &Fixture, event: &impl Event) {
    let published = fixture.env.events().all();
    assert_eq!(
        published.filter_by_contract(&fixture.wallet),
        [event.to_xdr(&fixture.env, &fixture.wallet)]
    );
}

#[test]
fn announces_a_contact_added_then_removed() {
    let fixture = Fixture::new();
    let client = fixture.client();
    let lea = Address::generate(&fixture.env);
    let name = fixture.string("Lea");
    let active_at = fixture.env.ledger().timestamp() + CONTACT_DELAY;
    fixture.env.mock_all_auths();

    client.add_contact(&name, &lea, &client.contacts_revision());
    let added = ContactAdded {
        address: lea.clone(),
        name,
        active_at,
    };
    assert_published(&fixture, &added);

    client.remove_contact(&lea, &client.contacts_revision());
    assert_published(&fixture, &ContactRemoved { address: lea });
}

#[test]
fn announces_each_step_of_a_recovery() {
    let fixture = Fixture::new();
    let client = fixture.client();
    let to = Address::generate(&fixture.env);
    let ready_at = fixture.env.ledger().timestamp() + RECOVERY_DELAY;
    let started = RecoveryStarted {
        to: to.clone(),
        ready_at,
    };
    fixture.env.mock_all_auths();

    client.start_recovery(&to);
    assert_published(&fixture, &started);
    client.cancel_recovery(&to, &ready_at);
    assert_published(&fixture, &RecoveryCancelled {});

    client.start_recovery(&to);
    fixture.wait(RECOVERY_DELAY);
    client.finish_recovery(&fixture.usd);
    let finished = RecoveryFinished {
        to,
        token: fixture.usd.clone(),
        amount: 10_000_000_000,
    };
    assert_published(&fixture, &finished);
}
