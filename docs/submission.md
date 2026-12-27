# Submission text

To paste into DoraHacks. Update it with the README after the [device tests](device-test.md).

---

**A web page can lie about what you pay. Truepane is a Stellar smart wallet that pays only what the browser's payment dialog was asked to show.**

A hacked page has two choices: ask the dialog to show the real payment, and you can see it there; or ask it to show a lie, and the contract refuses.

Chrome and Edge can open a payment dialog that shows a payee and an amount before you use your fingerprint. The page chooses its text, but the browser draws it and the passkey signs it. The wallet's contract refuses a transfer that differs from that text.

One attack, two accounts, on testnet. The page says "5 USD to Karim" but asks for 500 test USD, which have no value, to a stranger:

- Truepane refuses it: https://stellar.expert/explorer/testnet/tx/056b37431f80aa0700d1b365c927d8e305aba2ceed38ed2e5e7a7788a655252a. To see why, open the arrows beside the call: error 147, which the contract names `WrongPayee`. To read the signed text: https://github.com/enzoblain/Truepane/blob/main/docs/testnet.md#read-a-signed-text
- An ordinary passkey account, our own minimal contract made for comparison, loses them: https://stellar.expert/explorer/testnet/tx/b69ee7183311ae99a350085a52f16d6d9c45b114eede15b9236651c439b040cc

Screenshot of the demo page after the same attack on two new accounts, with automatic approvals (this is not the browser's payment dialog): https://github.com/enzoblain/Truepane/blob/main/docs/images/demo-refusal.png

On 2026-12-27 a person repeated the attack on the public site, in Google Chrome's real dialog on a Mac. The dialog showed 5 USD to Karim's address, the page asked for 500 to a stranger, and the contract refused: https://stellar.expert/explorer/testnet/tx/5e26756f0b8226ce9f85ca94ade568cc4e62527a7c31f8fc664d008ca52b58bb. What the dialog showed: https://github.com/enzoblain/Truepane/blob/main/docs/images/dialog-lie.png

A browser's test mode approved the two attempts listed first. The contract checks what the browser was asked to show, not what a person read.

- Live wallet: https://enzoblain.github.io/Truepane/
- Hacked-page demo: https://enzoblain.github.io/Truepane/demo/
- Code: https://github.com/enzoblain/Truepane

## Problem

A passkey prompt says which site you are on, not what you pay. The page draws the amount and the payee, and one altered script there reaches every user. The first people this is for are the teams that ship a passkey wallet on Stellar.

It has happened on other chains. In 2021, a script injected in BadgerDAO's site added unlimited spending approvals, and about 120 million dollars were stolen: https://halborn.com/explained-the-badgerdao-hack-december-2021/. Truepane's contract refuses every spending approval. This is a comparison, not proof that it would have prevented the theft: that was on an EVM chain, and a wallet limited to transfers could not have used Badger.

## Solution

The dialog is the browser's Secure Payment Confirmation. The wallet is a Soroban smart account: its `__check_auth` rebuilds that text from the transfer itself and refuses any difference. It accepts one transfer per approval. The only other calls it accepts are adding or removing a contact and cancelling a recovery, which the dialog is asked to show too.

One path does not use the dialog: the recovery address chosen when the wallet is created can announce a move of all the funds to another address, then make it after a delay (one day in this app, 60 seconds to 90 days in the contract); it stays open, even for tokens that arrive later, until the owner cancels it in the dialog.

## Demo

For the clearest demo, first add Karim as a contact in the wallet and wait one minute. Otherwise the dialog is asked to show his address in two halves, not his name.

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
| Working product | Contracts and app on testnet. Honest payment: https://stellar.expert/explorer/testnet/tx/4cbe3d4d16c521c58aa14e3560caaca9b281da5f72b7e333f8be74a1653d7b05. Every transaction: https://github.com/enzoblain/Truepane/blob/main/docs/testnet.md |
| Innovation | The text given to the dialog is checked by the account's contract, not by a server: https://github.com/enzoblain/Truepane/blob/main/soroban/wallet/src/dialog.rs. We found no other project doing this on Stellar. OpenZeppelin's passkey verifier for Stellar, as read on 2026-12-26, refuses this dialog's signatures, since it accepts only `webauthn.get` and the dialog signs `payment.get`: https://github.com/OpenZeppelin/stellar-contracts/blob/bb10b0a51dd331e6cacb6adf7bf87b706e413a12/packages/accounts/src/verifiers/webauthn.rs#L121. Related projects and differences: https://github.com/enzoblain/Truepane#related-projects |
| Market fit | For teams that ship a passkey wallet on Stellar: what to reuse, what changes and what is missing: https://github.com/enzoblain/Truepane#for-wallet-teams. Two kits for such wallets, smart-account-kit and passkey-kit, had 21,297 and 7,224 npm downloads between 2026-11-26 and 2026-12-25. Downloads are not users, and we have no evidence yet that a team wants this check |
| Code quality | Contract, web app and scripts are tested and linted in CI: https://github.com/enzoblain/Truepane/actions/workflows/ci.yml. Commands: https://github.com/enzoblain/Truepane/blob/main/AGENTS.md |

Contracts on testnet:

- Wallet attacked in the demo: `CBGT6SXM4YBSXJBTK24W5OKZZZ4SOKZMTRNIFHBHCSLT2GOZLBTJ4B4I`
- Ordinary account, same attack: `CAPKMV6LCZBVE3JSSSIB546CNEIY2SC5LGDODBUJMZUX7X2U3MZPXZGE`

## What is not done or simulated

- One person, the author, has used the real dialog, once, in Chrome on one Mac. Both halves of each address were readable there: https://github.com/enzoblain/Truepane/blob/main/docs/dialog-spike.md#result. Edge, Windows and Android are untried.
- The app's other runs used real Chromium code with automatic approval and a virtual authenticator. The two attempts listed first used a local copy of the site (`http://localhost:5174`). Every step made by a person: https://github.com/enzoblain/Truepane/blob/main/docs/testnet.md#by-a-person
- The replay script writes and signs the texts itself. The transactions are real in both cases.
- The code is not audited and has no mainnet version.

## Limits

- Paying needs Chrome or Edge on macOS, Windows or Android, with a built-in fingerprint reader, face unlock or device PIN.
- Someone who confirms the dialog without reading it still pays.
- A hacked page can give a thief's address when a contact is added, or when an unknown address is paid directly: compare the address with one you got from the payee outside the page.
- A hacked page can keep an approval and send it later, and two identical approvals are two payments.
- The page that creates a wallet must be trusted at that moment.
- Transfers only: no swap and no deposit.
- The dialog shows three-letter currencies, so USDC would show as USD.
