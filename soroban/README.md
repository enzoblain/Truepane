# Truepane contracts

`wallet/` is a smart account that pays only what the browser's payment dialog was asked to show. It proves what the browser was asked, not what a person read. This page is its interface, for the web app and the scripts. `plain/` is an [ordinary passkey account](#ordinary-account), made only to compare them.

```bash
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
stellar contract build --locked   # target/wasm32v1-none/release/truepane_{wallet,plain}.wasm
```

A plain `cargo build` for `wasm32v1-none` stops on purpose: soroban-sdk 28 requires the Stellar CLI, which finishes the contract's interface.

## What it checks

`__check_auth` accepts a signature only if all of this holds:

1. It authorizes **exactly one** call: `transfer` of an allowed token from the wallet, with a positive amount and no multiplexed id, or one of the wallet's three owner actions below.
2. The signed text is the payment dialog text that this call must have produced, for this authorization, on this site. [docs/dialog-spike.md](../docs/dialog-spike.md) gives the text and the few differences accepted.
3. The authenticator belongs to the site and verified the user.
4. The P-256 signature is valid for the owner's key.

The host refuses an authorization used twice. Two authorizations with the same text are still two: see [Limits](#limits).

| Module | Role |
|---|---|
| [`lib.rs`](wallet/src/lib.rs) | Public functions and `__check_auth` |
| [`display.rs`](wallet/src/display.rs) | Decides what the dialog must have been asked to show for a call |
| [`dialog.rs`](wallet/src/dialog.rs) | Compares the signed text with it |
| [`passkey.rs`](wallet/src/passkey.rs) | Challenge, authenticator data, P-256 |
| [`contacts.rs`](wallet/src/contacts.rs) | Contact names and lookalikes |
| [`recovery.rs`](wallet/src/recovery.rs) | Starts, cancels and finishes a recovery |

## Constructor

| Argument | Type | Meaning |
|---|---|---|
| `owner` | `BytesN<65>` | Passkey: uncompressed P-256 point, `0x04` then x and y. A point outside the curve is refused |
| `site` | `Site { icon, origin, rp_id }`, strings | The only page accepted. Exactly as the browser writes them: no trailing slash on `origin`, normalised URL for `icon`. At most 128 characters each, 256 for `icon` |
| `tokens` | `Vec<AllowedToken { address, currency }>` | The only tokens that can be paid. `currency` is three uppercase letters, used once, not `XXX`: `USD` for USDC, `XLM` for XLM |
| `recovery` | `Address` | May move the funds out after `recovery_delay`. Not the wallet itself. It must be able to sign, but it receives nothing |
| `contact_delay` | `u64` | Seconds before the dialog is asked to show a new contact by name, from 60 to 7,776,000 (90 days) |
| `recovery_delay` | `u64` | Seconds during which the owner can cancel a recovery, same range |

None of these can be changed, and the contract cannot be upgraded.

## Functions

| Function | Approved by | Effect |
|---|---|---|
| `add_contact(name: String, address: Address, revision: u64)` | Owner, in the dialog | The dialog is asked to show the name instead of the address after `contact_delay` |
| `remove_contact(address: Address, revision: u64)` | Owner, in the dialog | Removes a contact, or cancels one still waiting. Immediate |
| `cancel_recovery(to: Address, ready_at: u64)` | Owner, in the dialog | Stops the recovery in progress, which must be exactly this one |
| `start_recovery(to: Address)` | `recovery` | Announces a move of the funds to `to`. Calling it again replaces it and restarts the delay |
| `finish_recovery(token: Address)` | `recovery` | After the delay, moves the whole balance of one token to the announced address |
| `config() -> Config` | Nobody | The settings above. Each token also has its `decimals` |
| `contacts() -> Vec<Contact { active_at, address, name }>` | Nobody | Every contact. The dialog is asked to show its name once the ledger time reaches `active_at` |
| `contacts_revision() -> u64` | Nobody | Random number drawn again at each contact change |
| `recovery() -> Option<Recovery { ready_at, to }>` | Nobody | The recovery in progress |

`revision` must be the current `contacts_revision()`, and `to` and `ready_at` the values returned by `recovery()`. Read them just before opening the dialog; with any other value the call is refused.

**Reading `revision` in JavaScript.** It uses all 64 bits, so a `number` would round it and the call would be refused. Keep it as a `BigInt`: `scValToNative` of `@stellar/stellar-sdk` returns one, and `nativeToScVal(revision, { type: "u64" })` writes it back. In JSON, store it as a string. After a contact change is confirmed, read it again from the ledger: a simulation draws another value than the real transaction.

Events: `contact_added`, `contact_removed`, `recovery_started`, `recovery_cancelled`, `recovery_finished`. A client should warn the owner of a `recovery_started` they did not ask for.

## Signature

The `signature` of the authorization entry is a map with these symbol keys, in this order:

| Key | Type | Value |
|---|---|---|
| `authenticator_data` | `Bytes` | As returned by the browser |
| `client_data_json` | `Bytes` | As returned by the browser, 2,048 bytes at most |
| `signature` | `BytesN<64>` | `r \|\| s` with a low `s`: see `derToRaw` in [`spc/signature.ts`](../web/src/spc/signature.ts) and `toLowS` in [`shared/signature.mjs`](../web/src/shared/signature.mjs) |

The dialog's `challenge` is the 32-byte hash of the `HashIdPreimage` for the entry (`envelopeTypeSorobanAuthorization`, or `envelopeTypeSorobanAuthorizationWithAddress` for version 2 credentials, which testnet returns by default), so the nonce and the expiration ledger must be set before the dialog opens. **Expiration:** the page should use the latest ledger plus 60, about five minutes.

## What the dialog must be asked to show

The page must request exactly these values, or the contract refuses. `icon`, `origin` and `rpId` come from `site`.

| Call | `payeeName` | `total` | `displayName` | `details` |
|---|---|---|---|---|
| `transfer` to an active contact | Name | Amount, token currency | `Truepane wallet` | `Stellar testnet` |
| `transfer` to any other address | Address, characters 1 to 28 | Amount, token currency | `Payee address, second half` | Address, characters 29 to 56 |
| `add_contact` | `Add contact <name>` | `0.00`, `XXX` | Address, characters 1 to 28 | Address, characters 29 to 56 |
| `remove_contact` | `Remove contact <name>` | `0.00`, `XXX` | Address, characters 1 to 28 | Address, characters 29 to 56 |
| `cancel_recovery` | `Cancel recovery <YYYY-MM-DD>`, the UTC day of `ready_at` | `0.00`, `XXX` | `to`, characters 1 to 28 | `to`, characters 29 to 56 |

**Amounts** have at least two decimals. Zeros after the second decimal are dropped and nothing is rounded: `5.00`, `1.50`, `1.2345`, `0.0000001`.

**Names** have 1 to 16 ASCII letters and single inner spaces, and cannot start with `Add contact`, `Remove contact` or `Cancel recovery`. Two names are lookalikes when they are equal after ignoring case and spaces and treating `i` as `l`, `m` as `rn`, `w` as `vv` and `d` as `cl`. The web app gives the same verdicts on [`contracts/name-examples.json`](../contracts/name-examples.json).

[`contracts/dialog-examples.json`](../contracts/dialog-examples.json) has a generated example of each row, and [`contracts/chromium-samples.json`](../contracts/chromium-samples.json) has payments [signed by real Chromium code](../docs/dialog-spike.md#samples-from-chromium-code-t1d). Both the contract and the web app are tested on them.

## Errors

| Code | Name | Meaning |
|---|---|---|
| 101 | `InvalidKey` | The owner key does not start with `0x04` |
| 102 | `InvalidSite` | Origin, relying party or icon is empty, too long or needs escaping |
| 103 | `InvalidToken` | No token, a repeated token or currency, an unusable currency, or more than ten decimals |
| 104 | `InvalidDelay` | A delay is out of range |
| 105 | `InvalidRecovery` | The recovery address or destination is the wallet |
| 110 | `InvalidName` | The name breaks the rules above |
| 111 | `LookalikeName` | It looks like another contact's name |
| 112 | `KnownAddress` | The address already has a name |
| 113 | `UnknownContact` | The address is not a contact |
| 114 | `TooManyContacts` | There are already 32 contacts |
| 115 | `StaleRevision` | The contacts changed since the call was prepared |
| 120 | `NoRecovery` | No recovery is in progress |
| 121 | `RecoveryNotReady` | The delay has not passed |
| 122 | `WrongRecovery` | The recovery in progress has another destination or time |
| 130 | `NotOneCall` | No call, or several |
| 131 | `CallNotAllowed` | Neither a transfer nor an owner action |
| 132 | `TokenNotAllowed` | The token is not in the list |
| 133 | `MuxedPayee` | The destination has a multiplexed id, which is not in the lines to show |
| 134 | `InvalidAmount` | Zero or negative |
| 140 | `InvalidAuthenticatorData` | Cut short |
| 141 | `WrongRelyingParty` | The passkey belongs to another site |
| 142 | `UserNotVerified` | No fingerprint, face or password was checked |
| 143 | `TextTooLong` | The signed text is over 2,048 bytes |
| 144 | `WrongType` | Not a payment dialog, for example an ordinary passkey prompt |
| 145 | `WrongChallenge` | Signed for another authorization |
| 146 | `WrongOrigin` | Another site, or a frame |
| 147 | `WrongPayee` | The dialog was asked to show another payee |
| 148 | `WrongAmount` | The dialog was asked to show another amount or currency |
| 149 | `WrongInstrument` | The dialog was asked to show another second half, wallet name or icon |
| 150 | `UnexpectedMember` | The text holds something the contract does not accept |

**147 to 149 mean a difference, not always a lie.** An honest payment can get them too: a contact that becomes active or is removed after the page prepared the payment changes the lines that the contract expects.

Codes start above 100 because a token's own error comes through unchanged: Stellar's token uses the numbers up to 15, for example 13 for a missing trustline.

A signature made with another key, or an `owner` outside the curve, has no code: the host stops with a `Crypto` error. When a token asks for the authorization, the caller sees `Error(Auth, InvalidAction)`, and the code above is in the diagnostic events.

## Recovery and its trade-off

The recovery address does not replace the passkey. It announces where the funds will go, waits, then moves them, and the person creates a new wallet.

- **Why:** the owner's key, the site and the text rule are all fixed. A lost passkey, a lost domain or a new Chrome text would each block payments, and this one path covers all three without a way to change the contract.
- **Cost:** the wallet's address changes and contacts must be added again.
- **Risk:** whoever controls the recovery address can take the funds if the owner does not cancel in time. A longer delay is safer but slower. The delay does not help an owner who has lost the passkey or can no longer use the dialog, since cancelling needs both.
- **Destination:** a `G…` address needs an account, and a trustline for every token except XLM, before `finish_recovery`. Otherwise the call fails with the token's error. The recovery stays in place, so adding the trustline is enough; changing the destination restarts the delay. The web app has no page for this: [web/README.md](../web/README.md#recovering-a-wallet) gives the commands.
- A finished recovery stays in force until it is cancelled, so tokens that arrive later can be moved too.

## Ordinary account

[`plain/`](plain/src/lib.rs) stands for today's passkey wallets in the [hacked-page demo](../web/README.md#hacked-page-demo). It is our own minimal contract, not a copy of any product, and it is not a weakened one: it checks everything an ordinary passkey prompt signs.

| Check | How | Same as the wallet |
|---|---|---|
| P-256 signature by the owner's key | The network's `secp256r1_verify` | Yes, [same file](wallet/src/passkey.rs) |
| Relying party, user present and verified | Authenticator data | Yes, same file |
| This authorization only: call, nonce, expiration | `challenge` is the hash of the authorization entry | Yes, same file |
| Type and site | `type` is `webauthn.get`, `origin` is the one given at creation, `crossOrigin` is `false`, read as in WebAuthn's [limited verification algorithm](https://www.w3.org/TR/webauthn-3/#clientdatajson-verification) | Same rule, other text |
| What the browser was asked to show | Impossible: the prompt has no place for an amount or a payee, so the signed text holds neither | **No** |

It accepts any call the passkey signed, as an account without spending rules does. A wallet could add limits or allowed payees on top. They would reduce what a hacked page can take, but still not tell the user what is being paid.

Constructor: `owner: BytesN<65>`, `origin: String`, `rp_id: String`. The only other function is `config()`. The signature has the same form as the wallet's, and its errors have the same codes: 101, 140 to 142 and 144 to 146.

## Limits

- Not audited, and for testnet only: the text says `Stellar testnet` whatever the network.
- The page that creates a wallet chooses its settings, so it must be trusted at that moment.
- **Unused approvals.** The contract sees neither the nonce nor the expiration of an authorization. An honest page sets a short expiration, but a hacked one can choose up to the network's maximum, about 180 days on testnet, and keep what the user approved until then. The dialog does not show it.
- **Two identical approvals are two payments.** If a page says "failed, try again" after a payment and the user confirms again, it can send both. The user should check the balance or the history somewhere else before confirming a second time.
- **Kept contact approvals.** An approval works only while the contact list has the revision it names. The page chooses that number and the dialog does not show it, so each change draws a new one with Soroban's [generator](https://docs.rs/soroban-sdk/28.0.0/soroban_sdk/prng/index.html).
  - Not feasible for a hacked page or another user: guessing the next revision. An `add_contact` approved before a removal is refused after it, except with a chance of one in 2^64 per try. One try is one draw of the generator, not one transaction: a contract can roll back a draw it does not like and draw again.
  - Not ruled out for validators: the generator's seed comes from the ledger's transactions, which they can predict or influence. One of them would have to work with the hacked page.
  - Until the contacts change, a kept approval still works, and once the new revision is public a page can ask for a new approval, which the user sees.
- **Kept cancellations.** An approval stops only a recovery with the same destination and the same `ready_at`, to the second. The dialog is asked to show the destination and the day.
- **Contact added with a false address.** A hacked page can give the thief's address for a contact. The dialog is asked to show that address, then only the name for later payments. The contract cannot know whose address it is: the person must compare it with one obtained outside the page.
- `Remove contact <name>` can take 31 characters and may be cut. The limit is a width, not a number of characters, so a shorter line in wide letters may be cut too, and so may half an address. The signed text is always complete.
- The contract cannot know what the user read. It proves only what the browser was asked to show.

## Dependency advisories

Checked on 2026-12-26 with `cargo audit`, `cargo tree -e normal --target wasm32v1-none` and the function names of an unstripped build. None of these crates has code in the deployed contracts, and soroban-sdk 28 accepts no patched version. CI runs `cargo audit` for every pull request: [`audit.toml`](.cargo/audit.toml) accepts the first two advisories below, and the others are warnings, which do not fail it.

- `crypto-bigint` 0.5.5 ([RUSTSEC-2026-0387](https://rustsec.org/advisories/RUSTSEC-2026-0387), timing leaks) and `curve25519-dalek` 4.1.3 ([RUSTSEC-2026-0620](https://rustsec.org/advisories/RUSTSEC-2026-0620), wrong results with AVX-512) come only with the tests: both through the SDK's test tools (`soroban-env-host`, `ed25519-dalek`), and `crypto-bigint` also through our dev-dependency `p256`, which signs the test payloads. The WebAssembly build does not compile them, and the command above does not list them. The tests hold no real key, and the second fault needs a nightly compiler.
- `heapless` 0.8.0 (nine soundness warnings, such as [RUSTSEC-2026-0577](https://rustsec.org/advisories/RUSTSEC-2026-0577)) comes with `stellar-strkey`. The command lists it and the build compiles it, but the SDK uses it only outside WebAssembly, to print addresses, so none of it is linked.
- `chrono` and `paste` are reported as unmaintained, with no known fault.
