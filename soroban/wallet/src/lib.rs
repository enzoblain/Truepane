//! A smart account that pays only what the browser displayed.
//!
//! The browser's Secure Payment Confirmation dialog signs the text it shows.
//! `__check_auth` rebuilds that text from the call being authorized and refuses
//! any difference. Everything it does not recognise is refused.

#![no_std]

mod contacts;
mod dialog;
mod display;
mod errors;
mod events;
mod passkey;
mod storage;
#[cfg(test)]
mod test;
mod text;
mod types;

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contractimpl,
    crypto::Hash,
    token::TokenClient,
    Address, BytesN, Env, String, Vec,
};

pub use errors::Error;
pub use types::{AllowedToken, Config, Contact, Recovery, Signature, Site, Token};

use dialog::SiteText;
use text::Text;

/// Longest signed text read. An honest one takes about 900 bytes at most.
const MAX_CLIENT_DATA: usize = 2048;
/// Seconds. Shorter would leave no time to react.
const MIN_DELAY: u64 = 60;
/// Seconds (90 days). Longer would make a recovery useless.
const MAX_DELAY: u64 = 90 * 24 * 60 * 60;

/// The wallet contract. One instance holds the funds of one person.
#[contract]
pub struct Wallet;

#[contractimpl]
impl Wallet {
    /// Creates a wallet. None of these settings can be changed afterwards.
    ///
    /// - `owner`: passkey, as an uncompressed P-256 point.
    /// - `site`: the only page whose dialogs are accepted.
    /// - `tokens`: the only tokens that can be paid, each with its currency.
    /// - `recovery`: address that may move the funds out after a delay.
    /// - `contact_delay`, `recovery_delay`: seconds, from 60 to 90 days.
    ///
    /// # Errors
    /// [`Error::InvalidKey`], [`Error::InvalidSite`], [`Error::InvalidToken`],
    /// [`Error::InvalidDelay`] or [`Error::InvalidRecovery`].
    pub fn __constructor(
        env: Env,
        owner: BytesN<65>,
        site: Site,
        tokens: Vec<AllowedToken>,
        recovery: Address,
        contact_delay: u64,
        recovery_delay: u64,
    ) -> Result<(), Error> {
        passkey::check_key(&env, &owner)?;
        read_site(&site)?;
        let tokens = read_tokens(&env, &tokens)?;
        if recovery == env.current_contract_address() {
            return Err(Error::InvalidRecovery);
        }
        for delay in [contact_delay, recovery_delay] {
            if !(MIN_DELAY..=MAX_DELAY).contains(&delay) {
                return Err(Error::InvalidDelay);
            }
        }
        storage::set_config(
            &env,
            &Config {
                contact_delay,
                owner,
                recovery,
                recovery_delay,
                site,
                tokens,
            },
        );
        storage::set_contacts(&env, &Vec::new(&env));
        Ok(())
    }

    /// Names an address. The owner approves it in the dialog, and the name
    /// replaces the address there once the contact delay has passed.
    /// `revision` is the current [`Wallet::contacts_revision`].
    ///
    /// # Errors
    /// [`Error::StaleRevision`], [`Error::InvalidName`], [`Error::LookalikeName`],
    /// [`Error::KnownAddress`] or [`Error::TooManyContacts`].
    pub fn add_contact(
        env: Env,
        name: String,
        address: Address,
        revision: u64,
    ) -> Result<(), Error> {
        contacts::check_revision(&env, revision)?;
        let mut contacts = storage::contacts(&env);
        contacts::check_new(&contacts, &name, &address)?;
        env.current_contract_address().require_auth();
        let active_at = env.ledger().timestamp() + storage::config(&env).contact_delay;
        events::ContactAdded {
            address: address.clone(),
            name: name.clone(),
            active_at,
        }
        .publish(&env);
        contacts.push_back(Contact {
            active_at,
            address,
            name,
        });
        storage::set_contacts(&env, &contacts);
        Ok(())
    }

    /// Removes a contact, or cancels one that is not active yet. The owner
    /// approves it in the dialog; it takes effect at once. `revision` is the
    /// current [`Wallet::contacts_revision`].
    ///
    /// # Errors
    /// [`Error::StaleRevision`] or [`Error::UnknownContact`].
    pub fn remove_contact(env: Env, address: Address, revision: u64) -> Result<(), Error> {
        contacts::check_revision(&env, revision)?;
        let mut contacts = storage::contacts(&env);
        let (index, _) = contacts::find(&contacts, &address).ok_or(Error::UnknownContact)?;
        env.current_contract_address().require_auth();
        contacts.remove(index);
        storage::set_contacts(&env, &contacts);
        events::ContactRemoved { address }.publish(&env);
        Ok(())
    }

    /// Announces that the funds will move to `to` after the recovery delay.
    /// Only the recovery address can call it. A second call replaces the first
    /// and starts the delay again.
    ///
    /// # Errors
    /// [`Error::InvalidRecovery`] when `to` is the wallet itself.
    pub fn start_recovery(env: Env, to: Address) -> Result<(), Error> {
        let config = storage::config(&env);
        config.recovery.require_auth();
        if to == env.current_contract_address() {
            return Err(Error::InvalidRecovery);
        }
        storage::renew(&env);
        let ready_at = env.ledger().timestamp() + config.recovery_delay;
        events::RecoveryStarted {
            to: to.clone(),
            ready_at,
        }
        .publish(&env);
        storage::set_recovery(&env, Some(&Recovery { ready_at, to }));
        Ok(())
    }

