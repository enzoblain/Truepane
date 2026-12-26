# Truepane

> A web page can lie about what you pay. Truepane is a Stellar smart wallet that pays only what the browser's payment dialog was asked to show.

- **The dialog.** Chrome and Edge can open a [payment dialog](https://developer.chrome.com/docs/payments/secure-payment-confirmation) that shows a payee and an amount before you use your fingerprint. The browser draws it, not the page. A hacked page can still ask it to show a lie, but your passkey signs that text, and the wallet's contract refuses a transfer that differs from it.
- **For whom.** Teams that ship a passkey wallet on Stellar. An ordinary passkey prompt shows no amount and no payee, so their users can only trust the page.
- **Why it is new on Stellar.** We found no other project there that makes this check. [OpenZeppelin's passkey verifier for Stellar](https://github.com/OpenZeppelin/stellar-contracts/blob/bb10b0a51dd331e6cacb6adf7bf87b706e413a12/packages/accounts/src/verifiers/webauthn.rs#L121), as read on 2026-12-26, refuses this dialog's signatures: it accepts only the type `webauthn.get`, and the dialog signs `payment.get`.

**One attack, two accounts.** The page says "5 USD to Karim" but asks for 500 USD to a stranger:

| Account | Result on testnet |
|---|---|
| Truepane, with a dialog asked to show 5 USD to Karim | [Refused, nothing moved](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a) |
| [Ordinary passkey account](soroban/plain/src/lib.rs) | [500 USD lost](https://stellar.expert/explorer/testnet/tx/b69ee7183311ae99a350085a52f16d6d9c45b114eede15b9236651c439b040cc) |

**Replay it yourself**, in about a minute and a half, with [Node.js](https://nodejs.org) 22.12 or later:

```bash
git clone https://github.com/enzoblain/Truepane && cd Truepane
npm --prefix scripts ci && npm --prefix scripts run replay
```

**What this does not prove.** Nobody has used the real dialog with a fingerprint yet: a browser's test mode approved both attempts above. The contract checks what the browser was asked to show, not what a person read. The tokens have no value.

Built for **Stellar Hacks: Full Orbit**.

## Try it

- **The refused transaction.** [Open it](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a): the arrows beside the call show error 147, `WrongPayee`. The amount reads `5000000000`, with 7 decimals. The signed text is in base64: [one command](docs/testnet.md#read-a-signed-text) prints it.
- **The replay.** The command above creates a wallet on testnet, then tries two honest payments and nine lies. It signs the texts itself, without a browser. Two of the lies are refused in simulation and never sent; the other nine cases have a transaction.
- **The live site.** [Open the wallet](https://enzoblain.github.io/Truepane/), then [the hacked-page demo](https://enzoblain.github.io/Truepane/demo/). Creating and paying need Chrome or Edge ([details](#browser-support)), and have not been tried on the public site yet. In other browsers, the demo shows a recorded run. Any browser can [look at an example wallet](https://enzoblain.github.io/Truepane/?wallet=CCH7SCD5IJGQQH5LLYCTV4Z5HVYEWWMPE4N72UO6ZYMNY3YRSN6W277X).

## Evidence

No person has approved any of these yet; tests did, automatically. [Not done or simulated](#not-done-or-simulated) says how.

| Claim | Proof |
|---|---|
| The contract rebuilds the text the dialog was asked to show, and refuses any difference | [`display.rs`](soroban/wallet/src/display.rs) decides the text, [`dialog.rs`](soroban/wallet/src/dialog.rs) compares it |
| An honest payment made in the web app passes | [5 USD to Karim](https://stellar.expert/explorer/testnet/tx/4cbe3d4d16c521c58aa14e3560caaca9b281da5f72b7e333f8be74a1653d7b05) |
| Another payee or amount than the one signed is refused | [Failed](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a), `WrongPayee`; [failed](https://stellar.expert/explorer/testnet/tx/a8bc49d9563a44afa3034adf57a158cf864c098c68f8330ffd5522fb9ca5de94), `WrongAmount` |
| One approval cannot cover two transfers, or an allowance | [Failed](https://stellar.expert/explorer/testnet/tx/347c8b2b7e6e683214fc42226ab9e3a6116af53a1fa83c39b7db87988d3c5da4), `NotOneCall`; [failed](https://stellar.expert/explorer/testnet/tx/b5049225b7f9c7502e869823b38c51d20ae95eea98438739056aae85a74a4253), `CallNotAllowed` |
| An ordinary passkey signature is refused | [Failed](https://stellar.expert/explorer/testnet/tx/2e7fc9b011e2f3f2a1425d0bf749d655bc6443584525c136947150b895547633), `WrongType` |
| The signed text has the layout that Chromium writes | [Samples from Chromium code](contracts/chromium-samples.json), [tested in the contract](soroban/wallet/src/test/chromium.rs) and [in the web app](web/src/spc/chromium-samples.test.ts) |
| The wallet's own pages never load the attack | [`isolation.test.ts`](web/demo/isolation.test.ts) |

[docs/testnet.md](docs/testnet.md) lists every contract and transaction, with times, error codes and how each was signed.

| On testnet | Address |
|---|---|
| Wallet attacked in the demo | [`CBGT6SXM4YBSXJBTK24W5OKZZZ4SOKZMTRNIFHBHCSLT2GOZLBTJ4B4I`](https://stellar.expert/explorer/testnet/contract/CBGT6SXM4YBSXJBTK24W5OKZZZ4SOKZMTRNIFHBHCSLT2GOZLBTJ4B4I) |
| Ordinary account, same attack | [`CAPKMV6LCZBVE3JSSSIB546CNEIY2SC5LGDODBUJMZUX7X2U3MZPXZGE`](https://stellar.expert/explorer/testnet/contract/CAPKMV6LCZBVE3JSSSIB546CNEIY2SC5LGDODBUJMZUX7X2U3MZPXZGE) |
| Code of both contracts | [Its published hashes](docs/testnet.md#published-code), which CI compares with a build of this source |

## The problem

Stellar [smart wallets](https://developers.stellar.org/docs/build/guides/contract-accounts/smart-wallets) can be opened with a passkey, but its prompt only says which site you are on. The page draws the amount and the payee, and one altered script there reaches every user. It has happened on other chains:

- **BadgerDAO, 2021.** A script injected in the site [added unlimited spending approvals](https://halborn.com/explained-the-badgerdao-hack-december-2021/) for the attacker. About 120 million dollars were stolen. Truepane's contract refuses every spending approval.
- **Ledger Connect Kit, 2023.** A poisoned library made sites [ask for approvals, permits, fake claims or plain transfers](https://www.ledger.com/blog/security-incident-report). Truepane's contract accepts only the last kind, and only if the dialog was asked to show that transfer. A user who confirms it still pays.

This is a comparison, not proof that Truepane would have prevented them. Both happened on EVM chains, and a wallet limited to transfers could not have used Badger at all.

On Stellar, two kits for passkey wallets, [smart-account-kit](https://github.com/stellar/smart-account-kit) and [passkey-kit](https://github.com/stellar/passkey-kit), were downloaded [21,297](https://api.npmjs.org/downloads/point/2026-11-26:2026-12-25/smart-account-kit) and [7,224](https://api.npmjs.org/downloads/point/2026-11-26:2026-12-25/passkey-kit) times from npm between 2026-11-26 and 2026-12-25. Downloads are not users, and we have no evidence yet that a team wants this check.

## How it works

The dialog comes from a web standard, [Secure Payment Confirmation](https://www.w3.org/TR/secure-payment-confirmation/).

```mermaid
sequenceDiagram
    participant Page as Web page
    participant Browser as Browser dialog
    participant Wallet as Wallet contract
    participant Token as Token contract
    Page->>Browser: Show this payee and amount
    Browser->>Browser: The user reads and confirms
    Browser-->>Page: Signed text of the payment
    Page->>Token: transfer, with that signature
    Token->>Wallet: Is this transfer authorized?
    Wallet->>Wallet: Rebuild the text from the transfer, compare, verify the signature
    Wallet-->>Token: Yes, or refused
```

- **The contract does not trust the page.** Stellar calls the wallet's `__check_auth` for each transfer. It rebuilds the text from the transfer and its own contact list, compares it, then verifies the signature with the network's `secp256r1_verify`.
- **One approval, one call.** The wallet accepts a transfer of a token chosen at its creation, a contact added or removed, or a recovery cancelled. The dialog is asked to show each of these too. Any other call signed with the passkey is refused.
- **Contacts and unknown addresses.** The dialog is asked to show a contact by name, once a delay has passed during which it can be removed. It is asked to show any other address in full, in two halves.
- **Recovery.** A second address, chosen at creation, can move the funds after a delay, during which the owner can cancel.

The [contract](soroban/README.md), the [signed text](docs/dialog-spike.md) and the [web app](web/README.md) each have their own page.

## Not done or simulated

- **Nobody has used the real dialog with a fingerprint yet.** What it displays, and whether an address is readable in it, is not confirmed. The [test guide](docs/device-test.md) says how to check.
- **The public site is not proven for creating and paying.** The runs of the web app, the demo included, used a local copy at `http://localhost:5174`, which the signed texts name.
- **Those runs had no person:** real Chromium code wrote and signed the text, but its test mode approved each dialog automatically, with a virtual authenticator.
- **Replay script, and the first series in [docs/testnet.md](docs/testnet.md#contract-alone):** a script writes the text and signs it with a throwaway key. No browser is involved.
- **The transactions are real** in all these cases, on testnet.
- **Recovery** can be cancelled in the app, but starting and finishing one takes the [Stellar CLI](web/README.md#recovering-a-wallet).
- No audit, and no mainnet version.

## Browser support

| Browser | Create a wallet and pay | Tested here |
|---|---|---|
| Chrome or Edge 139 or later, with a fingerprint, face or device PIN: a Mac with a Secure Enclave (Apple silicon or T2 chip), Windows with Windows Hello, or Android with a screen lock | Expected to work, from [Chrome's documentation](https://developer.chrome.com/docs/payments/secure-payment-confirmation#supported_platforms) and [MDN](https://developer.mozilla.org/en-US/docs/Web/API/PaymentRequest/securePaymentConfirmationAvailability_static) | Not yet |
| Helium 0.23.4.1 on macOS (Chromium 159), with [payments turned on](docs/device-test.md#browser) | Yes | Automatic approval only |
| Safari, Firefox, any browser on iOS, Linux or ChromeOS | No: the dialog does not exist there. No fallback, since an ordinary passkey signature names no payment | — |

Every browser can open the transactions, look at a wallet and read the pages. The replay script needs no browser.

## Limits

- **The user must read the dialog.** Someone who confirms 500 USD to a stranger pays it. The contract cannot tell whether it was read.
- **New addresses.** A hacked page can give the thief's address when a contact is added. The dialog is asked to show that address, and only the name afterwards. Compare the address with one you got from the payee outside this page.
- **Kept approvals.** A hacked page can keep an approval and send it later, up to the network's maximum of about 180 days. The dialog does not show an expiration.
- **Repeated approvals.** Two identical approvals are two payments. If a page says "failed, try again", check the balance elsewhere before confirming again.
- **Creation.** The page that creates a wallet chooses its settings, so it must be trusted at that moment.
- **Transfers only.** No swap, deposit or other contract call.
- **Three-letter currencies.** The dialog takes no longer code, so USDC would show as `USD`.
- **Browser changes.** The contract cannot be upgraded. It ignores what a browser adds after the payment part of the text. If that part itself changes, payments stop, and the recovery address is the way out. Two open proposals would add to it: [a payment identifier](https://github.com/w3c/secure-payment-confirmation/issues/344) and [order lines](https://github.com/w3c/secure-payment-confirmation/issues/313).
- **Shared domain.** The live site shares its domain, so its passkeys and storage, with other sites of the same GitHub account. A real wallet would need its own.

[soroban/README.md](soroban/README.md#limits) gives the details.

## Questions

**Why trust the browser?** Something outside the page has to show the payment. Truepane does not protect against a compromised browser or computer.

**Why not a policy signer?** A daily limit or a list of payees reduces what a hacked page can take, but does not say what is being paid, and a theft within the rules passes. Combining the two is not built.

**Why not a hardware wallet?** Its own screen also protects against a compromised computer. It is one more device to buy and carry; Truepane is for people who pay with a passkey.

**What does it cost?** The payment to Karim above cost [0.0012 XLM](https://stellar.expert/explorer/testnet/tx/4cbe3d4d16c521c58aa14e3560caaca9b281da5f72b7e333f8be74a1653d7b05) on testnet and declared 4.8 million instructions, of the 400 million a transaction may use. The contract is 31,865 bytes, of 131,072 allowed. Now and then, one call also pays to keep the code stored: [23.28 XLM](docs/testnet.md#transactions) in the one case we saw on testnet.

**What does mainnet need?** An audit, its own domain, longer delays than the demo's 60 seconds, tests in more browsers, and a change in the contract, where the label `Stellar testnet` is hard-coded. The storage cost above needs a payer too.

## For wallet teams

Truepane is not a module to plug in. It is a working example, under Apache 2.0.

| Reuse | It holds |
|---|---|
| [`display.rs`](soroban/wallet/src/display.rs) | The lines to show for each call. Put your wallet's name, network and calls there |
| [`dialog.rs`](soroban/wallet/src/dialog.rs), [`passkey.rs`](soroban/wallet/src/passkey.rs) | The comparison with the signed text, then the checks of the passkey and its signature |
| [`shared/dialog.mjs`](web/src/shared/dialog.mjs), [`browser.ts`](web/src/spc/browser.ts) | The same lines in JavaScript, and the calls that create the passkey and open the dialog |
| [`dialog-examples.json`](contracts/dialog-examples.json) | Examples to test both sides with |

- **What changes in your account.** The check needs both the call and the signed text, so it belongs in `__check_auth`. OpenZeppelin's [verifiers](https://github.com/OpenZeppelin/stellar-contracts/blob/bb10b0a51dd331e6cacb6adf7bf87b706e413a12/packages/accounts/src/verifiers/mod.rs) receive a hash, not the call. The account also stores your site, a currency code for each token, and the contacts. New passkeys are created with the browser's `payment` extension. A call without lines to show must be refused, or signed another way.
- **What is missing.** A package, an audit, a mainnet version, calls other than transfers, a link with OpenZeppelin's accounts or the kits above, and a test of the dialog by a person.

## Related projects

Others already check what this dialog signed. We read their public code on 2026-12-25 and 26:

| Project | What it does | What differs here |
|---|---|---|
| [Purser](https://github.com/agamemnon-coder/x402-business-agents/blob/HEAD/src/passkey/spc.ts) | Company payments by AI agents. Its code compares the signed payee and amount with the payment before running it | The check is in the account's contract, so no service has to be trusted with it |
| [signed-approval](https://github.com/dmarushkin/signed-approval) | Approves one operation of an AI agent. The service that runs it rebuilds the text and compares | Same idea, checked by the account that holds the funds |
| [spc-hack](https://github.com/peterferguson/spc-hack) | An experiment with this dialog for smart wallets, on Ethereum-compatible networks. Its [contract](https://github.com/peterferguson/spc-hack/blob/main/packages/contracts/src/safe-4337-module/Safe4337Module.sol) checks the operation's hash and the signature through [a library](https://github.com/base-org/webauthn-sol/blob/d247aa11831b5e398ca1eb8b5dbeea9b5ea0625c/src/WebAuthn.sol#L115) that accepts only `webauthn.get`. From the code, it should refuse what this dialog signs; we did not run it | The contract accepts the dialog's signature and compares its text with the transfer |
| [Aptos](https://github.com/aptos-labs/aptos-core/blob/main/types/src/transaction/webauthn.rs) | Its passkey transactions are tested with a signature from this dialog. The code checks the transaction's hash and the signature, not the displayed payment | The displayed text is compared with the transfer |

We found no other project doing this on Stellar, which does not mean there is none.

## Run each part

The replay command is at the top. Everything uses testnet: there is nothing to fund or configure.

| Part | Needs | Commands, from the root |
|---|---|---|
| Web app and demo | Node.js 22.12 or later, and a [supported browser](#browser-support) to pay | `npm --prefix web ci && npm --prefix web run dev`, then open <http://localhost:5173/> |
| Contracts | Rust 1.91 or later with the `wasm32v1-none` target, and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1 | `cd soroban && cargo test --locked && stellar contract build --locked` |

In the web app, select **Create test wallet**, save the recovery key, then **Fill in 5 USD to Karim**. In the demo, try the lying dialog first. [AGENTS.md](AGENTS.md) lists every check that CI runs.

## Repository map

```text
soroban/    Smart contracts (Rust, soroban-sdk 28)
  wallet/   The smart account
  plain/    An ordinary passkey account, for the comparison
web/        Web app (TypeScript, Vite)
  src/      Wallet pages, dialog, testnet access; src/shared/ also serves the replay script
  demo/     Hacked-page demo
  spike/    Payment dialog test page
  e2e/      Scripted run on testnet, outside CI
scripts/    Replays honest payments and lies on testnet, extends lifetimes
contracts/  Examples of signed texts, calls and contact names, tested by the parts that share them
docs/       Testnet evidence, signed text, test guide, roadmap, working rules
```

Built by [enzoblain](https://github.com/enzoblain). The [roadmap](docs/roadmap.md) shows what is done and what is left.

## License

[Apache License 2.0](LICENSE)
