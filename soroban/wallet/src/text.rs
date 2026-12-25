//! Short ASCII texts in contract memory, where bytes are cheap to compare.

use soroban_sdk::String;

/// A text of at most `N` bytes.
#[derive(Clone)]
pub struct Text<const N: usize> {
    bytes: [u8; N],
    len: usize,
}

impl<const N: usize> Text<N> {
    /// Returns an empty text.
    pub fn new() -> Self {
        Self {
            bytes: [0; N],
            len: 0,
        }
    }

    /// Joins `parts`. Panics when they do not fit in `N` bytes.
    pub fn join(parts: &[&[u8]]) -> Self {
        let mut text = Self::new();
        for part in parts {
            text.push(part);
        }
        text
    }

    /// Copies a host string, or returns `None` when it does not fit.
    pub fn read(string: &String) -> Option<Self> {
        let len = string.len() as usize;
        let mut text = Self::new();
        string.copy_into_slice(text.bytes.get_mut(..len)?);
        text.len = len;
        Some(text)
    }

    /// Appends `part`. Panics when it does not fit.
    pub fn push(&mut self, part: &[u8]) {
        let end = self.len + part.len();
        self.bytes[self.len..end].copy_from_slice(part);
        self.len = end;
    }

    /// Returns the bytes written so far.
    pub fn as_slice(&self) -> &[u8] {
        &self.bytes[..self.len]
    }
}
