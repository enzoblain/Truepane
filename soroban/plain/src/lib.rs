//! An ordinary passkey account, for comparison with the Truepane wallet.
//!
//! It checks everything a passkey prompt signs: the key, the site, that the
//! user was verified, and the exact authorization. The prompt shows neither the
//! amount nor the payee, so nothing here can check what the user saw.

#![no_std]

mod errors;
// The wallet's own file, so that both accounts check a passkey the same way and
// differ only by the text that was signed.
#[path = "../../wallet/src/passkey.rs"]
mod passkey;
#[cfg(test)]
mod test;

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, String, Vec,
};

pub use errors::Error;

const DAY_IN_LEDGERS: u32 = 17_280;

/// Settings fixed at creation.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Origin of the only page accepted, without a trailing slash.
    pub origin: String,
    /// Passkey: uncompressed P-256 point (`0x04`, x, y).
    pub owner: BytesN<65>,
    /// Relying party id of the passkey.
    pub rp_id: String,
}

/// What the browser returns, in the same form as the wallet's signature.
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

#[contracttype]
enum Key {
    Config,
}

/// The ordinary account. One instance holds the funds of one person.
#[contract]
pub struct PlainAccount;

#[contractimpl]
impl PlainAccount {
    /// Creates an account for one passkey and one site. `origin` is written as
    /// the browser writes it, and must not hold a character that JSON escapes.
    ///
    /// # Errors
    /// [`Error::InvalidKey`].
    pub fn __constructor(
        env: Env,
        owner: BytesN<65>,
        origin: String,
        rp_id: String,
    ) -> Result<(), Error> {
        passkey::check_key(&env, &owner)?;
        let config = Config {
            origin,
            owner,
            rp_id,
        };
        env.storage().instance().set(&Key::Config, &config);
        Ok(())
    }

    /// Returns the settings fixed at creation.
    pub fn config(env: Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }
}

#[contractimpl]
impl CustomAccountInterface for PlainAccount {
    type Signature = Signature;
    type Error = Error;

    /// Accepts any call that the passkey signed on the right site. The hash in
    /// `signature_payload` covers the call, so a signature cannot serve for
    /// another one, and the host refuses it a second time.
    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: Signature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let Config {
            origin,
            owner,
            rp_id,
        } = Self::config(env.clone());
        let Signature {
            authenticator_data,
            client_data_json,
            signature,
        } = signature;
        let mut rp = [0; 256];
        let rp = rp
            .get_mut(..rp_id.len() as usize)
            .ok_or(Error::WrongRelyingParty)?;
        rp_id.copy_into_slice(rp);
        passkey::check_authenticator(&env, &authenticator_data, rp)?;
        let challenge = passkey::challenge(&signature_payload.to_array());
        check_client_data(&env, &client_data_json, &challenge, &origin)?;
        passkey::verify(
            &env,
            &owner,
            &authenticator_data,
            &client_data_json,
            &signature,
        );
        env.storage()
            .instance()
            .extend_ttl(30 * DAY_IN_LEDGERS, 90 * DAY_IN_LEDGERS);
        Ok(())
    }
}

/// Follows WebAuthn's limited verification algorithm: the browser writes these
/// members first and in this order, and may only add others after them.
/// <https://www.w3.org/TR/webauthn-3/#clientdatajson-verification>
fn check_client_data(
    env: &Env,
    client_data: &Bytes,
    challenge: &[u8],
    origin: &String,
) -> Result<(), Error> {
    let bytes = |text: &[u8]| Bytes::from_slice(env, text);
    let mut at = 0;
    let mut expect = |part: Bytes, error: Error| {
        let end = at + part.len();
        if client_data.len() < end || client_data.slice(at..end) != part {
            return Err(error);
        }
        at = end;
        Ok(())
    };
    expect(
        bytes(br#"{"type":"webauthn.get","challenge":""#),
        Error::WrongType,
    )?;
    expect(bytes(challenge), Error::WrongChallenge)?;
    expect(bytes(br#"","origin":""#), Error::WrongChallenge)?;
    expect(origin.to_bytes(), Error::WrongOrigin)?;
    expect(bytes(br#"","crossOrigin":false"#), Error::WrongOrigin)?;
    match client_data.get(at) {
        Some(b',' | b'}') => Ok(()),
        _ => Err(Error::WrongOrigin),
    }
}
