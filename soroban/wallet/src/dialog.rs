//! Compares the signed text with what the dialog must have been asked to show.
//! The rule and its sources are in docs/dialog-spike.md.

use crate::{display::Shown, errors::Error, text::Text};

/// The site as the browser writes it.
pub struct SiteText {
    /// Origin, without a trailing slash.
    pub origin: Text<128>,
    /// Relying party id.
    pub rp_id: Text<128>,
    /// Icon URL.
    pub icon: Text<256>,
}

/// Members already compared: a second one could be read instead of the first.
const COMPARED: [&[u8]; 6] = [
    b"type",
    b"challenge",
    b"origin",
    b"crossOrigin",
    b"topOrigin",
    b"payment",
];

/// Requires `text` to be the `clientDataJSON` of a payment dialog opened by
/// `site`, for `challenge`, and asked to show `shown`.
///
/// # Errors
/// The first difference found, from [`Error::WrongType`] to
/// [`Error::UnexpectedMember`].
pub fn check(text: &[u8], challenge: &[u8], site: &SiteText, shown: &Shown) -> Result<(), Error> {
    let origin = site.origin.as_slice();
    let mut text = Reader { rest: text };
    text.member(b"{\"type\":\"", b"payment.get", Error::WrongType)?;
    text.member(b",\"challenge\":\"", challenge, Error::WrongChallenge)?;
    text.member(b",\"origin\":\"", origin, Error::WrongOrigin)?;
    text.expect(b",\"crossOrigin\":", Error::UnexpectedMember)?;
    text.expect(b"false", Error::WrongOrigin)?;
    text.member(
        b",\"payment\":{\"rpId\":\"",
        site.rp_id.as_slice(),
        Error::WrongRelyingParty,
    )?;
    text.member(b",\"topOrigin\":\"", origin, Error::WrongOrigin)?;
    text.member(
        b",\"payeeName\":\"",
        shown.payee.as_slice(),
        Error::WrongPayee,
    )?;
    // Chromium writes the empty list, the specification omits it.
    text.skip(b",\"paymentEntitiesLogos\":[]");
    text.member(
        b",\"total\":{\"value\":\"",
        shown.amount.as_slice(),
        Error::WrongAmount,
    )?;
    text.member(
        b",\"currency\":\"",
        shown.currency.as_slice(),
        Error::WrongAmount,
    )?;
    text.member(
        b"},\"instrument\":{\"icon\":\"",
        site.icon.as_slice(),
        Error::WrongInstrument,
    )?;
    text.member(
        b",\"displayName\":\"",
        shown.instrument.as_slice(),
        Error::WrongInstrument,
    )?;
    text.member(
        b",\"details\":\"",
        shown.details.as_slice(),
        Error::WrongInstrument,
    )?;
    text.expect(b"}", Error::UnexpectedMember)?;
    text.end_of_payment()
        .and_then(|()| text.added_members())
        .ok_or(Error::UnexpectedMember)
}

struct Reader<'a> {
    rest: &'a [u8],
}

impl Reader<'_> {
    /// Moves past `part` if it comes next.
    fn skip(&mut self, part: &[u8]) -> bool {
        match self.rest.strip_prefix(part) {
            Some(rest) => {
                self.rest = rest;
                true
            }
            None => false,
        }
    }

    fn expect(&mut self, part: &[u8], error: Error) -> Result<(), Error> {
        if self.skip(part) {
            Ok(())
        } else {
            Err(error)
        }
    }

    /// Reads `opening`, which ends with a quote, then `value` and its closing
    /// quote. Only a different value gives `error`.
    fn member(&mut self, opening: &[u8], value: &[u8], error: Error) -> Result<(), Error> {
        self.expect(opening, Error::UnexpectedMember)?;
        self.expect(value, error)?;
        self.expect(b"\"", error)
    }

    /// Closes `payment`. The dialog may show everything in it, so only the
    /// known browser-bound key may follow the instrument.
    fn end_of_payment(&mut self) -> Option<()> {
        if self.skip(b",\"browserBoundPublicKey\":\"") {
            let end = self.rest.iter().position(|byte| {
                !(byte.is_ascii_alphanumeric() || *byte == b'-' || *byte == b'_')
            })?;
            if end == 0 {
                return None;
            }
            self.rest = &self.rest[end..];
            self.skip(b"\"").then_some(())?;
        }
        self.skip(b"}").then_some(())
    }

    /// Reads what follows `payment`. The page asks for none of it, and Chromium
    /// adds a member there on purpose, so any new name is accepted.
    fn added_members(&mut self) -> Option<()> {
        while self.skip(b",") {
            self.skip(b"\"").then_some(())?;
            let end = self.rest.iter().position(|byte| *byte == b'"')?;
            let (name, rest) = self.rest.split_at(end);
            // An escape could spell a compared name in another way.
            if name.contains(&b'\\') || COMPARED.contains(&name) {
                return None;
            }
            self.rest = rest;
            self.skip(b"\":").then_some(())?;
            self.value()?;
        }
        (self.rest == b"}").then_some(())
    }

    /// Moves to the `,` or `}` that ends a value, by counting brackets outside
    /// strings. The value itself is not validated: no decision depends on it.
    fn value(&mut self) -> Option<()> {
        let mut depth = 0u32;
        let mut in_string = false;
        let mut at = 0;
        loop {
            match (in_string, *self.rest.get(at)?) {
                (true, b'\\') => at += 1,
                (true, b'"') => in_string = false,
                (true, _) => {}
                (false, b'"') => in_string = true,
                (false, b'{' | b'[') => depth += 1,
                (false, b',' | b'}') if depth == 0 => break,
                (false, b'}' | b']') => depth = depth.checked_sub(1)?,
                (false, _) => {}
            }
            at += 1;
        }
        self.rest = &self.rest[at..];
        (at > 0).then_some(())
    }
}
