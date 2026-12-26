# Truepane

> A Stellar smart wallet that only pays what you actually saw: the browser shows the payment, and the contract checks it.

More precisely, the contract proves what the browser was asked to show, not what a person read.

Built for **Stellar Hacks: Full Orbit**. It runs on testnet, with test tokens that have no value.

## Try it in under two minutes

**1. Look at a refused lie, in any browser.**

- Signed text: `Karim`, `USD 5.00`
- Requested transfer: 500 USD to the attacker, `GC2FI3BJ54RISDDPESYBH6TEFFC5YL3365BR443PV5CTROQOH3NJWZRF`
- Result: refused, error 147, `WrongPayee`

[Open the failed transaction](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a). The arrows beside the call show the error. The amount reads `5000000000`, with 7 decimals. The explorer shortens the signed text, which is in base64: [one command](docs/testnet.md#read-a-signed-text) prints it whole. The same attack [took 500 USD](https://stellar.expert/explorer/testnet/tx/b69ee7183311ae99a350085a52f16d6d9c45b114eede15b9236651c439b040cc) from an ordinary passkey account.

**2. Replay it yourself, without a wallet or a special browser.** With [Node.js](https://nodejs.org) 22.12 or later:

```bash
git clone https://github.com/enzoblain/Truepane && cd Truepane
npm --prefix scripts ci && npm --prefix scripts run replay
```

In about a minute and a half, this creates a new wallet on testnet, then tries two honest payments and nine lies. It prints each expected and observed result. Nine of the eleven cases have a transaction; the other two lies are refused in simulation and never sent.

**3. Use the live site.** [Open the wallet](https://enzoblain.github.io/Truepane/), then [the hacked-page demo](https://enzoblain.github.io/Truepane/demo/). Creating and paying need Chrome or Edge ([details](#browser-support)), and have not been tried on the public site yet. In other browsers, the demo shows a recorded run. Any browser can [look at an example wallet](https://enzoblain.github.io/Truepane/?wallet=CCH7SCD5IJGQQH5LLYCTV4Z5HVYEWWMPE4N72UO6ZYMNY3YRSN6W277X).

## Evidence

No person has approved any of these yet; tests did, automatically. [Not done or simulated](#not-done-or-simulated) says how.

| Claim | Proof |
|---|---|
| The contract rebuilds the text the dialog was asked to show, and refuses any difference | [`display.rs`](soroban/wallet/src/display.rs) decides the text, [`dialog.rs`](soroban/wallet/src/dialog.rs) compares it |
| An honest payment made in the web app passes | [5 USD to Karim](https://stellar.expert/explorer/testnet/tx/4cbe3d4d16c521c58aa14e3560caaca9b281da5f72b7e333f8be74a1653d7b05) |
| Another payee than the one signed is refused | [Failed](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a), `WrongPayee` |
| Another amount than the one signed is refused | [Failed](https://stellar.expert/explorer/testnet/tx/a8bc49d9563a44afa3034adf57a158cf864c098c68f8330ffd5522fb9ca5de94), `WrongAmount` |
| One approval cannot cover two transfers, or an allowance | [Failed](https://stellar.expert/explorer/testnet/tx/347c8b2b7e6e683214fc42226ab9e3a6116af53a1fa83c39b7db87988d3c5da4), `NotOneCall`; [failed](https://stellar.expert/explorer/testnet/tx/b5049225b7f9c7502e869823b38c51d20ae95eea98438739056aae85a74a4253), `CallNotAllowed` |
| An ordinary passkey signature is refused | [Failed](https://stellar.expert/explorer/testnet/tx/2e7fc9b011e2f3f2a1425d0bf749d655bc6443584525c136947150b895547633), `WrongType` |
| The same attack works on an ordinary passkey account | [500 USD lost](https://stellar.expert/explorer/testnet/tx/b69ee7183311ae99a350085a52f16d6d9c45b114eede15b9236651c439b040cc), [its contract](soroban/plain/src/lib.rs) |
| The signed text has the layout that Chromium writes | [Samples from Chromium code](contracts/chromium-samples.json), [tested in the contract](soroban/wallet/src/test/chromium.rs) and [in the web app](web/src/spc/chromium-samples.test.ts) |
| The wallet's own pages never load the attack | [`isolation.test.ts`](web/demo/isolation.test.ts) |

[docs/testnet.md](docs/testnet.md) lists every contract and transaction, with times, error codes and how each was signed. On the explorer, the arrows beside a call open the error code and the signed text, in base64.

| On testnet | Address |
|---|---|
| Wallet attacked in the demo | [`CBGT6SXM4YBSXJBTK24W5OKZZZ4SOKZMTRNIFHBHCSLT2GOZLBTJ4B4I`](https://stellar.expert/explorer/testnet/contract/CBGT6SXM4YBSXJBTK24W5OKZZZ4SOKZMTRNIFHBHCSLT2GOZLBTJ4B4I) |
| Ordinary account, same attack | [`CAPKMV6LCZBVE3JSSSIB546CNEIY2SC5LGDODBUJMZUX7X2U3MZPXZGE`](https://stellar.expert/explorer/testnet/contract/CAPKMV6LCZBVE3JSSSIB546CNEIY2SC5LGDODBUJMZUX7X2U3MZPXZGE) |
| Wallet code used by every new wallet | `e687408efe6cc6d1733159acbb8b8251f763256ae676e5dccd554dfe5ff3bcba`, the hash that `stellar contract build` prints for this source |

## The problem

Stellar [smart wallets](https://developers.stellar.org/docs/build/guides/contract-accounts/smart-wallets) can be opened with a passkey. The passkey prompt says which site you are on, but not what you pay: the page draws the amount and the payee. If that page is hacked, it can show one payment and have you sign another.

The first people this is for are the teams that ship a passkey wallet on Stellar: a single altered script in their page reaches all their users. After them come the people who pay from such a wallet. In the 2025 Bybit theft, on another chain, [malicious JavaScript in a wallet's web interface](https://www.nccgroup.com/research/in-depth-technical-analysis-of-the-bybit-hack/) hid the real transaction from the people signing it.

## How it works

Payments go through the browser's [Secure Payment Confirmation](https://www.w3.org/TR/secure-payment-confirmation/) dialog, which the page cannot draw. The passkey signs the payee and the amount given to that dialog.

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

- **The contract does not trust the page.** Stellar calls the wallet's `__check_auth` for each transfer. It works out the text from the transfer itself and its own contact list, compares it, then verifies the P-256 signature with the network's `secp256r1_verify`.
- **One approval, one call.** The wallet accepts a transfer of a token chosen at its creation, a contact added or removed, or a recovery cancelled. The dialog is asked to show each of these too. Any other call signed with the passkey is refused.
- **Contacts and unknown addresses.** The dialog is asked to show a contact by name, once a delay has passed during which it can be removed. It is asked to show any other address in full, in two halves.
- **Recovery.** A second address, chosen at creation, can move the funds after a delay, during which the owner can cancel.

The [contract](soroban/README.md), the [signed text](docs/dialog-spike.md) and the [web app](web/README.md) each have their own page.

## Not done or simulated

- **Nobody has used the real dialog with a fingerprint yet.** What it displays, and whether an address is readable in it, is not confirmed. The [test guide](docs/device-test.md) says how to check.
- **The public site is not proven for creating and paying.** The runs of the web app, the demo included, used a local copy at `http://localhost:5174`, which the signed texts name.
- **Those runs had no person:** real Chromium code wrote and signed the text, but its test mode approved each dialog automatically, with a virtual authenticator.
- **Replay script, and the first series in [docs/testnet.md](docs/testnet.md#contract-alone):** a script writes the text and signs it with a throwaway key. No browser is involved.
- **Transactions are real** testnet transactions in all these cases. The tokens have no value.
- **Recovery** can be cancelled in the app, but starting and finishing one takes the [Stellar CLI](web/README.md#recovering-a-wallet).
- No audit, and no mainnet version.

## Browser support

| Browser | Create a wallet and pay | Tested here |
|---|---|---|
| Chrome or Edge 139 or later, on macOS with Touch ID, on Windows with Windows Hello, or on Android | Expected to work, from [Chrome's documentation](https://developer.chrome.com/docs/payments/secure-payment-confirmation) and [MDN](https://developer.mozilla.org/en-US/docs/Web/API/PaymentRequest/securePaymentConfirmationAvailability_static) | Not yet |
| Helium 0.23.4.1 on macOS (Chromium 159), with [payments turned on](docs/device-test.md#browser) | Yes | Automatic approval only |
| Safari, Firefox, any browser on iOS, Linux or ChromeOS | No: the dialog does not exist there | — |

Every browser can open the transactions, look at a wallet and read the pages. The replay script needs no browser.

## Limits

- **The user must read the dialog.** Someone who confirms 500 USD to a stranger pays it. The contract cannot tell whether it was read.
- **New addresses.** A hacked page can give the thief's address when a contact is added. The dialog is asked to show that address, and only the name afterwards. Compare the address with one you got from the payee outside this page.
- **Kept approvals.** A hacked page can keep an approval and send it later, up to the network's maximum of about 180 days. The dialog does not show an expiration.
- **Repeated approvals.** Two identical approvals are two payments. If a page says "failed, try again", check the balance elsewhere before confirming again.
- **Creation.** The page that creates a wallet chooses its settings, so it must be trusted at that moment.
- **Transfers only.** No swap, deposit or other contract call.
- **Three-letter currencies.** The dialog takes no longer code, so USDC would show as `USD`.
- **Browser changes.** The contract cannot be upgraded. If a browser changes the payment part of the text, payments stop, and the recovery address is the way out.
- **Shared domain.** The live site shares its domain, so its passkeys and storage, with other sites of the same GitHub account. A real wallet would need its own.

[soroban/README.md](soroban/README.md#limits) gives the details.

## Questions

**Why trust the browser?** Something has to show the payment. The browser draws its dialog outside the page, so a hacked page cannot change it. A compromised browser or computer still could: Truepane does not protect against that.

**What if Chrome changes its text?** Members added after the payment are ignored, and Chromium already adds some at random. A change in the payment itself is refused, so payments stop rather than pass unchecked. The recovery address can then move the funds elsewhere.

**Why not a policy signer?** Rules such as a daily limit or allowed payees reduce what a hacked page can take. They do not tell the person what is being paid, and a theft within the rules still passes. The two could be combined; this is not built.

**Why not a hardware wallet?** Its own screen also protects against a compromised computer, which Truepane does not. It is one more device to buy and carry. Truepane is for people who pay with a passkey.

**What does it cost?** The payment to Karim above cost [0.0012 XLM](https://stellar.expert/explorer/testnet/tx/4cbe3d4d16c521c58aa14e3560caaca9b281da5f72b7e333f8be74a1653d7b05) on testnet and declared 4.8 million instructions, of the 400 million a transaction may use. The contract is 31,865 bytes, of 131,072 allowed. Now and then, one call also pays to keep the code stored: [23.28 XLM](docs/testnet.md#transactions) in the one case we saw on testnet.

**What does mainnet need?** An audit, its own domain, longer delays than the demo's 60 seconds, tests in more browsers, and a change in the contract, where the label `Stellar testnet` is hard-coded. The storage cost above needs a payer too.

**What about Safari and Firefox?** They can only read a wallet. There is no fallback on purpose: an ordinary passkey prompt signs no amount and no payee, so accepting one would bring the problem back.

## Related projects

Others already check what this dialog signed. We read their public code on 2026-12-25:

| Project | What it does | What differs here |
|---|---|---|
| [Purser](https://github.com/agamemnon-coder/x402-business-agents/blob/HEAD/src/passkey/spc.ts) | Company payments by AI agents. Its code compares the signed payee and amount with the payment before running it | The check is in the account's contract, so no service has to be trusted with it |
| [signed-approval](https://github.com/dmarushkin/signed-approval) | Approves one operation of an AI agent. The service that runs it rebuilds the text and compares | Same idea, checked by the account that holds the funds |
| [spc-hack](https://github.com/peterferguson/spc-hack) | Smart wallets that use this dialog, on Ethereum-compatible networks. Its [contract](https://github.com/peterferguson/spc-hack/blob/main/packages/contracts/src/safe-4337-module/Safe4337Module.sol) checks the operation's hash and the signature; we found no check of the displayed amount or payee | The displayed text is compared with the transfer |
| [Aptos](https://github.com/aptos-labs/aptos-core/blob/main/types/src/transaction/webauthn.rs) | Its passkey transactions are tested with a signature from this dialog. The code checks the transaction's hash and the signature, not the displayed payment | Same difference |

We found no other project doing this on Stellar, which does not mean there is none.

## Run each part

Everything uses testnet: there is nothing to fund or configure.

| Part | Needs | Commands, from the root |
|---|---|---|
| Replay script | Node.js 22.12 or later | `npm --prefix scripts ci && npm --prefix scripts run replay` |
| Web app and demo | The same, and a [supported browser](#browser-support) to pay | `npm --prefix web ci && npm --prefix web run dev`, then open <http://localhost:5173/> |
| Contracts | Rust 1.91 or later with the `wasm32v1-none` target, and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1 | `cd soroban && cargo test && stellar contract build` |

In the web app, select **Create test wallet**, save the recovery key, then **Fill in 5 USD to Karim**. In the demo, try the lying dialog first. [AGENTS.md](AGENTS.md) lists every check that CI runs.

## Repository map

```text
soroban/    Smart contracts (Rust, soroban-sdk 28)
  wallet/   The smart account
  plain/    An ordinary passkey account, for the comparison
web/        Web app (TypeScript, Vite)
  src/shared/  Rules that the replay script uses too: text, errors, settings
  src/spc/     Opens the dialog, verifies the text it signs
  src/wallet/  Calls, authorizations, testnet access, wallet creation
  src/ui/      Pages
  demo/        Hacked-page demo
  spike/       Payment dialog test page
  e2e/         Scripted run on testnet, outside CI
scripts/    Replays honest payments and lies on testnet, extends lifetimes
contracts/  Examples of signed texts and calls, tested by the parts that share them
docs/       Testnet evidence, signed text, test guide, roadmap, working rules
```

Built by [enzoblain](https://github.com/enzoblain). The [roadmap](docs/roadmap.md) shows what is done and what is left.

## License

[Apache License 2.0](LICENSE)
