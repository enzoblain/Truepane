# Truepane

> A web page can lie about what you pay. Truepane is a Stellar smart wallet that pays only what the browser's payment dialog was asked to show.

**A hacked page has two choices: ask the dialog to show the real payment, and you can see it there; or ask it to show a lie, and the contract refuses.**

- **The dialog.** Chrome and Edge can open a [payment dialog](https://developer.chrome.com/docs/payments/secure-payment-confirmation) that shows a payee and an amount before you use your fingerprint. The page chooses its text, but the browser draws it and your passkey signs it.
- **For whom.** Teams that ship a passkey wallet on Stellar. An ordinary passkey prompt shows no amount and no payee, so users can only trust the page.
- **Why it is new on Stellar.** We found no other project there that makes this check. [OpenZeppelin's passkey verifier for Stellar](https://github.com/OpenZeppelin/stellar-contracts/blob/bb10b0a51dd331e6cacb6adf7bf87b706e413a12/packages/accounts/src/verifiers/webauthn.rs#L121), as read on 2026-12-26, refuses this dialog's signatures: it accepts only `webauthn.get`, the type of an ordinary passkey signature, and the dialog signs `payment.get`.

**One attack, two accounts.** The page says "5 USD to Karim" but asks for 500 USD to a stranger:

| Account | Result on testnet, Stellar's public test network |
|---|---|
| Truepane, with a dialog asked to show 5 USD to Karim | [Refused, nothing moved](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a) |
| Ordinary passkey account: [our own minimal contract](soroban/plain/src/lib.rs), for comparison | [500 USD lost](https://stellar.expert/explorer/testnet/tx/b69ee7183311ae99a350085a52f16d6d9c45b114eede15b9236651c439b040cc) |

![Demo page: the Truepane wallet refused the payment and keeps 1000 USD, the ordinary account lost 500 USD.](docs/images/demo-refusal.png)

*The demo page after the same attack on two new accounts. The approvals were automatic, and this is not the browser's payment dialog.*

**In the real dialog.** On 2026-12-27 a person repeated the attack on the [public site](https://enzoblain.github.io/Truepane/demo/), in Google Chrome on a Mac. The hacked page asked for 500 USD to a stranger while the dialog showed 5 USD to Karim's address. The person confirmed, and [the contract refused](https://stellar.expert/explorer/testnet/tx/5e26756f0b8226ce9f85ca94ade568cc4e62527a7c31f8fc664d008ca52b58bb) ([the whole run](docs/testnet.md#by-a-person)):

<img src="docs/images/dialog-lie.png" width="420" alt="Chrome's payment dialog, in French: Karim's address in two complete halves of 28 characters, and a total of 5 US dollars.">

**Replay it** in about 90 seconds, with [Node.js](https://nodejs.org) 22.12 or later:

```bash
git clone https://github.com/enzoblain/Truepane && cd Truepane
npm --prefix scripts ci && npm --prefix scripts run replay
```

**What this does not prove.** One person, on one Mac, has used the real dialog; a browser's test mode approved the two attempts in the table. The contract checks what the browser was asked to show, not what a person read. The tokens have no value.

Built for **Stellar Hacks: Full Orbit**.

## Try it

- **The refusal.** [Open it](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a) and open the arrows beside the call to see error 147, which the contract names `WrongPayee`. [One command](docs/testnet.md#read-a-signed-text) prints the signed text.
- **The replay** creates a wallet, then tries two honest payments and nine lies. It signs the texts itself, without a browser. Two lies are refused in simulation and never sent; the other cases have a transaction.
- **The live site.** [Open the wallet](https://enzoblain.github.io/Truepane/), then [the hacked-page demo](https://enzoblain.github.io/Truepane/demo/). For the clearest demo, first add Karim as a contact and wait one minute: otherwise the dialog is asked to show his address. Creating and paying need [Chrome or Edge](#browser-support); [a person](docs/testnet.md#by-a-person) has done both on this site. Other browsers show a recorded run, and can [look at an example wallet](https://enzoblain.github.io/Truepane/?wallet=CCH7SCD5IJGQQH5LLYCTV4Z5HVYEWWMPE4N72UO6ZYMNY3YRSN6W277X).

## Evidence

Tests approved these [automatically](#not-done-or-simulated), except the rows that name a person.

| Claim | Proof |
|---|---|
| A person created a wallet, paid, and saw the lie refused, in Chrome's real dialog | [Payment](https://stellar.expert/explorer/testnet/tx/9d680376775e984834a92eec4cee4203c9bc5b547c0ba192dffda7b914f3fcf7), [refusal](https://stellar.expert/explorer/testnet/tx/5e26756f0b8226ce9f85ca94ade568cc4e62527a7c31f8fc664d008ca52b58bb), [every step](docs/testnet.md#by-a-person) |
| A whole address was readable in that dialog, in two halves | [Screenshots and measures](docs/dialog-spike.md#result), for the addresses tried |
| The contract rebuilds the text given to the dialog, and refuses any difference | [`display.rs`](soroban/wallet/src/display.rs) decides the text, [`dialog.rs`](soroban/wallet/src/dialog.rs) compares it |
| An honest payment made in the web app passes | [5 USD to Karim](https://stellar.expert/explorer/testnet/tx/4cbe3d4d16c521c58aa14e3560caaca9b281da5f72b7e333f8be74a1653d7b05) |
| Another payee or amount than the one signed is refused | [Failed](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a), `WrongPayee`; [failed](https://stellar.expert/explorer/testnet/tx/a8bc49d9563a44afa3034adf57a158cf864c098c68f8330ffd5522fb9ca5de94), `WrongAmount` |
| One approval cannot cover two transfers, or an allowance | [Failed](https://stellar.expert/explorer/testnet/tx/347c8b2b7e6e683214fc42226ab9e3a6116af53a1fa83c39b7db87988d3c5da4), `NotOneCall`; [failed](https://stellar.expert/explorer/testnet/tx/b5049225b7f9c7502e869823b38c51d20ae95eea98438739056aae85a74a4253), `CallNotAllowed` |
| An ordinary passkey signature is refused | [Failed](https://stellar.expert/explorer/testnet/tx/2e7fc9b011e2f3f2a1425d0bf749d655bc6443584525c136947150b895547633), `WrongType` |
| The signed text has the layout that Chromium writes | [Samples from Chromium code](contracts/chromium-samples.json), tested in [the contract](soroban/wallet/src/test/chromium.rs) and [the web app](web/src/spc/chromium-samples.test.ts) |
| The wallet's own pages never load the attack | [`isolation.test.ts`](web/demo/isolation.test.ts) |

[docs/testnet.md](docs/testnet.md) lists the main contracts and transactions. CI compares both rebuilt contracts with their [published hashes](docs/testnet.md#published-code).

## The problem

Stellar [smart wallets](https://developers.stellar.org/docs/build/guides/contract-accounts/smart-wallets) can be opened with a passkey, but only the page draws the amount and the payee, so one altered script there reaches every user. It has happened on other chains:

- **BadgerDAO, 2021.** A script injected in the site [added unlimited spending approvals](https://halborn.com/explained-the-badgerdao-hack-december-2021/), and about 120 million dollars were stolen. Truepane's contract refuses every spending approval.
- **Ledger Connect Kit, 2023.** A poisoned library made sites [ask for approvals, permits, fake claims or plain transfers](https://www.ledger.com/blog/security-incident-report). Truepane's contract accepts only the last kind, if the dialog was asked to show it. A user who confirms it still pays.

This does not prove that Truepane would have prevented them: both happened on EVM chains, and a transfer-only wallet could not have used Badger.

On Stellar, two kits for passkey wallets, [smart-account-kit](https://github.com/stellar/smart-account-kit) and [passkey-kit](https://github.com/stellar/passkey-kit), had [21,297](https://api.npmjs.org/downloads/point/2026-11-26:2026-12-25/smart-account-kit) and [7,224](https://api.npmjs.org/downloads/point/2026-11-26:2026-12-25/passkey-kit) npm downloads from 2026-11-26 to 2026-12-25. Downloads are not users, and we have no evidence that a team wants this check.

## How it works

The dialog is a W3C specification, [Secure Payment Confirmation](https://www.w3.org/TR/secure-payment-confirmation/).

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

- **The contract does not trust the page.** The wallet's `__check_auth` does the last steps above, with its own contacts and the network's `secp256r1_verify`.
- **One approval, one call.** The wallet accepts a transfer of a token chosen at its creation, a contact added or removed, or a recovery cancelled. The dialog is asked to show each. Any other call is refused.
- **Contacts and unknown addresses.** The dialog is asked to show a contact by name, after a delay during which it can be removed, and any other address in full, in two halves.
- **Recovery.** A second address, chosen at creation, can move the funds after a delay, without the dialog. The owner can cancel meanwhile.

More: [contract](soroban/README.md), [signed text](docs/dialog-spike.md), [web app](web/README.md).

## Not done or simulated

- **One person has used the real dialog**, the author, once, in Chrome on one Mac ([what was seen](docs/dialog-spike.md#result)). Edge, Windows and Android are untried, and so are a payment to an active contact and the removal of a contact in that dialog.
- **The other runs had no person:** real Chromium code signed the text, but its test mode approved each dialog, with a virtual authenticator. Most used a local copy, `http://localhost:5174`; [one](docs/testnet.md#on-the-public-site) used the public site.
- **Replay script, and [first series](docs/testnet.md#contract-alone):** a script writes the text and signs it with a throwaway key, without a browser.
- **The transactions are real**, on testnet.
- **Recovery** can be cancelled in the app, but starting and finishing one takes the [Stellar CLI](web/README.md#recovering-a-wallet).
- No audit, no mainnet version.

## Browser support

| Browser | Create a wallet and pay | Tested here |
|---|---|---|
| Chrome or Edge 139 or later, with a fingerprint, face or device PIN: a Mac with a Secure Enclave (Apple silicon or T2 chip), Windows with Windows Hello, or Android with a screen lock | Expected to work, from [Chrome's documentation](https://developer.chrome.com/docs/payments/secure-payment-confirmation#supported_platforms) and [MDN](https://developer.mozilla.org/en-US/docs/Web/API/PaymentRequest/securePaymentConfirmationAvailability_static) | [Chrome 159 on macOS](docs/testnet.md#by-a-person), by a person. Not Edge, Windows or Android |
| Helium 0.23.4.1 and Chrome for Testing on macOS (Chromium 159), with [payments turned on](docs/device-test.md#browser) | Yes | Automatic approval only |
| Safari, Firefox, any browser on iOS, Linux or ChromeOS | No: the dialog does not exist there. No fallback, since an ordinary passkey signature names no payment | — |

## Limits

- **The user must read the dialog:** confirming 500 USD to a stranger pays it.
- **The browser is trusted.** Truepane does not protect against a compromised browser or computer.
- **New addresses.** A hacked page can give the thief's address when a contact is added, or when an unknown address is paid directly. The dialog is asked to show that address, but once a contact is active, only its name. Compare the address with one you got from the payee outside this page.
- **Kept approvals.** A hacked page can keep an approval and send it later, up to the network's maximum of about 180 days. The dialog does not show an expiration.
- **Repeated approvals.** Two identical approvals are two payments. If a page says "failed, try again", first check the balance elsewhere.
- **Creation.** The page that creates a wallet chooses its settings, so it must be trusted then.
- **Transfers only.** No swap, deposit or other contract call.
- **Three-letter currencies.** USDC would show as `USD`.
- **Browser changes.** The contract cannot be upgraded. It ignores what a browser adds after the payment part of the text. If that part itself changes, payments stop, and the recovery address is the way out. Two open discussions could add to it: [a payment identifier](https://github.com/w3c/secure-payment-confirmation/issues/344) and [order lines](https://github.com/w3c/secure-payment-confirmation/issues/313).
- **Hand-written signature code.** The web app converts the browser's signature to the form Stellar accepts ([`derToRaw`](web/src/spc/signature.ts), [`toLowS`](web/src/shared/signature.mjs)). It is tested on edge values, five signatures from Chromium code, [four from Chrome's real dialog](contracts/dialog-samples.json) and [eleven public vectors](web/src/spc/wycheproof-p256.json) of Project Wycheproof.
- **Shared domain.** The live site shares its domain, passkeys and storage with other sites of the same GitHub account. A real wallet needs its own.

[More limits](soroban/README.md#limits).

## Questions

**Why not a policy signer?** Limits or a list of payees reduce what a hacked page can take, but a theft within the rules passes. Combining both is not built.

**Why not a hardware wallet?** It also protects against a compromised computer, but is one more device to buy.

**What does it cost?** The payment to Karim above cost [0.0012 XLM](https://stellar.expert/explorer/testnet/tx/4cbe3d4d16c521c58aa14e3560caaca9b281da5f72b7e333f8be74a1653d7b05). Sometimes, a call also pays to keep the code stored: [23.28 XLM](docs/testnet.md#transactions) in the one case we saw. Both on testnet.

**What does mainnet need?** An audit, its own domain, delays longer than 60 seconds, tests in more browsers, a payer for that storage, and a contract change, since the label `Stellar testnet` is hard-coded.

## For wallet teams

A working example, not a module to plug in.

| Reuse | It holds |
|---|---|
| [`display.rs`](soroban/wallet/src/display.rs) | The lines to show for each call. Put your wallet's name, network and calls there |
| [`dialog.rs`](soroban/wallet/src/dialog.rs), [`passkey.rs`](soroban/wallet/src/passkey.rs) | The comparison with the signed text, then the passkey and signature checks |
| [`shared/dialog.mjs`](web/src/shared/dialog.mjs), [`browser.ts`](web/src/spc/browser.ts) | The same in JavaScript, the passkey and the dialog |
| [`dialog-examples.json`](contracts/dialog-examples.json) | Examples to test both sides |

- **What changes in your account.** The check needs the call and the signed text, so it belongs in `__check_auth`. OpenZeppelin's [verifiers](https://github.com/OpenZeppelin/stellar-contracts/blob/bb10b0a51dd331e6cacb6adf7bf87b706e413a12/packages/accounts/src/verifiers/mod.rs) receive a hash, not the call. The account also stores your site, a currency code for each token, and the contacts. Passkeys are created with the browser's `payment` extension. A call without lines to show must be refused, or signed another way.
- **What is missing.** A package, an audit, a mainnet version, calls other than transfers, integration with OpenZeppelin's accounts or the kits above, and tests on more devices.

## Related projects

Others use this dialog too. We read their public code on 2026-12-25 and 26:

| Project | What it does | What differs here |
|---|---|---|
| [Purser](https://github.com/agamemnon-coder/x402-business-agents/blob/HEAD/src/passkey/spc.ts) | Company payments by AI agents. Its code compares the signed payee and amount | The account's contract checks, so no service has to be trusted with it |
| [signed-approval](https://github.com/dmarushkin/signed-approval) | Approves an AI agent's operation. The service that runs it rebuilds the text and compares | The account that holds the funds checks |
| [spc-hack](https://github.com/peterferguson/spc-hack) | An experiment with this dialog for smart wallets on Ethereum-compatible networks. Its [contract](https://github.com/peterferguson/spc-hack/blob/main/packages/contracts/src/safe-4337-module/Safe4337Module.sol) checks the operation's hash and the signature through [a library](https://github.com/base-org/webauthn-sol/blob/d247aa11831b5e398ca1eb8b5dbeea9b5ea0625c/src/WebAuthn.sol#L115) that accepts only `webauthn.get`. So it should refuse this dialog's signatures, although its README shows a full demo; we did not run it | Accepts the dialog's signature and compares its text with the transfer |
| [Aptos](https://github.com/aptos-labs/aptos-core/blob/main/types/src/transaction/webauthn.rs) | Its passkey transactions are tested with a signature from this dialog. The code checks the transaction's hash, not the displayed payment | Compares the text too |

We found none on Stellar, which does not mean there is none.

## Run each part

Nothing needs configuration.

| Part | Needs | Commands, from the root |
|---|---|---|
| Web app and demo | Node.js 22.12 or later, and a [supported browser](#browser-support) to pay | `npm --prefix web ci && npm --prefix web run dev`, then open <http://localhost:5173/> |
| Contracts | Rust 1.91+ with the `wasm32v1-none` target, and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1 | `cd soroban && cargo test --locked && stellar contract build --locked` |

[AGENTS.md](AGENTS.md) lists every check that CI runs.

## Repository map

```text
soroban/    Smart contracts (Rust): the wallet, and an ordinary passkey account to compare
web/        Web app (TypeScript): the wallet, the hacked-page demo, the dialog test page
scripts/    Replays honest payments and lies on testnet, extends lifetimes
contracts/  Examples of signed texts, calls and names, tested by each part
docs/       Testnet evidence, signed text, test guide, roadmap, working rules
```

By [enzoblain](https://github.com/enzoblain). [Roadmap](docs/roadmap.md).

## License

[Apache License 2.0](LICENSE)
