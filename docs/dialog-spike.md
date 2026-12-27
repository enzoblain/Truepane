# Payment dialog test

What the browser's payment dialog shows and signs, and the format Truepane's contract relies on.

| Part | State |
|---|---|
| Field names, order and escaping | Read in the specification and in Chrome's source, linked below |
| Test page and local verification | Built, tested with **generated** signatures and [samples from Chromium code](#samples-from-chromium-code-t1d) |
| Signed text and signature | Confirmed in Chromium 159 code with automatic approval (T1d), then in [Google Chrome](#result). Not yet in Edge |
| What the real dialog shows, and a real fingerprint | Seen by [a person](#result) in Chrome on one Mac |
| Payee format | Final: [both halves were readable](#result) |

The four samples in [`contracts/dialog-samples.json`](../contracts/dialog-samples.json) come from a dialog that a person confirmed. Those in [`contracts/chromium-samples.json`](../contracts/chromium-samples.json) were signed by real Chromium code with automatic approval; every other test uses throwaway keys and generated text.

## Sources

Checked on 2026-12-25 against Chrome stable for macOS that day, 159.0.8154.113, and Chromium `main` (162). The two build the signed text identically.

- [Secure Payment Confirmation specification](https://w3c.github.io/secure-payment-confirmation/): [signed fields](https://w3c.github.io/secure-payment-confirmation/#sctn-collectedclientadditionalpaymentdata-dictionary), [what must be displayed](https://w3c.github.io/secure-payment-confirmation/#sctn-transaction-confirmation-ux)
- Chrome documentation: [register](https://developer.chrome.com/docs/payments/register-secure-payment-confirmation), [authenticate](https://developer.chrome.com/docs/payments/authenticate-secure-payment-confirmation)
- Chromium source at 159.0.8154.113: [`payment` member](https://github.com/chromium/chromium/blob/159.0.8154.113/content/browser/webauth/client_data_json.cc), [outer object, escaping and extra member](https://github.com/chromium/chromium/blob/159.0.8154.113/components/webauthn/core/browser/client_data_json.cc), [values passed to it](https://github.com/chromium/chromium/blob/159.0.8154.113/components/payments/content/secure_payment_confirmation_app.cc), [dialog layout](https://github.com/chromium/chromium/blob/159.0.8154.113/chrome/browser/ui/views/payments/secure_payment_confirmation_dialog_view.cc), [dialog text](https://github.com/chromium/chromium/blob/159.0.8154.113/components/payments/content/secure_payment_confirmation_controller.cc)

The specification fixes the fields but not their order. The order comes from Chromium's code and could change in a later version. A change up to the end of `payment` is refused, so it blocks honest payments rather than letting false ones through.

## Exact text layout

`clientDataJSON` is UTF-8 with no whitespace between members. Line breaks below are for reading only.

```text
{"type":"payment.get"
,"challenge":"<base64url, no padding>"
,"origin":"<page origin>"
,"crossOrigin":false
,"payment":{
   "rpId":"<relying party id>"
  ,"topOrigin":"<page origin>"
  ,"payeeName":"<payee>"
 [,"paymentEntitiesLogos":[]]
  ,"total":{"value":"<amount>","currency":"<3 letters>"}
  ,"instrument":{"icon":"<icon URL>","displayName":"<name>","details":"<details>"}
  [,"browserBoundPublicKey":"<base64url, no padding>"]
 }
[,"<name>":<value>]...
}
```

Generated example, with no optional part (the same text is asserted in [`client-data.test.ts`](../web/src/spc/client-data.test.ts)):

```json
{"type":"payment.get","challenge":"BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc","origin":"http://localhost:5173","crossOrigin":false,"payment":{"rpId":"localhost","topOrigin":"http://localhost:5173","payeeName":"Karim","paymentEntitiesLogos":[],"total":{"value":"5.00","currency":"USD"},"instrument":{"icon":"http://localhost:5173/instrument.png","displayName":"Truepane wallet","details":"Stellar testnet"}}}
```

Details that matter for a byte comparison:

| Part | Rule |
|---|---|
| Strings | Only `"`, `\` and characters below U+0020 are escaped, as `\"`, `\\` and `\u00xx` in lowercase hex. `/` and non-ASCII characters are written as they are |
| `origin`, `topOrigin` | No trailing slash; the port appears when it is not the default. In a cross-origin frame, `crossOrigin` is `true` and an outer `topOrigin` follows it: Truepane refuses this |
| `payeeName`, `payeeOrigin` | Each appears only if the page passed it, name first. Truepane never passes an origin |
| `paymentEntitiesLogos` | With no logo, Chromium writes `[]`, while the [specification](https://w3c.github.io/secure-payment-confirmation/#sctn-collectedclientadditionalpaymentdata-dictionary) omits an empty list. Accept exactly these two forms, absent or `[]`: neither shows a logo |
| `total.value` | The page's string, unchanged: `5.00` and `5.0` are different texts. The contract must use one canonical form |
| `total.currency` | Exactly three uppercase letters, so USDC is shown and signed as `USD` |
| `instrument.icon` | The normalised URL. **Only the URL is signed, not the image**: whoever controls the hosting can change the picture without changing the signed text. It becomes `""` if the icon fails to load and the page set `iconMustBeShown: false`; by default the dialog does not open |
| `instrument.details` | Absent when not passed |

### What can follow the instrument

Two optional parts come **after** everything the dialog was asked to show:

1. `browserBoundPublicKey`, **inside** `payment`: a key Chrome may bind to this browser and device. Chrome's documentation covers macOS, Windows and Android. Expect it to appear on some devices and not on others.
2. `other_keys_can_be_added_here`, outside `payment`: added at random to 20 % of signatures, to discourage templates. Today it is `"other_keys_can_be_added_here":"do not compare clientDataJSON against a template. See https://goo.gl/yabPex"`; the wording may change and other members may be added.

### Rule for the contract (T2)

1. Rebuild the text from the start to the `}` that closes `instrument`, using the requested transfer and the values stored in the account. Require an exact match, with `paymentEntitiesLogos` either absent or `[]`.
2. Finish `payment`: accept an optional `,"browserBoundPublicKey":"…"` whose value holds only base64url characters, then require `}`. Refuse anything else.
3. After `payment`, accept either the final `}` or added members, then the final `}` as the last byte:
   1. If the byte is `,`, require `"`, then read the name up to the next `"`. Refuse a `\` in the name: `pa\u0079ment` would mean `payment`. Require `:` right after.
   2. Refuse the names `type`, `challenge`, `origin`, `crossOrigin`, `topOrigin` and `payment`.
   3. Skip the value, which cannot be empty. Inside a string, skip the byte after each `\` and stop at `"`. Outside strings, add one to a depth counter on `{` or `[` and subtract one on `}` or `]`. At depth 0, `,` or `}` ends the value and `]` is refused.
   4. Start again at that byte. If it is `}`, it must be the last one.
4. Check that the challenge is the base64url form of the 32-byte authorization hash, that the first 32 bytes of `authenticatorData` are SHA-256 of the relying party id, and that flags `0x01` (present) and `0x04` (verified) are set.
5. Verify P-256 over `SHA-256(authenticatorData || SHA-256(clientDataJSON))`. Authenticators return DER; Soroban takes 64 bytes and [refuses a high `s`](https://github.com/stellar/rs-soroban-env/blob/main/soroban-env-host/src/crypto/mod.rs), so the client converts it ([`signature.ts`](../web/src/spc/signature.ts)).

**Why the two parts differ**

- Inside `payment`, everything is meant to be displayed. A later Chrome could show a new field that the page controls, and skipping it would let a hacked page mislead the user with a valid signature. **Cost:** any field Chrome adds there, even a harmless one, blocks payments until the contract is updated. Recovery must therefore not depend on this dialog.
- After `payment`, nothing comes from what the page asked to show. WebAuthn's [limited verification algorithm](https://www.w3.org/TR/webauthn-3/#clientdatajson-verification) tolerates later members there and Chromium adds one on purpose, so requiring its exact text would block honest payments the day it changes. Names already compared are refused, so that no second value can compete with the first.

The scan needs one pass, a depth counter and no JSON parser. It does not prove that a skipped value is valid JSON, and does not need to: the browser wrote it, the signature covers it, and no decision depends on it.

The rule is implemented twice: [`dialog.rs`](../soroban/wallet/src/dialog.rs) in the contract, which also refuses a text over 2,048 bytes, and JavaScript for the web app and the replay script, where [`shared/dialog.mjs`](../web/src/shared/dialog.mjs) builds the text and [`client-data.ts`](../web/src/spc/client-data.ts) compares it. Both are tested on the same generated examples, [`contracts/dialog-examples.json`](../contracts/dialog-examples.json), and on the samples below.

## Samples from Chromium code (T1d)

On 2026-12-25 the test page ran in Chromium 159.0.8154.112 code (Helium 0.23.4.1 on macOS), headless, with the approval automated (`Page.setSPCTransactionMode`), a virtual authenticator and a throwaway key. Helium turns these payment APIs off, so the run enabled them with `--enable-features=SecurePaymentConfirmationBrowser,WebPayments`. It signed 12 payments, and all passed every check of the page. Five are kept in [`contracts/chromium-samples.json`](../contracts/chromium-samples.json):

| Payee | Without the extra member | With it | Contract |
|---|---|---|---|
| Contact | Yes | Yes | Accepts |
| Address split 28 + 28 | Yes | Yes | Accepts |
| Full address on one line | Yes | Not captured | Refuses: it asks for the split form |

The [contract's tests](../soroban/wallet/src/test/chromium.rs) use the captured key, authenticator data and signature, with the random challenge in place of the authorization hash. They also refuse each accepted sample for another amount or payee. The [web app's tests](../web/src/spc/chromium-samples.test.ts) accept all five and refuse altered copies.

**This proves** that real Chromium code writes the text in the layout above, byte for byte, that the contract accepts the text and signature of the contact and split-address samples, and that the web app accepts all five. The contract refuses the full address on its text, before it checks the signature.

**This does not prove:**

- what the dialog displays, or whether an address is readable: nobody saw it in this run;
- that a real fingerprint reader or passkey provider works: the authenticator was virtual;
- that Google Chrome or Edge behave the same: Helium is another build of Chromium;
- anything about `browserBoundPublicKey`, which was in none of the 12 samples.

The [test by a person](#result) later covered these points for Google Chrome on one Mac.

The extra member was in 3 of the 12. Its URL reads `https://goo.gl.qjz9zk/yabPex` instead of `https://goo.gl/yabPex` because Helium's build rewrites Google domains. The bytes are kept as captured, since the signature covers them. The rule accepts both, as it does not compare this member's text.

## What the dialog shows

Read in the desktop source, then [seen in Chrome](#result). From top to bottom, each row has an icon on the left:

| Row | First line | Second line, smaller |
|---|---|---|
| Payee | `payeeName`, or `payeeOrigin` alone if there is no name | `payeeOrigin` without `https://`, only when both are passed |
| Instrument | `instrument.displayName`, beside `instrument.icon` | `instrument.details` |
| Total | Currency code, then the amount formatted for the browser's language: `USD $5.00` | — |

- **Name or origin.** `payeeName` is free text that the browser does not check. `payeeOrigin` must be an HTTPS address, so it cannot carry a Stellar address as written.
- **The instrument text is free too.** A lying page could write anything there, so the contract compares the name and details as strictly as the payee. For the icon it can only compare the URL, so the picture proves nothing.
- **Long text is likely cut.** The dialog has a fixed width and each line is a single-line label, which by default ends with `…` when it does not fit. The limit is a width, not a number of characters: wide letters take more room, so a line that fits proves nothing for another of the same length. A 56-character address probably does not fit; half of one did, for the [addresses tried](#result).
- **The signed text is never cut.** If the dialog hides characters, the signature still covers them, so the contract cannot detect that the user did not see them. This is why the display matters.
- Windows and macOS share this code. Android has its own dialog and is not covered here.

## Payee format

| Payee | `payeeName` | `instrument.displayName` | `instrument.details` |
|---|---|---|---|
| Known contact | Contact name | `Truepane wallet` | `Stellar testnet` |
| Unknown address | Characters 1 to 28 | `Payee address, second half` | Characters 29 to 56 |

- The contract picks the row from its own contact list, never from the page.
- The amount is written in full: at least two decimals, then only the zeros after the second decimal are dropped (`5.00`, `1.2345`, `0.0000001`). The dialog keeps up to [ten decimals](https://github.com/chromium/chromium/blob/159.0.8154.113/components/payments/core/currency_formatter.cc), so tokens with more are refused.
- The two rows cannot be confused, because the instrument name differs. A contact name must still never look like half an address.
- `payeeOrigin` was rejected for the second half: the browser lowercases it and shows it as a website.

### Messages that pay nothing

Changes to the wallet are approved in the same dialog. Their total is always `0.00` in `XXX`, the ISO 4217 code for "no currency". A payment is never zero and no token may use `XXX`, so neither can pass for the other.

| Action | `payeeName` | `instrument.displayName` | `instrument.details` |
|---|---|---|---|
| Add a contact | `Add contact <name>` | Address, characters 1 to 28 | Address, characters 29 to 56 |
| Remove or cancel a contact | `Remove contact <name>` | Address, characters 1 to 28 | Address, characters 29 to 56 |
| Cancel a recovery | `Cancel recovery <YYYY-MM-DD>`, the UTC day it is ready | Destination, characters 1 to 28 | Destination, characters 29 to 56 |

In Chrome, a person saw the first of these, with [a total of `XXX 0,00`](images/dialog-add-contact.png).

**If half an address is cut**, on another device for example. [`display.rs`](../soroban/wallet/src/display.rs) decides every line, and the contract refuses any other. It writes an address in the same two halves for a payment to an unknown address and for a contact being added.

- **Cut for a payment only:** the app can offer payments to contacts only, without a contract change. The contract would still accept a payment to an unknown address, so a hacked page could ask for one.
- **Cut when a contact is added:** paying contacts only does not solve it, because the address of a new contact cannot be read in full either. That takes a contract change: another layout, new code on testnet and new evidence.
- **Full address readable on one line:** the two halves stay. One line would take a contract change too.

[device-test.md](device-test.md#what-to-do-with-what-you-saw) says what to do in each case.

## Test with a person (T1b)

[device-test.md](device-test.md) gives the steps: the browser to use, what to look at in each dialog, and where the results go. The same guide covers the first real payment (T3b), which also opens a dialog with a zero total.

## Result

Seen by the author on 2026-12-27 on the [public site](testnet.md#by-a-person). The four samples of the test page are in [`contracts/dialog-samples.json`](../contracts/dialog-samples.json), as exported, and the web app's tests check them. Four more signatures are in the transactions.

| Question | Answer |
|---|---|
| Browser and system version | Google Chrome 159.0.8154.113, in French, on macOS 27.2.1 |
| Two halves of an address readable, for a payment, and room left | **Yes, both complete**, for [Karim](images/dialog-payment.png) and for [the stranger](images/dialog-honest.png). The longer line takes about 70 % of the width |
| Two halves readable, when a contact is added, and room left | **Yes, both complete**, for [the test address](images/dialog-add-contact.png). The longer line takes about 70 % of the width |
| `Add contact Maximilian Weber` readable, and room left. Says nothing about other names | Yes, in about 53 % of the width |
| `Remove contact Maximilian Weber` readable | Not opened |
| Contact name, and 56-character address on one line, readable | Signed, but what was seen was not recorded |
| Rows, from top to bottom | Payee, instrument with its icon, total, as read in the source |
| Total | `USD 5,00 $` and `USD 500,00 $`: the browser's language decides the format |
| Zero total in `XXX` | `XXX 0,00` |
| Signed text matches the layout above | Yes, in the four samples, byte for byte. The contract accepted three others and refused the lie |
| `browserBoundPublicKey` present | Yes, in all eight signatures |
| Extra member seen, out of how many signatures | In 2 of 8 |
| Final payee format | The two halves, unchanged |

**What this does not prove.** Letters have different widths, so another address, a larger text size or another system could still be cut. Anyone who sees a cut address must cancel.
