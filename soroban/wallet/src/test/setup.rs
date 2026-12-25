//! Settings refused at creation.

use super::*;

/// Settings of a wallet that would be accepted.
struct Settings {
    key: BytesN<65>,
    site: Site,
    tokens: Vec<AllowedToken>,
    recovery: Address,
    delays: (u64, u64),
}

fn create(change: impl FnOnce(&Env, &Address, &mut Settings)) -> Result<(), Error> {
    let env = Env::default();
    let usd = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let mut settings = Settings {
        key: public_key(&env, &SigningKey::from_slice(&[7; 32]).unwrap()),
        site: site(&env, ORIGIN),
        tokens: vec![&env, token(&env, &usd, "USD")],
        recovery: Address::generate(&env),
        delays: (60, 60),
    };
    change(&env, &usd, &mut settings);
    // The constructor runs inside an existing wallet, because a failed
    // registration only panics and would hide the error.
    let wallet = Fixture::with_karim(env.clone(), Address::generate(&env)).wallet;
    env.as_contract(&wallet, || {
        let Settings {
            key,
            site,
            tokens,
            recovery,
            delays,
        } = settings;
        Wallet::__constructor(env.clone(), key, site, tokens, recovery, delays.0, delays.1)
    })
}

#[test]
fn accepts_valid_settings() {
    assert_eq!(create(|_, _, _| {}), Ok(()));
}

#[test]
fn refuses_an_unusable_key_or_site() {
    let key = create(|env, _, settings| settings.key = BytesN::from_array(env, &[2; 65]));
    assert_eq!(key, Err(Error::InvalidKey));
    let long = "x".repeat(129);
    for origin in ["", "https://a\"b", "https://a\\b", "https://a b", &long] {
        let result = create(|env, _, settings| settings.site = site(env, origin));
        assert_eq!(result, Err(Error::InvalidSite), "{origin}");
    }
}

#[test]
fn accepts_any_key_of_the_curve() {
    // Enough keys to meet both forms of the signature used by the check.
    for seed in 1..=20 {
        let result = create(|env, _, settings| {
            settings.key = public_key(env, &SigningKey::from_slice(&[seed; 32]).unwrap());
        });
        assert_eq!(result, Ok(()));
    }
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn refuses_a_key_outside_the_curve() {
    let _ = create(|_, _, settings| settings.key.set(64, settings.key.get_unchecked(64) ^ 1));
}

#[test]
fn refuses_unusable_tokens() {
    for currency in ["", "US", "usd", "USDC", "U\"D", "XXX"] {
        let result =
            create(|env, usd, settings| settings.tokens = vec![env, token(env, usd, currency)]);
        assert_eq!(result, Err(Error::InvalidToken), "{currency}");
    }
    let none = create(|env, _, settings| settings.tokens = vec![env]);
    assert_eq!(none, Err(Error::InvalidToken));
    let same_currency = create(|env, _, settings| {
        let other = env.register_stellar_asset_contract_v2(Address::generate(env));
        settings
            .tokens
            .push_back(token(env, &other.address(), "USD"));
    });
    assert_eq!(same_currency, Err(Error::InvalidToken));
    let same_token = create(|env, usd, settings| settings.tokens.push_back(token(env, usd, "EUR")));
    assert_eq!(same_token, Err(Error::InvalidToken));
}

#[test]
fn refuses_delays_out_of_range() {
    for delays in [(59, 60), (60, 59), (60, u64::MAX), (u64::MAX, 60)] {
        let result = create(|_, _, settings| settings.delays = delays);
        assert_eq!(result, Err(Error::InvalidDelay));
    }
}
