# Truepane

> A Stellar smart wallet that only pays what you actually saw: the browser shows the payment, and the contract checks it.

Built for **Stellar Hacks: Full Orbit**.

## Demo

- Live: [the wallet](https://enzoblain.github.io/Truepane/), on testnet with test tokens that have no value. Creating one and paying need Chrome or Edge on macOS, Windows or Android; any other browser can [look at an example wallet](https://enzoblain.github.io/Truepane/?wallet=CCH7SCD5IJGQQH5LLYCTV4Z5HVYEWWMPE4N72UO6ZYMNY3YRSN6W277X)
- Refused lie: [a failed transaction](https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a) on testnet, from [a recorded run](docs/testnet.md#hacked-page-demo) approved by the browser's automatic test mode
- Demo video: _coming soon_

## The problem

A passkey prompt only says which site you are on. The amount and recipient are drawn by the page, so a hacked page can show one payment and sign another.

## The solution

Payments go through the browser's Secure Payment Confirmation dialog, which the page cannot draw. The signature covers the displayed amount and payee, and the smart account rebuilds that text from the requested transfer and rejects any difference.

A [demo page](web/README.md#hacked-page-demo) shows the difference: it plays a hacked page against your wallet and against an ordinary passkey account. When the page makes the dialog lie, Truepane's contract refuses the payment, while the ordinary account loses the money. When the dialog is honest, it shows the theft, and the user still has to read it.

The web app creates a test wallet with one passkey, pays an address or a contact, and lists the exact lines to expect before the dialog opens. A new contact takes effect after a delay, and a recovery the owner did not ask for can be cancelled.

## How it works

```mermaid
sequenceDiagram
    participant Page as Web page
    participant Chrome as Browser dialog
    participant Wallet as Wallet contract
    participant Token as Token contract
    Page->>Chrome: Show payee and amount
    Chrome->>Chrome: The user reads and confirms
    Chrome-->>Page: Signed text of what was shown
    Page->>Token: transfer, with that signature
    Token->>Wallet: Is this transfer authorized?
    Wallet->>Wallet: Rebuild the text from the transfer, compare, verify the signature
    Wallet-->>Token: Yes, or refused
```

Once a wallet exists, the page is not trusted with payments: the contract decides what the dialog had to show from the transfer itself and from its own contact list, and refuses any other call signed with the passkey. The page that creates a wallet chooses its settings, so it must be trusted at that moment: see the [limits](soroban/README.md#limits).

[soroban/README.md](soroban/README.md) describes the contract, [docs/dialog-spike.md](docs/dialog-spike.md) the signed text, and [web/README.md](web/README.md) the app.

**State:** the app creates wallets and pays on testnet. So far its payments were approved by a [browser's automatic test mode](docs/testnet.md#through-the-web-app), with real browser code but no person and no fingerprint. What the dialog displays has not been observed yet.

## Built with Stellar

| What | Where |
|---|---|
| Smart account (`__check_auth`) that authorizes one displayed call at a time | [`soroban/wallet/src/lib.rs`](soroban/wallet/src/lib.rs), [`display.rs`](soroban/wallet/src/display.rs) |
| P-256 verification by the network (`secp256r1_verify`) | [`soroban/wallet/src/passkey.rs`](soroban/wallet/src/passkey.rs) |
| Payments in any Stellar asset through its token contract | [`soroban/wallet/src/display.rs`](soroban/wallet/src/display.rs) |
| Wallets created from the browser, with their own test token (Stellar Asset Contract) | [`web/src/wallet/setup.ts`](web/src/wallet/setup.ts) |
| Authorization entries signed by the payment dialog | [`web/src/wallet/authorization.ts`](web/src/wallet/authorization.ts) |
| Ordinary passkey account, for the comparison | [`soroban/plain/src/lib.rs`](soroban/plain/src/lib.rs) |
| Accepted and refused payments on testnet | [`docs/testnet.md`](docs/testnet.md), replayed by [`scripts/replay.mjs`](scripts/replay.mjs) |

## Getting started

### Prerequisites

- Node.js 22.12 or later
- Chrome or Edge on macOS or Windows, with a fingerprint reader or a device password
- For the contract: Rust 1.91 or later with the `wasm32v1-none` target, and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1

### Run

```bash
npm --prefix web ci && npm --prefix web run dev
```

Open <http://localhost:5173/>, select **Create test wallet**, save the recovery key, then **Fill in 5 USD to Karim**. Everything is on testnet: nothing to install, fund or configure.

Then open <http://localhost:5173/demo/> to hack the page, and try the lying dialog first. Comparing with an ordinary account asks for a second, ordinary passkey.

<http://localhost:5173/spike/> opens the dialog alone and records what it signs: see [docs/dialog-spike.md](docs/dialog-spike.md).

### Check it without the dialog

Node.js is enough. This creates a wallet on testnet, then tries two honest payments and nine lies, in about a minute and a half:

```bash
npm --prefix scripts ci && npm --prefix scripts run replay
```

Its signatures are generated by the script, not by a browser dialog. [scripts/README.md](scripts/README.md) lists the cases, and [docs/testnet.md](docs/testnet.md#replay-script) keeps the result of one run.

### Contract

To test and build the contract:

```bash
cd soroban && cargo test && stellar contract build
```

## Project structure

```text
soroban/    Smart contracts (Rust)
  wallet/   The smart account
  plain/    An ordinary passkey account, for the comparison
contracts/  Examples of signed text, generated and from Chromium, tested by both sides
web/        Web app (Vite, TypeScript)
  src/spc/     Opens the dialog, rebuilds and verifies the text it signs
  src/wallet/  Calls, authorizations, testnet access, wallet creation
  src/ui/      Pages
  demo/        Hacked-page demo
  spike/       Payment dialog test page
  e2e/         Scripted run on testnet, outside CI
scripts/    Replays honest payments and lies on testnet, extends lifetimes
docs/       Roadmap, dialog format, working rules
```

## Roadmap

See [docs/roadmap.md](docs/roadmap.md).

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
