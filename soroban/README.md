# Truepane contracts

`wallet/` is a smart account that pays only what the browser's payment dialog displayed. This page is its interface, for the web app and the scripts.

```bash
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
stellar contract build   # target/wasm32v1-none/release/truepane_wallet.wasm
```

A plain `cargo build` for `wasm32v1-none` stops on purpose: soroban-sdk 28 requires the Stellar CLI, which finishes the contract's interface.

## What it checks

`__check_auth` accepts a signature only if all of this holds:

1. It authorizes **exactly one** call: `transfer` of an allowed token from the wallet, with a positive amount and no multiplexed id, or one of the wallet's three owner actions below.
2. The signed text is the payment dialog text that this call must have produced, for this authorization, on this site. [docs/dialog-spike.md](../docs/dialog-spike.md) gives the text and the few differences accepted.
3. The authenticator belongs to the site and verified the user.
4. The P-256 signature is valid for the owner's key.

The host refuses an authorization used twice.

| Module | Role |
|---|---|
| [`lib.rs`](wallet/src/lib.rs) | Public functions and `__check_auth` |
| [`display.rs`](wallet/src/display.rs) | Decides what the dialog must have shown for a call |
| [`dialog.rs`](wallet/src/dialog.rs) | Compares the signed text with it |
| [`passkey.rs`](wallet/src/passkey.rs) | Challenge, authenticator data, P-256 |
| [`contacts.rs`](wallet/src/contacts.rs) | Contact names and lookalikes |

## Constructor

| Argument | Type | Meaning |
|---|---|---|
| `owner` | `BytesN<65>` | Passkey: uncompressed P-256 point, `0x04` then x and y |
| `site` | `Site { icon, origin, rp_id }`, strings | The only page accepted. Exactly as the browser writes them: no trailing slash on `origin`, normalised URL for `icon`. At most 128 characters each, 256 for `icon` |
| `tokens` | `Vec<AllowedToken { address, currency }>` | The only tokens that can be paid. `currency` is three uppercase letters, used once, not `XXX`: `USD` for USDC, `XLM` for XLM |
| `recovery` | `Address` | May move the funds out after `recovery_delay`. Not the wallet itself |
| `contact_delay` | `u64` | Seconds before a new contact is shown by name, from 60 to 7,776,000 (90 days) |
| `recovery_delay` | `u64` | Seconds during which the owner can cancel a recovery, same range |

None of these can be changed, and the contract cannot be upgraded.

## Functions

| Function | Approved by | Effect |
|---|---|---|
| `add_contact(name: String, address: Address)` | Owner, in the dialog | The name replaces the address in the dialog after `contact_delay` |
| `remove_contact(address: Address)` | Owner, in the dialog | Removes a contact, or cancels one still waiting. Immediate |
| `cancel_recovery()` | Owner, in the dialog | Stops the recovery in progress |
| `start_recovery(to: Address)` | `recovery` | Announces a move of the funds to `to`. Calling it again replaces it and restarts the delay |
| `finish_recovery(token: Address)` | `recovery` | After the delay, moves the whole balance of one token to the announced address |
| `config() -> Config` | Nobody | The settings above. Each token also has its `decimals` |
| `contacts() -> Vec<Contact { active_at, address, name }>` | Nobody | Every contact. One is shown by name once the ledger time reaches `active_at` |
| `recovery() -> Option<Recovery { ready_at, to }>` | Nobody | The recovery in progress |

Events: `contact_added`, `contact_removed`, `recovery_started`, `recovery_cancelled`, `recovery_finished`. A client should warn the owner of a `recovery_started` they did not ask for.

## Signature

The `signature` of the authorization entry is a map with these symbol keys, in this order:

| Key | Type | Value |
|---|---|---|
| `authenticator_data` | `Bytes` | As returned by the browser |
| `client_data_json` | `Bytes` | As returned by the browser, 2,048 bytes at most |
| `signature` | `BytesN<64>` | `r \|\| s` with a low `s`: see `derToRaw` and `toLowS` in [`signature.ts`](../web/src/spc/signature.ts) |

The dialog's `challenge` is the 32-byte hash of the `HashIdPreimage` for the entry (`envelopeTypeSorobanAuthorization`), so the nonce and the expiration ledger must be set before the dialog opens.

## What the dialog must show

The page must request exactly these values, or the contract refuses. `icon`, `origin` and `rpId` come from `site`.

