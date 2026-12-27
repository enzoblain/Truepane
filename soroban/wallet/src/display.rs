//! What the dialog must have been asked to show for the call being authorized.
//! This is the only place that decides it, from the call and the stored
//! settings, never from what the page says.

use soroban_sdk::{
    auth::{Context, ContractContext},
    Address, Env, Symbol, TryFromVal, Val, Vec,
};

use crate::{
    contacts::{self, Name},
    errors::Error,
    storage,
    text::Text,
    types::Config,
};

/// Strkey length of an account (`G…`) or a contract (`C…`).
const ADDRESS_LENGTH: usize = 56;
const HALF: usize = ADDRESS_LENGTH / 2;
/// Digits of the largest `i128`.
const MAX_DIGITS: usize = 39;
/// Fewest decimals written, as people expect for money.
const MIN_DECIMALS: usize = 2;
/// The dialog rounds anything beyond ten decimals.
pub const MAX_DECIMALS: u32 = 10;
/// ISO 4217 code for "no currency". No token may use it.
pub const NO_CURRENCY: &[u8] = b"XXX";

const WALLET_NAME: &[u8] = b"Truepane wallet";
const WALLET_DETAILS: &[u8] = b"Stellar testnet";
const SECOND_HALF_LABEL: &[u8] = b"Payee address, second half";

/// The parts of the dialog that depend on the call.
pub struct Shown {
    /// `payeeName`.
    pub payee: Text<32>,
    /// `total.value`.
    pub amount: Text<48>,
    /// `total.currency`.
    pub currency: Text<3>,
    /// `instrument.displayName`.
    pub instrument: Text<32>,
    /// `instrument.details`.
    pub details: Text<32>,
}

impl Shown {
    /// A message that pays nothing. A payment is always positive and never in
    /// [`NO_CURRENCY`], so the two cannot be confused.
    fn message(payee: Text<32>, instrument: &[u8], details: &[u8]) -> Self {
        Self {
            payee,
            amount: Text::join(&[b"0.00"]),
            currency: Text::join(&[NO_CURRENCY]),
            instrument: Text::join(&[instrument]),
            details: Text::join(&[details]),
        }
    }
}

/// Returns what the dialog must have been asked to show for these calls.
///
/// # Errors
/// Anything but one accepted call is refused: see [`Error::NotOneCall`],
/// [`Error::CallNotAllowed`] and the errors that follow them.
pub fn expected(env: &Env, config: &Config, contexts: &Vec<Context>) -> Result<Shown, Error> {
    if contexts.len() != 1 {
        return Err(Error::NotOneCall);
    }
    let Some(Context::Contract(call)) = contexts.first() else {
        return Err(Error::CallNotAllowed);
    };
    if call.contract == env.current_contract_address() {
        own_action(env, &call)
    } else {
        transfer(env, config, &call)
    }
}

fn transfer(env: &Env, config: &Config, call: &ContractContext) -> Result<Shown, Error> {
    if call.fn_name != Symbol::new(env, "transfer") || call.args.len() != 3 {
        return Err(Error::CallNotAllowed);
    }
    let token = config
        .tokens
        .iter()
        .find(|token| token.address == call.contract)
        .ok_or(Error::TokenNotAllowed)?;
    let from: Address = argument(env, call, 0)?;
    if from != env.current_contract_address() {
        return Err(Error::CallNotAllowed);
    }
    // A multiplexed destination is another type of value, so it fails here.
    let to: Address = argument(env, call, 1).map_err(|_| Error::MuxedPayee)?;
    let amount: i128 = argument(env, call, 2)?;
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }

    let (payee, instrument, details) = match contacts::active_name(env, &to)? {
        Some(name) => (
            Text::join(&[name.as_slice()]),
            Text::join(&[WALLET_NAME]),
            Text::join(&[WALLET_DETAILS]),
        ),
        None => {
            let (first, second) = halves(&to);
            (
                Text::join(&[&first]),
                Text::join(&[SECOND_HALF_LABEL]),
                Text::join(&[&second]),
            )
        }
    };
    Ok(Shown {
        payee,
        amount: amount_text(amount.unsigned_abs(), token.decimals as usize),
        currency: Text::read(&token.currency).ok_or(Error::InvalidToken)?,
        instrument,
        details,
    })
}

