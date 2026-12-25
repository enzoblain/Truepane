//! The WebAuthn part of a signature: who signed, and for which authorization.

use soroban_sdk::{crypto::Hash, Bytes, BytesN, Env, U256};

use crate::errors::Error;

/// Relying party hash (32), flags (1) and signature counter (4).
const MIN_AUTHENTICATOR_DATA: u32 = 37;
const FLAGS_AT: u32 = 32;
const USER_PRESENT_AND_VERIFIED: u8 = 0x01 | 0x04;

/// Length of 32 bytes in base64url without padding.
pub const CHALLENGE_LENGTH: usize = 43;

/// Order of the P-256 group.
const ORDER: [u8; 32] = [
    0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xbc, 0xe6, 0xfa, 0xad, 0xa7, 0x17, 0x9e, 0x84, 0xf3, 0xb9, 0xca, 0xc2, 0xfc, 0x63, 0x25, 0x51,
];

/// Requires the owner key to be a point of the curve. Funds sent to a wallet
/// with another key could leave only through the recovery.
///
/// The host has no function for this, but it refuses such a key before it
/// verifies a signature. So this verifies one that every key accepts: with a
/// digest of zero, `r = s = x`, where `x` is the key's own first coordinate. It
/// proves nothing about who holds the key, only that the point exists.
///
/// # Errors
/// [`Error::InvalidKey`] when the key is not in the uncompressed form. Stops the
/// call, with the host's `Crypto` error, when the point is not on the curve.
pub fn check_key(env: &Env, key: &BytesN<65>) -> Result<(), Error> {
    if key.first_unchecked() != 0x04 {
        return Err(Error::InvalidKey);
    }
    let order = U256::from_be_bytes(env, &Bytes::from_array(env, &ORDER));
    let x = U256::from_be_bytes(env, &Bytes::from(key.clone()).slice(1..33));
    let r = x.rem_euclid(&order);
    // The host accepts only the lower of the two equivalent values of `s`.
    let other = order.sub(&r);
    let s = if other < r { &other } else { &r };
    let mut signature = r.to_be_bytes();
    signature.append(&s.to_be_bytes());
    let signature = signature.try_into().map_err(|_| Error::InvalidKey)?;
    let digest = BytesN::from_array(env, &[0; 32]);
    env.crypto_hazmat()
        .secp256r1_verify(key, &digest, &signature);
    Ok(())
}

/// Encodes the authorization hash the way the browser writes the challenge.
pub fn challenge(payload: &[u8; 32]) -> [u8; CHALLENGE_LENGTH] {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut text = [0; CHALLENGE_LENGTH];
    for (letters, bytes) in text.chunks_mut(4).zip(payload.chunks(3)) {
        let mut group = [0; 4];
        group[1..=bytes.len()].copy_from_slice(bytes);
        let group = u32::from_be_bytes(group);
        for (index, letter) in letters.iter_mut().enumerate() {
            *letter = ALPHABET[(group >> (18 - 6 * index) & 63) as usize];
        }
    }
    text
}

/// Requires the authenticator to belong to `rp_id` and to have verified the
/// user.
///
/// # Errors
/// [`Error::InvalidAuthenticatorData`], [`Error::WrongRelyingParty`] or
/// [`Error::UserNotVerified`].
pub fn check_authenticator(env: &Env, data: &Bytes, rp_id: &[u8]) -> Result<(), Error> {
    if data.len() < MIN_AUTHENTICATOR_DATA {
        return Err(Error::InvalidAuthenticatorData);
    }
    let rp_id_hash = env.crypto().sha256(&Bytes::from_slice(env, rp_id));
    if data.slice(..FLAGS_AT) != Bytes::from(rp_id_hash.to_bytes()) {
        return Err(Error::WrongRelyingParty);
    }
    if data.get_unchecked(FLAGS_AT) & USER_PRESENT_AND_VERIFIED != USER_PRESENT_AND_VERIFIED {
        return Err(Error::UserNotVerified);
    }
    Ok(())
}

/// Verifies the P-256 signature over the authenticator data and the hash of the
/// signed text. Stops the call when it is not valid, as the host gives no way to
/// return an error instead.
pub fn verify(
    env: &Env,
    key: &BytesN<65>,
    authenticator_data: &Bytes,
    client_data: &Bytes,
    signature: &BytesN<64>,
) {
    let mut signed = authenticator_data.clone();
    signed.append(&env.crypto().sha256(client_data).into());
    let digest: Hash<32> = env.crypto().sha256(&signed);
    env.crypto().secp256r1_verify(key, &digest, signature);
}
