//! Contact names. A name replaces an address in the dialog, so two names that
//! look alike would let one person be paid instead of another.

use soroban_sdk::{Address, Env, String, Vec};

use crate::{errors::Error, storage, text::Text, types::Contact};

/// Longest name: `Add contact <name>` then fits in the 28 characters that one
/// line of the dialog is expected to show.
const MAX_NAME: usize = 16;
/// Every payment reads the whole list, so it is kept short.
const MAX_CONTACTS: u32 = 32;
/// Openings of the wallet's own messages (see `display.rs`).
const RESERVED: [&[u8]; 3] = [b"Add contact", b"Remove contact", b"Cancel recovery"];

/// A name made only of ASCII letters and single inner spaces. It therefore
/// needs no escaping in the signed text.
pub struct Name(Text<MAX_NAME>);

impl Name {
    /// Checks a name.
    ///
    /// # Errors
    /// [`Error::InvalidName`] when it is empty, too long, holds another
    /// character or starts like one of the wallet's own messages.
    pub fn parse(name: &String) -> Result<Self, Error> {
        let text = Text::read(name).ok_or(Error::InvalidName)?;
        let mut after_letter = false;
        for byte in text.as_slice() {
            if !(byte.is_ascii_alphabetic() || (*byte == b' ' && after_letter)) {
                return Err(Error::InvalidName);
            }
            after_letter = *byte != b' ';
        }
        let look = look(text.as_slice());
        let reserved = RESERVED
            .iter()
            .any(|opening| look.as_slice().starts_with(self::look(opening).as_slice()));
        if !after_letter || reserved {
            return Err(Error::InvalidName);
        }
        Ok(Self(text))
    }

    /// Returns the name as the dialog is asked to show it.
    pub fn as_slice(&self) -> &[u8] {
        self.0.as_slice()
    }

    /// Tells whether two names could be taken for each other.
    fn looks_like(&self, other: &Self) -> bool {
        look(self.as_slice()).as_slice() == look(other.as_slice()).as_slice()
    }
}

/// Reduces a name to its look: case and spaces are dropped, `i` becomes `l`,
/// and letters that resemble a pair are written as that pair (`m` as `rn`).
/// Expanding rather than shortening gives one result whatever the reading
/// order: `vw` and `wv` both become `vvv`.
fn look(name: &[u8]) -> Text<{ 2 * MAX_NAME }> {
    let mut look = Text::new();
    for byte in name {
        match byte.to_ascii_lowercase() {
            b' ' => {}
            b'i' => look.push(b"l"),
            b'm' => look.push(b"rn"),
            b'w' => look.push(b"vv"),
            b'd' => look.push(b"cl"),
            letter => look.push(&[letter]),
        }
    }
    look
}

/// Finds a contact by address, active or not.
pub fn find(contacts: &Vec<Contact>, address: &Address) -> Option<(u32, Contact)> {
    (0..).zip(contacts).find(|(_, c)| c.address == *address)
}

/// Returns the name to show instead of `address`, once its delay has passed.
pub fn active_name(env: &Env, address: &Address) -> Result<Option<Name>, Error> {
    match find(&storage::contacts(env), address) {
        Some((_, contact)) if contact.active_at <= env.ledger().timestamp() => {
            Name::parse(&contact.name).map(Some)
        }
        _ => Ok(None),
    }
}

/// Requires a change to have been prepared for the contacts as they are now.
/// Without this, an approval kept by a hacked page could bring back a contact
/// that the owner has removed since.
///
/// # Errors
/// [`Error::StaleRevision`].
pub fn check_revision(env: &Env, revision: u64) -> Result<(), Error> {
    if revision == storage::contacts_revision(env) {
        Ok(())
    } else {
        Err(Error::StaleRevision)
    }
}

/// Checks that a contact can be added next to `contacts`.
///
/// # Errors
/// [`Error::InvalidName`], [`Error::LookalikeName`], [`Error::KnownAddress`]
/// or [`Error::TooManyContacts`].
pub fn check_new(contacts: &Vec<Contact>, name: &String, address: &Address) -> Result<(), Error> {
    let name = Name::parse(name)?;
    if contacts.len() >= MAX_CONTACTS {
        return Err(Error::TooManyContacts);
    }
    for contact in contacts {
        if contact.address == *address {
            return Err(Error::KnownAddress);
        }
        if name.looks_like(&Name::parse(&contact.name)?) {
            return Err(Error::LookalikeName);
        }
    }
    Ok(())
}
