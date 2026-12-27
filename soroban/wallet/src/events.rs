//! Events, so that the owner can be warned of a change they did not make.
//!
//! "Shown" below means what the dialog is asked to show. These comments are
//! part of the compiled contract, so correcting them would change its hash.

use soroban_sdk::{contractevent, Address, String};

/// A contact was approved and is waiting for its delay.
#[contractevent]
pub struct ContactAdded {
    /// Named address.
    #[topic]
    pub address: Address,
    /// Its name.
    pub name: String,
    /// Ledger time from which the name is shown.
    pub active_at: u64,
}

/// A contact was removed, or cancelled before it was active.
#[contractevent]
pub struct ContactRemoved {
    /// Address that is no longer named.
    #[topic]
    pub address: Address,
}

/// A recovery was started: the owner has until `ready_at` to cancel it.
#[contractevent]
pub struct RecoveryStarted {
    /// Where the funds will go.
    #[topic]
    pub to: Address,
    /// Ledger time from which they can move.
    pub ready_at: u64,
}

/// The owner stopped the recovery.
#[contractevent]
pub struct RecoveryCancelled {}

/// The balance of one token was moved out.
#[contractevent]
pub struct RecoveryFinished {
    /// Where the funds went.
    #[topic]
    pub to: Address,
    /// Token moved.
    pub token: Address,
    /// Amount, in the token's smallest unit.
    pub amount: i128,
}
