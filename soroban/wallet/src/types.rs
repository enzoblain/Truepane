//! Values stored by the wallet or exchanged with it.
//!
//! In the comments of `currency`, `contact_delay` and `Contact::active_at`, what
//! is "shown" or "in the dialog" means what the dialog is asked to show. They are
//! part of the compiled contract, so correcting them would change its hash.

use soroban_sdk::{contracttype, Address, Bytes, BytesN, String, Vec};

/// The web page allowed to open the dialog, as the browser writes it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Site {
    /// Instrument icon, as a normalised URL.
    pub icon: String,
    /// Origin without a trailing slash, such as `https://wallet.example`.
    pub origin: String,
    /// Relying party id of the passkey, such as `wallet.example`.
    pub rp_id: String,
}

/// A token the wallet may pay with, as given at creation.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowedToken {
    /// Token contract.
    pub address: Address,
    /// Three uppercase letters shown by the dialog, such as `USD` for USDC.
    pub currency: String,
}

/// An allowed token, as stored.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Token {
    /// Token contract.
    pub address: Address,
    /// Three uppercase letters shown by the dialog.
    pub currency: String,
    /// Read at creation: a token cannot be called again while it waits for the
    /// wallet's authorization.
    pub decimals: u32,
}

/// Settings fixed at creation.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Seconds before a new contact is shown by name.
    pub contact_delay: u64,
    /// Passkey: uncompressed P-256 point (`0x04`, x, y).
    pub owner: BytesN<65>,
    /// Address that may start a recovery.
    pub recovery: Address,
    /// Seconds during which the owner can cancel a recovery.
    pub recovery_delay: u64,
    /// The only page whose dialogs are accepted.
    pub site: Site,
    /// The only tokens that can be paid.
    pub tokens: Vec<Token>,
}

/// A named address.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Contact {
    /// Ledger time from which the name replaces the address in the dialog.
    pub active_at: u64,
    /// Account or contract the name stands for.
    pub address: Address,
    /// Name, unique up to its look.
    pub name: String,
}

/// A recovery waiting for its delay.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recovery {
    /// Ledger time from which the funds can be moved.
    pub ready_at: u64,
    /// Where the funds go.
    pub to: Address,
}

/// What the browser returns, in the form `__check_auth` reads.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signature {
    /// `authenticatorData`, unchanged.
    pub authenticator_data: Bytes,
    /// `clientDataJSON`, unchanged.
    pub client_data_json: Bytes,
    /// P-256 signature as `r || s`, with a low `s`.
    pub signature: BytesN<64>,
}
