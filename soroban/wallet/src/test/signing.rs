//! Signs as an authenticator would, with a GENERATED key. The tests of the
//! ordinary account use this file too: `Signature` is the one of their crate.

use p256::ecdsa::{signature::Signer, SigningKey};
use soroban_sdk::{Bytes, BytesN, Env};

use crate::Signature;

/// Authenticator flags: the user is present and was verified.
pub const PRESENT_AND_VERIFIED: u8 = 0x05;

/// A throwaway key, always the same for one seed.
pub fn key(seed: u8) -> SigningKey {
    SigningKey::from_slice(&[seed; 32]).unwrap()
}

/// The public half of `key`, as the contracts store it.
pub fn public_key(env: &Env, key: &SigningKey) -> BytesN<65> {
    let point = key.verifying_key().to_encoded_point(false);
    BytesN::from_array(env, point.as_bytes().try_into().unwrap())
}

/// Signs `text` for the site `rp_id`.
pub fn sign(env: &Env, key: &SigningKey, rp_id: &str, flags: u8, text: &str) -> Signature {
    let sha256 = |bytes: &[u8]| {
        env.crypto()
            .sha256(&Bytes::from_slice(env, bytes))
            .to_array()
    };
    let mut data = sha256(rp_id.as_bytes()).to_vec();
    data.extend([flags, 0, 0, 0, 0]);
    let signed = [data.as_slice(), &sha256(text.as_bytes())].concat();
    let signature: p256::ecdsa::Signature = key.sign(&signed);
    let signature = signature.normalize_s().unwrap_or(signature);
    Signature {
        authenticator_data: Bytes::from_slice(env, &data),
        client_data_json: Bytes::from_slice(env, text.as_bytes()),
        signature: BytesN::from_array(env, &signature.to_bytes().into()),
    }
}
