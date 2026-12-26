//! Moves the funds to another address when the passkey is lost. The delay lets
//! the owner cancel a recovery they did not ask for.

use soroban_sdk::{token::TokenClient, Address, Env};

use crate::{errors::Error, events, storage, types::Recovery};

/// Announces a recovery to `to`, in place of any other. See
/// [`crate::Wallet::start_recovery`].
pub fn start(env: &Env, to: Address) -> Result<(), Error> {
    let config = storage::config(env);
    config.recovery.require_auth();
    if to == env.current_contract_address() {
        return Err(Error::InvalidRecovery);
    }
    storage::renew(env);
    let ready_at = env.ledger().timestamp() + config.recovery_delay;
    events::RecoveryStarted {
        to: to.clone(),
        ready_at,
    }
    .publish(env);
    storage::set_recovery(env, Some(&Recovery { ready_at, to }));
    Ok(())
}

/// Stops the recovery named by `to` and `ready_at`. See
/// [`crate::Wallet::cancel_recovery`].
pub fn cancel(env: &Env, to: Address, ready_at: u64) -> Result<(), Error> {
    let recovery = storage::recovery(env).ok_or(Error::NoRecovery)?;
    if recovery != (Recovery { ready_at, to }) {
        return Err(Error::WrongRecovery);
    }
    env.current_contract_address().require_auth();
    storage::set_recovery(env, None);
    events::RecoveryCancelled {}.publish(env);
    Ok(())
}

/// Moves the whole balance of `token` once the delay has passed. See
/// [`crate::Wallet::finish_recovery`].
pub fn finish(env: &Env, token: Address) -> Result<(), Error> {
    storage::config(env).recovery.require_auth();
    let recovery = storage::recovery(env).ok_or(Error::NoRecovery)?;
    if env.ledger().timestamp() < recovery.ready_at {
        return Err(Error::RecoveryNotReady);
    }
    let wallet = env.current_contract_address();
    let client = TokenClient::new(env, &token);
    let amount = client.balance(&wallet);
    client.transfer(&wallet, &recovery.to, &amount);
    events::RecoveryFinished {
        to: recovery.to,
        token,
        amount,
    }
    .publish(env);
    Ok(())
}
