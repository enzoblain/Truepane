# Truepane

> A Stellar smart wallet that only pays what you actually saw: the browser shows the payment, and the contract checks it.

Built for **Stellar Hacks: Full Orbit**.

## Demo

- Live app: _coming soon_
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

### Prerequisites

### Installation

```bash
TBD
```

### Run

```bash
TBD
```

## Project structure

## Roadmap

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
