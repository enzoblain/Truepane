//! Tests. Signatures are GENERATED with a throwaway key, except in `chromium`,
//! which uses samples captured from a browser.

mod authorization;
mod chromium;
mod contacts;
mod dialog;
mod events;
mod recovery;
mod setup;
mod storage;

extern crate std;

use p256::ecdsa::{signature::Signer, SigningKey};
use soroban_sdk::{
    auth::{Context, ContractContext},
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    vec,
    xdr::{
        Hash, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs, Limits,
        ScAddress, ScVal, SorobanAddressCredentials, SorobanAuthorizationEntry,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, WriteXdr,
    },
    Address, Bytes, BytesN, Env, IntoVal, InvokeError, String, Symbol, TryFromVal, Val, Vec,
};
use std::format;

use crate::{AllowedToken, Error, Signature, Site, Wallet, WalletClient};

pub const ORIGIN: &str = "http://localhost:5173";
pub const ICON: &str = "http://localhost:5173/instrument.png";
pub const CONTACT_DELAY: u64 = 3_600;
pub const RECOVERY_DELAY: u64 = 86_400;
const START: u64 = 1_700_000_000;
const PRESENT_AND_VERIFIED: u8 = 0x05;

/// What a dialog displayed.
#[derive(Clone)]
pub struct Dialog {
    pub payee: std::string::String,
    pub amount: std::string::String,
    pub currency: std::string::String,
    pub instrument: std::string::String,
    pub details: std::string::String,
}

impl Dialog {
    pub fn contact(payee: &str, amount: &str) -> Self {
        Self::new(payee, amount, "USD", "Truepane wallet", "Stellar testnet")
    }

    pub fn unknown(address: &Address, amount: &str) -> Self {
        let address = display(address);
        let (first, second) = address.split_at(28);
        Self::new(first, amount, "USD", "Payee address, second half", second)
    }

    pub fn about(message: &str, address: &Address) -> Self {
        let address = display(address);
        let (first, second) = address.split_at(28);
        Self::new(message, "0.00", "XXX", first, second)
    }

    pub fn new(payee: &str, amount: &str, currency: &str, instrument: &str, details: &str) -> Self {
        Self {
            payee: payee.into(),
            amount: amount.into(),
            currency: currency.into(),
            instrument: instrument.into(),
            details: details.into(),
        }
    }

    /// Writes the text as docs/dialog-spike.md lays it out, without using the
    /// contract's code.
    pub fn text(&self, payload: &[u8; 32]) -> std::string::String {
        let challenge = base64url(payload);
        let Self {
            payee,
            amount,
            currency,
            instrument,
            details,
        } = self;
        format!(
            r#"{{"type":"payment.get","challenge":"{challenge}","origin":"{ORIGIN}","crossOrigin":false,"payment":{{"rpId":"localhost","topOrigin":"{ORIGIN}","payeeName":"{payee}","paymentEntitiesLogos":[],"total":{{"value":"{amount}","currency":"{currency}"}},"instrument":{{"icon":"{ICON}","displayName":"{instrument}","details":"{details}"}}}}}}"#
        )
    }
}

fn base64url(bytes: &[u8]) -> std::string::String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let bits: std::vec::Vec<u8> = bytes
        .iter()
        .flat_map(|byte| (0..8).rev().map(move |bit| byte >> bit & 1))
        .collect();
    bits.chunks(6)
        .map(|group| {
            let value = (0..6).fold(0, |value, bit| value << 1 | group.get(bit).unwrap_or(&0));
            ALPHABET[value as usize] as char
        })
        .collect()
}

pub fn display(address: &Address) -> std::string::String {
    let mut strkey = [0; 56];
    address.to_string().copy_into_slice(&mut strkey);
    std::string::String::from_utf8(strkey.to_vec()).unwrap()
}

/// A wallet with 1,000 dollars and an active contact, Karim.
pub struct Fixture {
    pub env: Env,
    pub wallet: Address,
    pub usd: Address,
    pub karim: Address,
    pub recovery: Address,
    pub key: SigningKey,
    nonce: core::cell::Cell<i64>,
}

impl Fixture {
    pub fn new() -> Self {
        let env = Env::default();
        let karim = Address::generate(&env);
        Self::with_karim(env, karim)
    }

    pub fn with_karim(env: Env, karim: Address) -> Self {
        let owner = public_key(&env, &signing_key());
        let site = site(&env, ORIGIN);
        Self::with_owner(env, karim, owner, site)
    }

    /// A wallet for another passkey or page. [`Fixture::sign`] still signs with
    /// the generated key, so its signatures are valid only if `owner` is that key.
    pub fn with_owner(env: Env, karim: Address, owner: BytesN<65>, site: Site) -> Self {
        env.ledger().set_timestamp(START);
        let recovery = Address::generate(&env);
        let usd = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let wallet = env.register(
            Wallet,
            (
                owner,
                site,
                vec![&env, token(&env, &usd, "USD")],
                recovery.clone(),
                CONTACT_DELAY,
                RECOVERY_DELAY,
            ),
        );
        env.mock_all_auths();
        StellarAssetClient::new(&env, &usd).mint(&wallet, &10_000_000_000);
        let client = WalletClient::new(&env, &wallet);
        let revision = client.contacts_revision();
        client.add_contact(&String::from_str(&env, "Karim"), &karim, &revision);
        env.ledger().set_timestamp(START + CONTACT_DELAY);
        // Leaves the mocked mode: from here on, signatures are really checked.
        env.set_auths(&[]);
        Self {
            env,
            wallet,
            usd,
            karim,
            recovery,
            key: signing_key(),
            nonce: core::cell::Cell::new(1),
        }
    }

