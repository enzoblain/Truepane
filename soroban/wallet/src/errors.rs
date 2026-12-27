//! Every refusal of the wallet.
//!
//! "Showed" and "displayed" below mean what the dialog was asked to show: the
//! contract cannot know what appeared. These comments are part of the compiled
//! contract, so correcting them would change its published hash.

use soroban_sdk::contracterror;

/// Every refusal of the wallet. The numbers are part of its interface. They
/// start above 100 because an error of a token comes through unchanged, and
/// Stellar's own token uses the numbers up to 15.
///
/// A signature made with another key, or an owner key outside the curve, is not
/// listed: the host's P-256 check stops the call itself, with a `Crypto` error.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    // Creation
    /// The owner key is not an uncompressed P-256 point.
    InvalidKey = 101,
    /// The origin, relying party or icon is empty, too long or needs escaping.
    InvalidSite = 102,
    /// No token, a repeated token or currency, or an unusable currency code.
    InvalidToken = 103,
    /// A delay is outside the accepted range.
    InvalidDelay = 104,
    /// The recovery address, or the address to recover to, is the wallet.
    InvalidRecovery = 105,

    // Contacts
    /// The name holds something else than letters and single spaces, is too
    /// long, or starts like one of the wallet's own messages.
    InvalidName = 110,
    /// The name looks like the name of another contact.
    LookalikeName = 111,
    /// The address already has a name.
    KnownAddress = 112,
    /// The address is not a contact.
    UnknownContact = 113,
    /// The contact list is full.
    TooManyContacts = 114,
    /// The contacts changed since this call was prepared.
    StaleRevision = 115,

    // Recovery
    /// No recovery was started.
    NoRecovery = 120,
    /// The owner can still cancel this recovery.
    RecoveryNotReady = 121,
    /// The recovery in progress is not the one to cancel.
    WrongRecovery = 122,

    // What is being authorized
    /// The signature would authorize no call or several calls.
    NotOneCall = 130,
    /// The call is neither a transfer nor one of the wallet's own actions.
    CallNotAllowed = 131,
    /// The transferred token was not listed at creation.
    TokenNotAllowed = 132,
    /// The destination carries a multiplexed id, which would not be displayed.
    MuxedPayee = 133,
    /// The amount is zero or negative.
    InvalidAmount = 134,

    // What was signed
    /// The authenticator data is cut short.
    InvalidAuthenticatorData = 140,
    /// The passkey or the dialog belongs to another relying party.
    WrongRelyingParty = 141,
    /// The authenticator did not verify the user.
    UserNotVerified = 142,
    /// The signed text is longer than the wallet reads.
    TextTooLong = 143,
    /// Not a payment dialog, for example an ordinary passkey prompt.
    WrongType = 144,
    /// The signature was made for another authorization.
    WrongChallenge = 145,
    /// The dialog was opened by another site or inside a frame.
    WrongOrigin = 146,
    /// The dialog showed another payee.
    WrongPayee = 147,
    /// The dialog showed another amount or currency.
    WrongAmount = 148,
    /// The dialog showed another instrument name, icon or details.
    WrongInstrument = 149,
    /// The signed text holds a member the wallet does not accept.
    UnexpectedMember = 150,
}
