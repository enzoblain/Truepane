use soroban_sdk::contracterror;

/// Refusals of the ordinary account. Same names and numbers as the wallet's,
/// for the checks they share.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The owner key is not an uncompressed P-256 point.
    InvalidKey = 101,
    /// The authenticator data is cut short.
    InvalidAuthenticatorData = 140,
    /// The passkey belongs to another relying party.
    WrongRelyingParty = 141,
    /// The authenticator did not verify the user.
    UserNotVerified = 142,
    /// Not an ordinary passkey prompt.
    WrongType = 144,
    /// The signature was made for another authorization.
    WrongChallenge = 145,
    /// The prompt was opened by another site or inside a frame.
    WrongOrigin = 146,
}
