use soroban_sdk::contracterror;

/// Every refusal of the wallet. The numbers are part of its interface.
///
/// A signature made with another key is not listed: the host's P-256 check
/// stops the call itself, with a `Crypto` error.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    // Creation
    /// The owner key is not an uncompressed P-256 point.
    InvalidKey = 1,
    /// The origin, relying party or icon is empty, too long or needs escaping.
    InvalidSite = 2,
    /// No token, a repeated token or currency, or an unusable currency code.
    InvalidToken = 3,
    /// A delay is outside the accepted range.
    InvalidDelay = 4,
    /// The recovery address, or the address to recover to, is the wallet.
    InvalidRecovery = 5,

    // Contacts
    /// The name holds something else than letters and single spaces, is too
    /// long, or starts like one of the wallet's own messages.
    InvalidName = 10,
    /// The name looks like the name of another contact.
    LookalikeName = 11,
    /// The address already has a name.
    KnownAddress = 12,
    /// The address is not a contact.
    UnknownContact = 13,
    /// The contact list is full.
    TooManyContacts = 14,

    // Recovery
    /// No recovery was started.
    NoRecovery = 20,
    /// The owner can still cancel this recovery.
    RecoveryNotReady = 21,

    // What is being authorized
    /// The signature would authorize no call or several calls.
    NotOneCall = 30,
    /// The call is neither a transfer nor one of the wallet's own actions.
    CallNotAllowed = 31,
    /// The transferred token was not listed at creation.
    TokenNotAllowed = 32,
    /// The destination carries a multiplexed id, which would not be displayed.
    MuxedPayee = 33,
    /// The amount is zero or negative.
    InvalidAmount = 34,

    // What was signed
    /// The authenticator data is cut short.
    InvalidAuthenticatorData = 40,
    /// The passkey or the dialog belongs to another relying party.
    WrongRelyingParty = 41,
    /// The authenticator did not verify the user.
    UserNotVerified = 42,
    /// The signed text is longer than the wallet reads.
    TextTooLong = 43,
    /// Not a payment dialog, for example an ordinary passkey prompt.
    WrongType = 44,
    /// The signature was made for another authorization.
    WrongChallenge = 45,
    /// The dialog was opened by another site or inside a frame.
    WrongOrigin = 46,
    /// The dialog showed another payee.
    WrongPayee = 47,
    /// The dialog showed another amount or currency.
    WrongAmount = 48,
    /// The dialog showed another instrument name, icon or details.
    WrongInstrument = 49,
    /// The signed text holds a member the wallet does not accept.
    UnexpectedMember = 50,
}