/// The wallet asks for its own authorization in these three functions only.
fn own_action(env: &Env, call: &ContractContext) -> Result<Shown, Error> {
    if call.fn_name == Symbol::new(env, "add_contact") {
        let name = Name::parse(&argument(env, call, 0)?)?;
        return Ok(contact_message(
            b"Add contact ",
            &name,
            &argument(env, call, 1)?,
        ));
    }
    if call.fn_name == Symbol::new(env, "remove_contact") {
        let address = argument(env, call, 0)?;
        let (_, contact) =
            contacts::find(&storage::contacts(env), &address).ok_or(Error::UnknownContact)?;
        return Ok(contact_message(
            b"Remove contact ",
            &Name::parse(&contact.name)?,
            &address,
        ));
    }
    if call.fn_name == Symbol::new(env, "cancel_recovery") {
        let (first, second) = halves(&argument(env, call, 0)?);
        let day = day_text(argument(env, call, 1)?);
        return Ok(Shown::message(
            Text::join(&[b"Cancel recovery ", day.as_slice()]),
            &first,
            &second,
        ));
    }
    Err(Error::CallNotAllowed)
}

fn contact_message(action: &[u8], name: &Name, address: &Address) -> Shown {
    let (first, second) = halves(address);
    Shown::message(Text::join(&[action, name.as_slice()]), &first, &second)
}

fn argument<T: TryFromVal<Env, Val>>(
    env: &Env,
    call: &ContractContext,
    index: u32,
) -> Result<T, Error> {
    let value = call.args.get(index).ok_or(Error::CallNotAllowed)?;
    T::try_from_val(env, &value).map_err(|_| Error::CallNotAllowed)
}

/// Splits an address in the two parts that the dialog was asked to show.
fn halves(address: &Address) -> ([u8; HALF], [u8; HALF]) {
    let mut strkey = [0; ADDRESS_LENGTH];
    address.to_string().copy_into_slice(&mut strkey);
    let (mut first, mut second) = ([0; HALF], [0; HALF]);
    first.copy_from_slice(&strkey[..HALF]);
    second.copy_from_slice(&strkey[HALF..]);
    (first, second)
}

/// Writes the UTC day of a ledger time, as `2026-12-29`. The hour does not fit
/// on the line; the challenge covers the exact time.
pub fn day_text(seconds: u64) -> Text<10> {
    // Howard Hinnant's `civil_from_days`: years start in March, so that the
    // leap day comes last. https://howardhinnant.github.io/date_algorithms.html
    let days = seconds / 86_400 + 719_468;
    let era = days / 146_097;
    let day_of_era = days % 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
    let month = (shifted_month + 2) % 12 + 1;
    let year = 400 * era + year_of_era + u64::from(month <= 2);

    let digit = |value: u64| b'0' + (value % 10) as u8;
    Text::join(&[&[
        digit(year / 1_000),
        digit(year / 100),
        digit(year / 10),
        digit(year),
        b'-',
        digit(month / 10),
        digit(month),
        b'-',
        digit(day / 10),
        digit(day),
    ]])
}

/// Writes an amount in full. Zeros are dropped only at the end and only after
/// the second decimal, so each amount has exactly one text.
pub fn amount_text(units: u128, decimals: usize) -> Text<48> {
    // Digits from the right, padded so that one is left before the point.
    let mut digits = [b'0'; MAX_DIGITS + 1];
    let mut start = digits.len();
    let mut rest = units;
    while rest > 0 {
        start -= 1;
        digits[start] = b'0' + (rest % 10) as u8;
        rest /= 10;
    }
    let point = digits.len() - decimals;
    let whole = &digits[start.min(point - 1)..point];
    let mut fraction = &digits[point..];
    while fraction.len() > MIN_DECIMALS && fraction.ends_with(b"0") {
        fraction = &fraction[..fraction.len() - 1];
    }
    let padding = &b"00"[..MIN_DECIMALS.saturating_sub(fraction.len())];
    Text::join(&[whole, b".", fraction, padding])
}
