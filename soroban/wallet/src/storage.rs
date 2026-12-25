//! Everything is in instance storage: it is small, and it is needed by almost
//! every call.

use soroban_sdk::{contracttype, Env, Vec};

use crate::types::{Config, Contact, Recovery};

const DAY_IN_LEDGERS: u32 = 17_280;
const RENEW_BELOW: u32 = 30 * DAY_IN_LEDGERS;
const RENEW_TO: u32 = 90 * DAY_IN_LEDGERS;

#[contracttype]
enum Key {
    Config,
    Contacts,
    ContactsRevision,
    Recovery,
}

/// Keeps the wallet and its code from being archived while it is in use.
pub fn renew(env: &Env) {
    env.storage().instance().extend_ttl(RENEW_BELOW, RENEW_TO);
}

/// Returns the settings, written once by the constructor.
pub fn config(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

/// Saves the settings.
pub fn set_config(env: &Env, config: &Config) {
    env.storage().instance().set(&Key::Config, config);
}

/// Returns every contact, including those not active yet.
pub fn contacts(env: &Env) -> Vec<Contact> {
    env.storage()
        .instance()
        .get(&Key::Contacts)
        .unwrap_or_else(|| Vec::new(env))
}

/// Saves the whole contact list and draws a new revision. It is random, and not
/// a counter, because the page chooses the revision that the owner approves
/// without seeing it: a counter would let it have a later one approved early.
pub fn set_contacts(env: &Env, contacts: &Vec<Contact>) {
    let storage = env.storage().instance();
    storage.set(&Key::Contacts, contacts);
    let current: Option<u64> = storage.get(&Key::ContactsRevision);
    let mut next: u64 = env.prng().gen();
    if current == Some(next) {
        next = next.wrapping_add(1);
    }
    storage.set(&Key::ContactsRevision, &next);
}

/// Returns the revision of the contact list, first drawn by the constructor.
pub fn contacts_revision(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&Key::ContactsRevision)
        .unwrap()
}

/// Returns the recovery in progress.
pub fn recovery(env: &Env) -> Option<Recovery> {
    env.storage().instance().get(&Key::Recovery)
}

/// Starts, replaces or clears the recovery in progress.
pub fn set_recovery(env: &Env, recovery: Option<&Recovery>) {
    let storage = env.storage().instance();
    match recovery {
        Some(recovery) => storage.set(&Key::Recovery, recovery),
        None => storage.remove(&Key::Recovery),
    }
}
