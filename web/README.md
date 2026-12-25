# Truepane web app

The wallet as a static site: no server, no account to open. It talks to Stellar testnet directly.

```bash
npm ci
npm run dev              # http://localhost:5173/
npm run lint && npm run typecheck && npm test && npm run build
npm run e2e:testnet -- "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
```

| Page          | Role                                                     |
| ------------- | -------------------------------------------------------- |
| `/`           | Create a wallet, pay, manage contacts, cancel a recovery |
| `/?wallet=C…` | Look at any Truepane wallet, in any browser              |
| `/spike/`     | [Payment dialog test](../docs/dialog-spike.md)           |

Creating and paying need Secure Payment Confirmation: Chrome or Edge on macOS, Windows or Android.

## Creating a wallet

One passkey prompt, then about 30 seconds of testnet transactions, listed on the wallet page:

1. The browser makes a **throwaway account**, funded by Friendbot. It pays every fee and issues the test USD.
2. It opens an account for Karim, the example payee, which accepts that USD. Karim's key is then forgotten.
3. It creates the USD token contract, then the wallet from code already installed on testnet ([`network.ts`](src/wallet/network.ts)).
4. The wallet receives 1,000 test USD and 10,000 test XLM.

If a step fails, or the page is reloaded, the creation resumes where it stopped.

**The USD is a test token without value.** Each wallet has its own, issued by its own throwaway account: nobody has to run a faucet, and nobody holds a shared key. The consequence is that an outside `G…` account cannot receive it without a trustline to that issuer, so the page suggests XLM or Karim.

**The throwaway account has no power over the wallet.** The contract does not know it. As issuer it can only create more of the USD: its account is locked (`AUTH_IMMUTABLE`) before the token exists, so it can never freeze or claw back what the wallet holds. Its key stays in `localStorage`.

| Setting          | Value                 | Why                                                                                      |
| ---------------- | --------------------- | ---------------------------------------------------------------------------------------- |
| Contact delay    | 60 seconds            | The contract's minimum, so a demo can wait for it. A real wallet would use a day or more |
| Recovery delay   | 1 day                 | Time to notice a recovery, and short enough to try                                       |
| Recovery address | A new key, shown once | See below                                                                                |

**Recovery address.** By default the page makes a recovery key, shows it once for the person's password manager, and keeps it nowhere. If it is not saved, nobody can start a recovery: the failure is safe, but a lost passkey then loses the wallet. The throwaway account was rejected for this role, since its key sits in the browser and could then move the funds. A person can also give an address they already have.

The app shows a recovery in progress and cancels it. It has no page to start one: whoever holds the recovery key calls `start_recovery` and `finish_recovery` ([contract](../soroban/README.md#recovery-and-its-trade-off)), after funding that account.

## Making a payment

| Step                                                          | Module                                                                                               |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Build the contract call                                       | [`calls.ts`](src/wallet/calls.ts)                                                                    |
| Decide the lines the dialog must show, as the contract does   | [`display.ts`](src/wallet/display.ts)                                                                |
| Simulate, set a five-minute expiration, compute the challenge | `prepareCall` in [`authorization.ts`](src/wallet/authorization.ts)                                   |
| Show those lines, then open the browser's dialog              | [`review.ts`](src/ui/review.ts), [`browser.ts`](src/spc/browser.ts)                                  |
| Attach the signature, simulate again and send                 | `submitCall` in [`authorization.ts`](src/wallet/authorization.ts), [`chain.ts`](src/wallet/chain.ts) |

- The call is prepared before the click that opens the dialog, because the browser opens it only right after a click. After one minute it is prepared again.
- A new contact cannot be paid during its last five minutes of delay. The contract would expect the address or the name depending on when the payment lands.
- When testnet does not answer after a payment was sent, the page does not offer to try again: a second approval could pay twice.

## What the browser keeps

`localStorage` holds the wallet's address, the passkey's public half, the throwaway key and the last 20 transactions. Removing the wallet from the browser erases them. Sites published by the same GitHub account share this storage and the passkey's domain, so a real wallet would need its own domain.

## Tests

- `npm test` covers the expected lines, amounts, names, signature encoding and authorization hash. The examples are [shared with the contract](../contracts/dialog-examples.json).
- [`e2e/testnet.mjs`](e2e/testnet.mjs) drives the real pages on testnet with an **automatic** approval: see [docs/testnet.md](../docs/testnet.md#through-the-web-app). It is neither in CI nor in the built site.