    /// Stops the recovery in progress. The owner approves it in the dialog.
    /// `to` and `ready_at` name that recovery, so that an approval obtained
    /// earlier cannot stop another one.
    ///
    /// # Errors
    /// [`Error::NoRecovery`] or [`Error::WrongRecovery`].
    pub fn cancel_recovery(env: Env, to: Address, ready_at: u64) -> Result<(), Error> {
        let recovery = storage::recovery(&env).ok_or(Error::NoRecovery)?;
        if recovery != (Recovery { ready_at, to }) {
            return Err(Error::WrongRecovery);
        }
        env.current_contract_address().require_auth();
        storage::set_recovery(&env, None);
        events::RecoveryCancelled {}.publish(&env);
        Ok(())
    }

    /// Moves the whole balance of `token` to the announced address. Only the
    /// recovery address can call it, once per token.
    ///
    /// # Errors
    /// [`Error::NoRecovery`] or [`Error::RecoveryNotReady`].
    pub fn finish_recovery(env: Env, token: Address) -> Result<(), Error> {
        storage::config(&env).recovery.require_auth();
        let recovery = storage::recovery(&env).ok_or(Error::NoRecovery)?;
        if env.ledger().timestamp() < recovery.ready_at {
            return Err(Error::RecoveryNotReady);
        }
        let wallet = env.current_contract_address();
        let client = TokenClient::new(&env, &token);
        let amount = client.balance(&wallet);
        client.transfer(&wallet, &recovery.to, &amount);
        events::RecoveryFinished {
            to: recovery.to,
            token,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Returns the settings fixed at creation.
    pub fn config(env: Env) -> Config {
        storage::config(&env)
    }

    /// Returns every contact, including those not active yet.
    pub fn contacts(env: Env) -> Vec<Contact> {
        storage::contacts(&env)
    }

    /// Returns the revision of the contact list: a random number drawn again at
    /// each change. A contact change must name the current one.
    pub fn contacts_revision(env: Env) -> u64 {
        storage::contacts_revision(&env)
    }

    /// Returns the recovery in progress, if any.
    pub fn recovery(env: Env) -> Option<Recovery> {
        storage::recovery(&env)
    }
}

#[contractimpl]
impl CustomAccountInterface for Wallet {
    type Signature = Signature;
    type Error = Error;

    /// Accepts one call, only if the dialog showed exactly what it does. Called
    /// by the host, which also refuses a signature used twice.
    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: Signature,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let config = storage::config(&env);
        let site = read_site(&config.site)?;
        let shown = display::expected(&env, &config, &auth_contexts)?;

        let Signature {
            authenticator_data,
            client_data_json,
            signature,
        } = signature;
        passkey::check_authenticator(&env, &authenticator_data, site.rp_id.as_slice())?;

        let mut buffer = [0; MAX_CLIENT_DATA];
        let text = buffer
            .get_mut(..client_data_json.len() as usize)
            .ok_or(Error::TextTooLong)?;
        client_data_json.copy_into_slice(text);
        let challenge = passkey::challenge(&signature_payload.to_array());
        dialog::check(text, &challenge, &site, &shown)?;

        passkey::verify(
            &env,
            &config.owner,
            &authenticator_data,
            &client_data_json,
            &signature,
        );
        storage::renew(&env);
        Ok(())
    }
}

/// Copies the site into memory. The browser never escapes these values, so
/// anything that would need it is refused.
fn read_site(site: &Site) -> Result<SiteText, Error> {
    fn read<const N: usize>(string: &String) -> Result<Text<N>, Error> {
        let text = Text::read(string).ok_or(Error::InvalidSite)?;
        let plain = |byte: &u8| byte.is_ascii_graphic() && !matches!(byte, b'"' | b'\\');
        if text.as_slice().is_empty() || !text.as_slice().iter().all(plain) {
            return Err(Error::InvalidSite);
        }
        Ok(text)
    }
    Ok(SiteText {
        origin: read(&site.origin)?,
        rp_id: read(&site.rp_id)?,
        icon: read(&site.icon)?,
    })
}

/// Checks the tokens and reads their decimals. Two of them may not share a
/// currency: the dialog shows nothing else to tell them apart.
fn read_tokens(env: &Env, allowed: &Vec<AllowedToken>) -> Result<Vec<Token>, Error> {
    let mut tokens: Vec<Token> = Vec::new(env);
    for AllowedToken { address, currency } in allowed {
        let text = Text::<3>::read(&currency).ok_or(Error::InvalidToken)?;
        let letters = text.as_slice();
        let repeated = tokens
            .iter()
            .any(|other| other.address == address || other.currency == currency);
        let decimals = TokenClient::new(env, &address).decimals();
        if letters.len() != 3
            || !letters.iter().all(u8::is_ascii_uppercase)
            || letters == display::NO_CURRENCY
            || repeated
            || decimals > display::MAX_DECIMALS
        {
            return Err(Error::InvalidToken);
        }
        tokens.push_back(Token {
            address,
            currency,
            decimals,
        });
    }
    if tokens.is_empty() {
        return Err(Error::InvalidToken);
    }
    Ok(tokens)
}