| Call | `payeeName` | `total` | `displayName` | `details` |
|---|---|---|---|---|
| `transfer` to an active contact | Name | Amount, token currency | `Truepane wallet` | `Stellar testnet` |
| `transfer` to any other address | Address, characters 1 to 28 | Amount, token currency | `Payee address, second half` | Address, characters 29 to 56 |
| `add_contact` | `Add contact <name>` | `0.00`, `XXX` | Address, characters 1 to 28 | Address, characters 29 to 56 |
| `remove_contact` | `Remove contact <name>` | `0.00`, `XXX` | Address, characters 1 to 28 | Address, characters 29 to 56 |
| `cancel_recovery` | `Cancel recovery` | `0.00`, `XXX` | `Truepane wallet` | `Stellar testnet` |

**Amounts** have at least two decimals. Zeros after the second decimal are dropped and nothing is rounded: `5.00`, `1.50`, `1.2345`, `0.0000001`.

**Names** have 1 to 16 ASCII letters and single inner spaces, and cannot start with `Add contact`, `Remove contact` or `Cancel recovery`. Two names are lookalikes when they are equal after ignoring case and spaces and treating `i` as `l`, `m` as `rn`, `w` as `vv` and `d` as `cl`.

[`contracts/dialog-examples.json`](../contracts/dialog-examples.json) has a generated example of each row. Both the contract and the web app are tested on it.

## Errors

| Code | Name | Meaning |
|---|---|---|
| 1 | `InvalidKey` | The owner key is not an uncompressed point |
| 2 | `InvalidSite` | Origin, relying party or icon is empty, too long or needs escaping |
| 3 | `InvalidToken` | No token, a repeated token or currency, an unusable currency, or more than ten decimals |
| 4 | `InvalidDelay` | A delay is out of range |
| 5 | `InvalidRecovery` | The recovery address or destination is the wallet |
| 10 | `InvalidName` | The name breaks the rules above |
| 11 | `LookalikeName` | It looks like another contact's name |
| 12 | `KnownAddress` | The address already has a name |
| 13 | `UnknownContact` | The address is not a contact |
| 14 | `TooManyContacts` | There are already 32 contacts |
| 20 | `NoRecovery` | No recovery is in progress |
| 21 | `RecoveryNotReady` | The delay has not passed |
| 30 | `NotOneCall` | No call, or several |
| 31 | `CallNotAllowed` | Neither a transfer nor an owner action |
| 32 | `TokenNotAllowed` | The token is not in the list |
| 33 | `MuxedPayee` | The destination has a multiplexed id, which would not be shown |
| 34 | `InvalidAmount` | Zero or negative |
| 40 | `InvalidAuthenticatorData` | Cut short |
| 41 | `WrongRelyingParty` | The passkey belongs to another site |
| 42 | `UserNotVerified` | No fingerprint, face or password was checked |
| 43 | `TextTooLong` | The signed text is over 2,048 bytes |
| 44 | `WrongType` | Not a payment dialog, for example an ordinary passkey prompt |
| 45 | `WrongChallenge` | Signed for another authorization |
| 46 | `WrongOrigin` | Another site, or a frame |
| 47 | `WrongPayee` | The dialog showed another payee |
| 48 | `WrongAmount` | The dialog showed another amount or currency |
| 49 | `WrongInstrument` | The dialog showed another second half, wallet name or icon |
| 50 | `UnexpectedMember` | The text holds something the contract does not accept |

A signature made with another key has no code: the host stops with a `Crypto` error. When a token asks for the authorization, the caller sees `Error(Auth, InvalidAction)`, and the code above is in the diagnostic events.

## Recovery and its trade-off

The recovery address does not replace the passkey. It announces where the funds will go, waits, then moves them, and the person creates a new wallet.

- **Why:** the owner's key, the site and the text rule are all fixed. A lost passkey, a lost domain or a new Chrome text would each block payments, and this one path covers all three without a way to change the contract.
- **Cost:** the wallet's address changes and contacts must be added again.
- **Risk:** whoever controls the recovery address can take the funds if the owner does not cancel in time. A longer delay is safer but slower. The delay does not help an owner who has lost the passkey or can no longer use the dialog, since cancelling needs both.
- A finished recovery stays in force until it is cancelled, so tokens that arrive later can be moved too.

## Limits

- Not audited, and for testnet only: the text says `Stellar testnet` whatever the network.
- The page that creates a wallet chooses its settings, so it must be trusted at that moment.
- `Remove contact <name>` can take 31 characters, more than the 28 one line is expected to show. The address below it is complete.
- The contract cannot know what the user read. It proves only what the browser was asked to show.
