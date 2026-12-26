//! How long the ledger keeps the wallet. Once archived, it cannot be used until
//! someone restores it.

use super::*;
use soroban_sdk::testutils::storage::Instance as _;

const DAY_IN_LEDGERS: u32 = 17_280;
const RENEWED: u32 = 90 * DAY_IN_LEDGERS;

/// Ledgers left before the wallet is archived.
fn lifetime(fixture: &Fixture) -> u32 {
    fixture.env.as_contract(&fixture.wallet, || {
        fixture.env.storage().instance().get_ttl()
    })
}

/// A wallet with less than 30 days left.
fn aging() -> Fixture {
    let fixture = Fixture::new();
    assert!(lifetime(&fixture) < 30 * DAY_IN_LEDGERS);
    fixture
}

#[test]
fn an_approved_call_keeps_the_wallet_for_90_days() {
    let fixture = aging();
    let transfer = fixture.transfer(&fixture.karim, 10_000_000);
    let shown = Dialog::contact("Karim", "1.00");
    assert_eq!(fixture.check_dialog(transfer, &shown), Ok(()));
    assert_eq!(lifetime(&fixture), RENEWED);
}

#[test]
fn starting_a_recovery_keeps_the_wallet_for_90_days() {
    let fixture = aging();
    // Only the recovery address approves: `__check_auth` does not run.
    fixture.env.mock_all_auths();
    fixture.client().start_recovery(&fixture.karim);
    assert_eq!(lifetime(&fixture), RENEWED);
}
