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

_Architecture overview and diagram to be added as the project is built._

## Built with Stellar

_Where and how each sponsor technology is used, with links to the relevant files._

## Getting started

The wallet is not built yet. What runs today is a page that opens the real payment dialog and records what it signs.

### Prerequisites

- Node.js 22.12 or later
- Chrome or Edge on macOS or Windows, with a fingerprint reader or a device password

### Run

```bash
npm --prefix web ci && npm --prefix web run dev
```

Open <http://localhost:5173/spike/>. [docs/dialog-spike.md](docs/dialog-spike.md) explains the test and the format of the signed text.

## Project structure

```text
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
