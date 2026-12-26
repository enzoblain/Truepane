//! Tests. Signatures are GENERATED with a throwaway key.

extern crate std;

use p256::ecdsa::{signature::Signer, SigningKey};
use soroban_sdk::{
    testutils::{storage::Instance as _, Address as _},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        self, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs, Limits,
        ScAddress, ScVal, SorobanAddressCredentials, SorobanAuthorizationEntry,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, WriteXdr,
    },
    Address, Bytes, BytesN, Env, IntoVal, InvokeError, String, TryFromVal, Val, Vec,
};
use std::format;

use crate::{passkey, Config, Error, PlainAccount, PlainAccountClient, Signature};

const ORIGIN: &str = "http://localhost:5173";
const PRESENT_AND_VERIFIED: u8 = 0x05;
const PAYLOAD: [u8; 32] = [9; 32];

fn key(seed: u8) -> SigningKey {
    SigningKey::from_slice(&[seed; 32]).unwrap()
}

fn public_key(env: &Env, key: &SigningKey) -> BytesN<65> {
    let point = key.verifying_key().to_encoded_point(false);
    BytesN::from_array(env, point.as_bytes().try_into().unwrap())
}

fn create(env: &Env) -> Address {
    env.register(
        PlainAccount,
        (
            public_key(env, &key(7)),
            String::from_str(env, ORIGIN),
            String::from_str(env, "localhost"),
        ),
    )
}

