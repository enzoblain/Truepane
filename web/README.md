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

One passkey prompt, then a [recovery key](#recovering-a-wallet) to save, then about 30 seconds of testnet transactions, listed on the wallet page:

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

**Recovery address.** By default the page makes a recovery key and keeps it nowhere. The person downloads, copies or shows it together with the wallet's address, which is known in advance, and confirms having saved both. Only then is the contract created. If the page is reloaded before that, the key is dropped, and the creation resumes with a new key and a new address: a wallet never names a key that an interruption lost. The throwaway account was rejected for this role, since its key sits in the browser and could then move the funds. A person can also give an address they already have.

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
- **No accidental second payment.** The transaction is saved in the browser just before it is sent, as "Sent, result unknown". After a reload, a closed dialog or a slow network, the page looks its hash up. Until the result is known, it refuses the same payment (same payee, token and amount). It checks this again right before the dialog opens and right before sending, in case another tab paid meanwhile. Once the approval has expired, about five minutes later, a transaction that testnet does not know can no longer arrive, and the payment is offered again. Testnet's RPC forgets transactions after about seven days: for a payment older than that, the page says that it cannot tell, once, then allows it.

- **Drafts.** What was typed comes back after a reload, once the wallet has been read. If its contact or token is gone, the page says so and never picks another one.

## Reading testnet

A question that is slow or fails is asked once more on its own, instead of failing the whole read. After a failed read, the page waits 5, 10, then 20 seconds, and stops at the fourth failure. **Try again** starts over.

Balances, contacts and a recovery in progress are read from the contracts' current state, so they do not depend on the RPC's history of about seven days. The list of transactions comes from the browser: it holds the last 20 sent from there, and the page says that it is not complete.

## Recovering a wallet

**The app cancels a recovery but cannot start or finish one.** That takes the [Stellar CLI](https://developers.stellar.org/docs/tools/cli), the recovery key and the wallet's address. The recovery file holds both.

Without the passkey, nobody can cancel, so the funds arrive after the delay (one day for a wallet made here). `WALLET` is the wallet's address and `DESTINATION` an ordinary account you hold, `G…`.

```bash
# The CLI asks for the key, so it stays out of the shell history. It is then
# saved in clear text in the CLI's folder: remove it at the end.
stellar keys add recovery --secret-key
stellar keys fund recovery --network testnet

# Announce where the funds will go, then wait for the delay.
stellar contract invoke --id WALLET --source-account recovery --network testnet \
  -- start_recovery --to DESTINATION
stellar contract invoke --id WALLET --source-account recovery --network testnet \
  --send=no -- recovery

# Move one token at a time. This one is XLM; `config` lists the others.
stellar contract invoke --id WALLET --source-account recovery --network testnet \
  -- finish_recovery --token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
stellar contract invoke --id WALLET --source-account recovery --network testnet \
  --send=no -- config

stellar keys rm recovery
```

**The test USD** needs one more step, because `DESTINATION` must first accept it. `USD_CONTRACT` is its address in `config`, and `ISSUER` comes from its name, `USD:ISSUER`. The `change-trust` is signed by `DESTINATION`, here the CLI identity `destination`:

```bash
stellar contract invoke --id USD_CONTRACT --source-account recovery --network testnet \
  --send=no -- name
stellar tx new change-trust --line USD:ISSUER --source-account destination --network testnet
stellar contract invoke --id WALLET --source-account recovery --network testnet \
  -- finish_recovery --token USD_CONTRACT
```

Without that trustline, `finish_recovery` fails with error 13 and can be sent again later. **Never send this USD to another Truepane wallet:** each wallet pays only the USD of its own issuer, so it would stay there, unseen and unusable. XLM has no such limit.

These calls were run once on testnet: see [docs/testnet.md](../docs/testnet.md#recovery-from-the-command-line).

## What the browser keeps

`localStorage` holds the wallet's address, the passkey's public half, the throwaway key and the last 20 transactions. Removing the wallet from the browser erases them. Sites published by the same GitHub account share this storage and the passkey's domain, so a real wallet would need its own domain.

## Tests

- `npm test` covers the expected lines, amounts, names, signature encoding, the prepared authorization, the outcomes of a sent transaction, and a creation that resumes. The wallet page also runs in a simulated browser (happy-dom), with testnet and the dialog replaced, to cover second tabs, old payments and drafts. The examples are [shared with the contract](../contracts/dialog-examples.json).
- [`e2e/testnet.mjs`](e2e/testnet.mjs) drives the real pages on testnet with an **automatic** approval: see [docs/testnet.md](../docs/testnet.md#through-the-web-app). It is neither in CI nor in the built site.