    pub fn client(&self) -> WalletClient<'_> {
        WalletClient::new(&self.env, &self.wallet)
    }

    pub fn wait(&self, seconds: u64) {
        let now = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(now + seconds);
    }

    pub fn string(&self, text: &str) -> String {
        String::from_str(&self.env, text)
    }

    pub fn call(&self, contract: &Address, function: &str, args: Vec<Val>) -> Context {
        Context::Contract(ContractContext {
            contract: contract.clone(),
            fn_name: Symbol::new(&self.env, function),
            args,
        })
    }

    pub fn transfer_args(&self, to: &Address, amount: i128) -> Vec<Val> {
        (self.wallet.clone(), to.clone(), amount).into_val(&self.env)
    }

    pub fn transfer(&self, to: &Address, amount: i128) -> Context {
        self.call(&self.usd, "transfer", self.transfer_args(to, amount))
    }

    pub fn sign(&self, text: &str) -> Signature {
        self.sign_with(&self.key, "localhost", PRESENT_AND_VERIFIED, text)
    }

    pub fn sign_with(&self, key: &SigningKey, rp_id: &str, flags: u8, text: &str) -> Signature {
        let env = &self.env;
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

    /// Runs `__check_auth` alone. `Err(None)` is a refusal by the host, such as
    /// a signature that is not valid.
    pub fn check(
        &self,
        payload: &[u8; 32],
        signature: &Signature,
        calls: Vec<Context>,
    ) -> Result<(), Option<Error>> {
        self.env
            .try_invoke_contract_check_auth::<Error>(
                &self.wallet,
                &BytesN::from_array(&self.env, payload),
                signature.into_val(&self.env),
                &calls,
            )
            .map_err(|error: Result<Error, InvokeError>| error.ok())
    }

    /// Runs `__check_auth` for one call, with a valid signature of `dialog`.
    pub fn check_dialog(&self, call: Context, dialog: &Dialog) -> Result<(), Option<Error>> {
        let payload = [9; 32];
        let signature = self.sign(&dialog.text(&payload));
        self.check(&payload, &signature, vec![&self.env, call])
    }

    /// Signs a real authorization entry for one call, nonce included.
    pub fn entry(
        &self,
        contract: &Address,
        function: &str,
        args: Vec<Val>,
        dialog: &Dialog,
    ) -> SorobanAuthorizationEntry {
        let invocation = self.invocation(contract, function, args);
        self.sign_entry(invocation, dialog)
    }

    pub fn invocation(
        &self,
        contract: &Address,
        function: &str,
        args: Vec<Val>,
    ) -> SorobanAuthorizedInvocation {
        let args: std::vec::Vec<ScVal> = args
            .iter()
            .map(|arg| ScVal::try_from_val(&self.env, &arg).unwrap())
            .collect();
        SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: ScAddress::from(contract),
                function_name: function.try_into().unwrap(),
                args: args.try_into().unwrap(),
            }),
            sub_invocations: Default::default(),
        }
    }

    pub fn sign_entry(
        &self,
        invocation: SorobanAuthorizedInvocation,
        dialog: &Dialog,
    ) -> SorobanAuthorizationEntry {
        let env = &self.env;
        let nonce = self.nonce.replace(self.nonce.get() + 1);
        let signature_expiration_ledger = env.ledger().sequence() + 100;
        let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
            network_id: Hash(env.ledger().network_id().to_array()),
            nonce,
            signature_expiration_ledger,
            invocation: invocation.clone(),
        });
        let preimage = preimage.to_xdr(Limits::none()).unwrap();
        let payload = env
            .crypto()
            .sha256(&Bytes::from_slice(env, &preimage))
            .to_array();
        let signature: Val = self.sign(&dialog.text(&payload)).into_val(env);
        SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: ScAddress::from(&self.wallet),
                nonce,
                signature_expiration_ledger,
                signature: ScVal::try_from_val(env, &signature).unwrap(),
            }),
            root_invocation: invocation,
        }
    }

    /// Everything the host logged for the last call. A caller sees only that the
    /// authorization failed; the reason is here.
    pub fn log(&self) -> std::string::String {
        format!("{:?}", self.env.host().get_diagnostic_events().unwrap())
    }

    /// Lets the owner approve one of the wallet's own actions for real.
    pub fn approve(&self, function: &str, args: Vec<Val>, dialog: &Dialog) {
        let entry = self.entry(&self.wallet, function, args, dialog);
        self.env.set_auths(&[entry]);
    }
}

fn signing_key() -> SigningKey {
    SigningKey::from_slice(&[7; 32]).unwrap()
}

pub fn public_key(env: &Env, key: &SigningKey) -> BytesN<65> {
    let point = key.verifying_key().to_encoded_point(false);
    BytesN::from_array(env, point.as_bytes().try_into().unwrap())
}

pub fn site(env: &Env, origin: &str) -> Site {
    Site {
        icon: String::from_str(env, ICON),
        origin: String::from_str(env, origin),
        rp_id: String::from_str(env, "localhost"),
    }
}

pub fn token(env: &Env, address: &Address, currency: &str) -> AllowedToken {
    AllowedToken {
        address: address.clone(),
        currency: String::from_str(env, currency),
    }
}
