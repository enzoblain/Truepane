# Truepane

> A Stellar smart wallet that only pays what you actually saw: the browser shows the payment, and the contract checks it.

Built for **Stellar Hacks: Full Orbit**.

## Demo

- Live: [payment dialog test page](https://enzoblain.github.io/Truepane/spike/) (testnet only; the wallet itself is not available yet)
- Demo video: _coming soon_

## The problem

A passkey prompt only says which site you are on. The amount and recipient are drawn by the page, so a hacked page can show one payment and sign another.

## The solution

Payments go through the browser's Secure Payment Confirmation dialog, which the page cannot draw. The signature covers the displayed amount and payee, and the smart account rebuilds that text from the requested transfer and rejects any difference.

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

The page is never trusted: the contract decides what the dialog had to show from the transfer itself and from its own contact list. Any other call is refused. [soroban/README.md](soroban/README.md) describes the contract, and [docs/dialog-spike.md](docs/dialog-spike.md) the signed text.

**State:** the contract runs on testnet with [generated signatures](docs/testnet.md). The web wallet is not built yet, and the real dialog has not been tried yet.

## Built with Stellar

| What | Where |
|---|---|
| Smart account (`__check_auth`) that authorizes one displayed call at a time | [`soroban/wallet/src/lib.rs`](soroban/wallet/src/lib.rs), [`display.rs`](soroban/wallet/src/display.rs) |
| P-256 verification by the network (`secp256r1_verify`) | [`soroban/wallet/src/passkey.rs`](soroban/wallet/src/passkey.rs) |
| Payments in any Stellar asset through its token contract | [`soroban/wallet/src/display.rs`](soroban/wallet/src/display.rs) |
| Accepted and refused payments on testnet | [`docs/testnet.md`](docs/testnet.md) |

## Getting started

The web wallet is not built yet. What runs today is the contract's tests and a page that opens the real payment dialog and records what it signs.

### Prerequisites

- Node.js 22.12 or later
- Chrome or Edge on macOS or Windows, with a fingerprint reader or a device password
- For the contract: Rust 1.91 or later with the `wasm32v1-none` target, and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1

### Run

```bash
npm --prefix web ci && npm --prefix web run dev
```

Open <http://localhost:5173/spike/>. [docs/dialog-spike.md](docs/dialog-spike.md) explains the test and the format of the signed text.

To test and build the contract:

```bash
cd soroban && cargo test && stellar contract build
```

## Project structure

```text
soroban/    Smart contracts (Rust)
  wallet/   The smart account
contracts/  Examples of signed text, generated and from Chromium, tested by both sides
web/        Web app (Vite, TypeScript)
  spike/    Payment dialog test page
  src/spc/  Rebuilds and verifies the text signed by the dialog
docs/       Roadmap, dialog format, working rules
```

## Roadmap

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