/// The text of an ordinary passkey prompt, as a browser writes it.
fn text(kind: &str, payload: &[u8; 32], origin: &str, end: &str) -> std::string::String {
    let challenge = passkey::challenge(payload);
    let challenge = core::str::from_utf8(&challenge).unwrap();
    format!(r#"{{"type":"{kind}","challenge":"{challenge}","origin":"{origin}"{end}"#)
}

fn honest(payload: &[u8; 32]) -> std::string::String {
    text("webauthn.get", payload, ORIGIN, r#","crossOrigin":false}"#)
}

fn sign(env: &Env, key: &SigningKey, rp_id: &str, flags: u8, text: &str) -> Signature {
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

/// Runs `__check_auth` alone. `Err(None)` is a refusal by the host, such as a
/// signature that is not valid.
fn check(env: &Env, signature: Signature) -> Result<(), Option<Error>> {
    check_for(env, &create(env), signature)
}

fn check_for(env: &Env, account: &Address, signature: Signature) -> Result<(), Option<Error>> {
    env.try_invoke_contract_check_auth::<Error>(
        account,
        &BytesN::from_array(env, &PAYLOAD),
        signature.into_val(env),
        &vec![env],
    )
    .map_err(|error: Result<Error, InvokeError>| error.ok())
}

fn check_text(text: &str) -> Result<(), Option<Error>> {
    let env = Env::default();
    let signature = sign(&env, &key(7), "localhost", PRESENT_AND_VERIFIED, text);
    check(&env, signature)
}

#[test]
fn keeps_its_settings() {
    let env = Env::default();
    let config = PlainAccountClient::new(&env, &create(&env)).config();
    let expected = Config {
        origin: String::from_str(&env, ORIGIN),
        owner: public_key(&env, &key(7)),
        rp_id: String::from_str(&env, "localhost"),
    };
    assert_eq!(config, expected);
}

#[test]
fn accepts_an_ordinary_prompt() {
    assert_eq!(check_text(&honest(&PAYLOAD)), Ok(()));
    let more = text(
        "webauthn.get",
        &PAYLOAD,
        ORIGIN,
        r#","crossOrigin":false,"other":"kept for later"}"#,
    );
    assert_eq!(check_text(&more), Ok(()));
}

#[test]
fn an_approved_call_keeps_the_account_for_90_days() {
    const DAY_IN_LEDGERS: u32 = 17_280;
    let env = Env::default();
    let account = create(&env);
    let lifetime = || env.as_contract(&account, || env.storage().instance().get_ttl());
    assert!(lifetime() < 30 * DAY_IN_LEDGERS);
    let text = honest(&PAYLOAD);
    let signature = sign(&env, &key(7), "localhost", PRESENT_AND_VERIFIED, &text);
    assert_eq!(check_for(&env, &account, signature), Ok(()));
    assert_eq!(lifetime(), 90 * DAY_IN_LEDGERS);
}

#[test]
fn refuses_another_kind_of_prompt() {
    for kind in ["webauthn.create", "payment.get"] {
        let text = text(kind, &PAYLOAD, ORIGIN, r#","crossOrigin":false}"#);
        assert_eq!(check_text(&text), Err(Some(Error::WrongType)), "{kind}");
    }
    assert_eq!(check_text(""), Err(Some(Error::WrongType)));
}

#[test]
fn refuses_another_authorization() {
    let result = check_text(&honest(&[8; 32]));
    assert_eq!(result, Err(Some(Error::WrongChallenge)));
}

#[test]
fn refuses_another_page() {
    let end = r#","crossOrigin":false}"#;
    for origin in ["https://localhost:5173", "http://localhost:51730", ""] {
        let text = text("webauthn.get", &PAYLOAD, origin, end);
        assert_eq!(check_text(&text), Err(Some(Error::WrongOrigin)), "{origin}");
    }
    for end in [r#","crossOrigin":true}"#, r#","crossOrigin":falsey}"#, "}"] {
        let text = text("webauthn.get", &PAYLOAD, ORIGIN, end);
        assert_eq!(check_text(&text), Err(Some(Error::WrongOrigin)), "{end}");
    }
}

#[test]
fn refuses_another_authenticator_or_an_unverified_user() {
    let env = Env::default();
    let signed = |rp_id, flags| sign(&env, &key(7), rp_id, flags, &honest(&PAYLOAD));
    let other_site = signed("example.com", PRESENT_AND_VERIFIED);
    assert_eq!(check(&env, other_site), Err(Some(Error::WrongRelyingParty)));
    let present_only = signed("localhost", 0x01);
    assert_eq!(check(&env, present_only), Err(Some(Error::UserNotVerified)));
    let mut short = signed("localhost", PRESENT_AND_VERIFIED);
    short.authenticator_data = short.authenticator_data.slice(..36);
    let result = check(&env, short);
    assert_eq!(result, Err(Some(Error::InvalidAuthenticatorData)));
}

#[test]
fn refuses_another_key_or_a_changed_text() {
    let env = Env::default();
    let flags = PRESENT_AND_VERIFIED;
    let other = sign(&env, &key(8), "localhost", flags, &honest(&PAYLOAD));
    assert_eq!(check(&env, other), Err(None));
    let mut changed = sign(&env, &key(7), "localhost", flags, &honest(&[8; 32]));
    changed.client_data_json = Bytes::from_slice(&env, honest(&PAYLOAD).as_bytes());
    assert_eq!(check(&env, changed), Err(None));
}

/// The limit this account exists to show: the page says one thing, the passkey
/// signs the hash of another, and every check passes.
#[test]
fn pays_whatever_was_signed_once() {
    let env = Env::default();
    let account = create(&env);
    let usd = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    env.mock_all_auths();
    StellarAssetClient::new(&env, &usd).mint(&account, &1_000);
    let stranger = Address::generate(&env);
    let args: Vec<Val> = (account.clone(), stranger.clone(), 500_i128).into_val(&env);
    let args: std::vec::Vec<ScVal> = args
        .iter()
        .map(|arg| ScVal::try_from_val(&env, &arg).unwrap())
        .collect();
    let invocation = SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: ScAddress::from(&usd),
            function_name: "transfer".try_into().unwrap(),
            args: args.try_into().unwrap(),
        }),
        sub_invocations: Default::default(),
    };
    let (nonce, signature_expiration_ledger) = (1, env.ledger().sequence() + 100);
    let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
        network_id: xdr::Hash(env.ledger().network_id().to_array()),
        nonce,
        signature_expiration_ledger,
        invocation: invocation.clone(),
    });
    let preimage = preimage.to_xdr(Limits::none()).unwrap();
    let payload = env.crypto().sha256(&Bytes::from_slice(&env, &preimage));
    let signature: Val = sign(
        &env,
        &key(7),
        "localhost",
        PRESENT_AND_VERIFIED,
        &honest(&payload.to_array()),
    )
    .into_val(&env);
    env.set_auths(&[SorobanAuthorizationEntry {
        credentials: SorobanCredentials::Address(SorobanAddressCredentials {
            address: ScAddress::from(&account),
            nonce,
            signature_expiration_ledger,
            signature: ScVal::try_from_val(&env, &signature).unwrap(),
        }),
        root_invocation: invocation,
    }]);
    let token = TokenClient::new(&env, &usd);
    token.transfer(&account, &stranger, &500);
    assert_eq!(token.balance(&stranger), 500);
    // The host refuses the same authorization a second time.
    assert!(token.try_transfer(&account, &stranger, &500).is_err());
    assert_eq!(token.balance(&account), 500);
}
