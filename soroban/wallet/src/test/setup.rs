//! Settings accepted and refused at creation.

use super::*;
use soroban_sdk::{contract, contractimpl, symbol_short};

/// A token that only tells its decimals: a Stellar asset always has 7.
#[contract]
struct Coin;

#[contractimpl]
impl Coin {
    pub fn __constructor(env: Env, decimals: u32) {
        let key = symbol_short!("decimals");
        env.storage().instance().set(&key, &decimals);
    }

    pub fn decimals(env: Env) -> u32 {
        let key = symbol_short!("decimals");
        env.storage().instance().get(&key).unwrap()
    }
}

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
        key: public_key(&env, &key(7)),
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
    // Each part of the site, with the longest text it may hold.
    type Part = fn(&mut Site) -> &mut String;
    let parts: [(Part, usize); 3] = [
        (|site| &mut site.origin, 128),
        (|site| &mut site.rp_id, 128),
        (|site| &mut site.icon, 256),
    ];
    for (part, longest) in parts {
        let with = |text: &str| {
            create(|env, _, settings| *part(&mut settings.site) = String::from_str(env, text))
        };
        assert_eq!(with(&"x".repeat(longest)), Ok(()));
        let long = "x".repeat(longest + 1);
        for text in ["", "https://a\"b", "https://a\\b", "https://a b", &long] {
            assert_eq!(with(text), Err(Error::InvalidSite), "{text}");
        }
    }
}

#[test]
fn accepts_any_key_of_the_curve() {
    // Enough keys to meet both forms of the signature used by the check.
    for seed in 1..=20 {
        let result = create(|env, _, settings| {
            settings.key = public_key(env, &key(seed));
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
fn accepts_only_the_decimals_that_the_dialog_can_show() {
    for (decimals, expected) in [
        (0, Ok(())),
        (10, Ok(())),
        (11, Err(Error::InvalidToken)),
        (u32::MAX, Err(Error::InvalidToken)),
    ] {
        let result = create(|env, _, settings| {
            let coin = env.register(Coin, (decimals,));
            settings.tokens = vec![env, token(env, &coin, "EUR")];
        });
        assert_eq!(result, expected, "{decimals}");
    }
}

#[test]
fn accepts_delays_from_one_minute_to_90_days() {
    const LONGEST: u64 = 90 * 86_400;
    for (delay, expected) in [
        (59, Err(Error::InvalidDelay)),
        (60, Ok(())),
        (LONGEST, Ok(())),
        (LONGEST + 1, Err(Error::InvalidDelay)),
        (u64::MAX, Err(Error::InvalidDelay)),
    ] {
        for delays in [(delay, 3_600), (3_600, delay)] {
            let result = create(|_, _, settings| settings.delays = delays);
            assert_eq!(result, expected, "{delays:?}");
        }
    }
}

#[test]
fn refuses_to_be_its_own_recovery_address() {
    let fixture = Fixture::new();
    let env = &fixture.env;
    let result = env.as_contract(&fixture.wallet, || {
        Wallet::__constructor(
            env.clone(),
            public_key(env, &fixture.key),
            site(env, ORIGIN),
            vec![env, token(env, &fixture.usd, "USD")],
            fixture.wallet.clone(),
            CONTACT_DELAY,
            RECOVERY_DELAY,
        )
    });
    assert_eq!(result, Err(Error::InvalidRecovery));
}
