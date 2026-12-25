# Submission text

To paste into DoraHacks. Update it with the README after the [device tests](device-test.md).

---

**Truepane: a Stellar smart wallet that only pays what you actually saw. The browser shows the payment, and the contract checks it.**

More precisely, the contract proves what the browser was asked to show, not what a person read.

- Live wallet: https://enzoblain.github.io/Truepane/
- Hacked-page demo: https://enzoblain.github.io/Truepane/demo/
- Code: https://github.com/enzoblain/Truepane
- A lie refused on testnet: https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a

## Problem

A passkey prompt says which site you are on, not what you pay. The page draws the amount and the payee. If the page is hacked, it can show one payment and have you sign another. The first people this is for are the teams that ship a passkey wallet on Stellar: a single altered script in their page reaches all their users.

## Solution

Truepane sends each payment through the browser's Secure Payment Confirmation dialog, which the page cannot draw. The passkey signs the payee and amount given to that dialog. The wallet is a Soroban smart account: its `__check_auth` rebuilds that text from the transfer itself and refuses any difference. It accepts one transfer per approval. The only other calls it accepts are adding or removing a contact and cancelling a recovery, which the dialog is asked to show too.

## Demo

1. A healthy page asks for 5 USD to Karim. The contract accepts.
2. A hacked page asks for 500 USD to a stranger, and asks the dialog to show 5 USD to Karim. The contract refuses, with a failed transaction as proof.
3. The same attack on an ordinary passkey account takes the 500 USD.
4. A hacked page with an honest dialog: the dialog is asked to show the 500 USD, and the user can cancel.

Without Chrome or a fingerprint reader, the demo page shows a recorded run, and one command tries two honest payments and nine lies on testnet in about a minute and a half. Nine of the eleven cases have a transaction; the other two lies are refused in simulation and never sent. It needs Node.js 22.12 or later:

```bash
git clone https://github.com/enzoblain/Truepane && cd Truepane
npm --prefix scripts ci && npm --prefix scripts run replay
```

## Criteria and evidence

| Criterion | Evidence |
|---|---|
| Working product | Contracts and app on testnet. Lie refused: https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a. Honest payment: https://stellar.expert/explorer/testnet/tx/4cbe3d4d16c521c58aa14e3560caaca9b281da5f72b7e333f8be74a1653d7b05. Every transaction: https://github.com/enzoblain/Truepane/blob/main/docs/testnet.md |
| Innovation | The displayed payment is checked by the account's contract, not by a server: https://github.com/enzoblain/Truepane/blob/main/soroban/wallet/src/dialog.rs. Related projects and differences: https://github.com/enzoblain/Truepane#related-projects |
| Market fit | For teams that ship a passkey wallet on Stellar. The same attack works on an ordinary passkey account: https://stellar.expert/explorer/testnet/tx/b69ee7183311ae99a350085a52f16d6d9c45b114eede15b9236651c439b040cc |
| Code quality | Contract, web app and scripts are tested and linted in CI: https://github.com/enzoblain/Truepane/actions/workflows/ci.yml. Commands: https://github.com/enzoblain/Truepane/blob/main/AGENTS.md |

Contracts on testnet:

- Wallet attacked in the demo: `CBGT6SXM4YBSXJBTK24W5OKZZZ4SOKZMTRNIFHBHCSLT2GOZLBTJ4B4I`
- Ordinary account, same attack: `CAPKMV6LCZBVE3JSSSIB546CNEIY2SC5LGDODBUJMZUX7X2U3MZPXZGE`

## What is not done or simulated

- Nobody has used the real dialog with a fingerprint yet, so what it displays is not confirmed.
- The app's runs, the demo included, used a local copy of the site (`http://localhost:5174`), and real Chromium code with automatic approval and a virtual authenticator. Creating a wallet and paying on the public site is not proven yet.
- The replay script writes and signs the texts itself. The transactions are real in both cases.
- The code is not audited and has no mainnet version.

## Limits

- Paying needs Chrome or Edge on macOS, Windows or Android.
- Someone who confirms the dialog without reading it still pays.
- A hacked page can give a thief's address when a contact is added: compare the address with one you got from the payee outside the page.
- A hacked page can keep an approval and send it later, and two identical approvals are two payments.
- The page that creates a wallet must be trusted at that moment.
- Transfers only: no swap and no deposit.
- The dialog shows three-letter currencies, so USDC would show as USD.
