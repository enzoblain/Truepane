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
| `/demo/`      | [Hacked-page demo](#hacked-page-demo)                    |
| `/spike/`     | [Payment dialog test](../docs/dialog-spike.md)           |

Creating and paying need Secure Payment Confirmation: Chrome or Edge on macOS, Windows or Android.

The start page is long, so [`index.html`](index.html) includes one file for each screen and dialog, next to the script that runs it. [`html-includes.ts`](html-includes.ts) puts them together for the dev server, the build and the tests.

## Creating a wallet

One passkey prompt, then a [recovery key](#recovering-a-wallet) to save, then about 30 seconds of testnet transactions, listed on the wallet page:

1. The browser makes a **throwaway account**, funded by Friendbot. It pays every fee and issues the test USD.
2. It opens an account for Karim, the example payee, which accepts that USD. Karim's key is then forgotten.
3. It creates the USD token contract, then the wallet from code already installed on testnet ([`network.mjs`](src/shared/network.mjs)).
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

| Step                                                          | Module                                                                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Build the contract call                                       | [`calls.ts`](src/wallet/calls.ts)                                                                                  |
| Decide the lines to ask the dialog for, as the contract does  | [`display.ts`](src/wallet/display.ts)                                                                              |
| Simulate, set a five-minute expiration, compute the challenge | `prepareCall` in [`authorization.ts`](src/wallet/authorization.ts)                                                 |
| Show those lines, then open the browser's dialog              | [`review.ts`](src/ui/review.ts), [`browser.ts`](src/spc/browser.ts)                                                |
| Attach the signature, simulate again and send                 | `submitCall` in [`authorization.ts`](src/wallet/authorization.ts), [`transactions.ts`](src/wallet/transactions.ts) |

The rules that the [replay script](../scripts/README.md) needs too are in [`src/shared/`](src/shared/): the dialog's lines and text, the values that the contracts read, the building of a transaction, the contract's errors, the public key of a passkey, the low `s` of a signature and the testnet settings. These modules are plain JavaScript, type-checked through their comments, and import no package at run time: the script loads them from a clean clone without installing the web app. When one needs the Stellar SDK, its caller passes the classes.

- The call is prepared before the click that opens the dialog, because the browser opens it only right after a click. After one minute it is prepared again.
- A new contact cannot be paid during its last five minutes of delay. The contract would expect the address or the name depending on when the payment lands.
- **No accidental second payment.** The transaction is saved in the browser just before it is sent, as "Sent, result unknown". After a reload, a closed dialog or a slow network, the page looks its hash up. Until the result is known, it refuses the same payment (same payee, token and amount). A tab that knew a payment as unknown also announces its arrival, once and even after a reload, when another tab or the demo found it. A new tab only lists it as done. The page checks again for the same payment right before the dialog opens and right before sending, in case another tab paid meanwhile. The demo sends through the same steps, in the same order ([`send-once.ts`](src/wallet/send-once.ts)). Two tabs could still check at the same instant, so only one at a time may open the dialog and send ([`payment-lock.ts`](src/wallet/payment-lock.ts)): the browser keeps this lock for each account and frees it when the payment ends or the tab is closed. A browser without locks keeps the checks alone. Once the approval has expired, about five minutes later, a transaction that testnet does not know can no longer arrive, and the payment is offered again. Testnet's RPC forgets transactions after about seven days: for a payment older than that, the page says that it cannot tell, once, then allows it.

- **Two tabs, one creation.** Once another tab chose the recovery, ran a step or finished the wallet, a tab left on the same creation stops at its next save and asks for a reload, which opens the wallet as the browser stores it.
- **Drafts.** What was typed comes back after a reload, once the wallet has been read. If its contact or token is gone, the page says so and never picks another one.

## Hacked-page demo

`/demo/` attacks the wallet of this browser and an [ordinary passkey account](../soroban/README.md#ordinary-account), with the same test USD and the same transaction. The page always says "5.00 USD to Karim".

| Choice                      | Transaction           | Truepane's dialog is asked to show | Truepane                                               | Ordinary account                                   |
| --------------------------- | --------------------- | ---------------------------------- | ------------------------------------------------------ | -------------------------------------------------- |
| Hacked, with a lying dialog | 500 USD to a stranger | 5 USD to Karim, see below          | **Refused by the contract**, with a failed transaction | Pays, and its prompt showed no amount and no payee |
| Hacked                      | 500 USD to a stranger | 500 USD to the stranger's address  | Pays **only if the user confirms that in the dialog**  | Pays, and its prompt showed no amount and no payee |
| Healthy, the default        | 5 USD to Karim        | 5 USD to Karim, see below          | Pays                                                   | Pays                                               |

- **The clearest path:** create a wallet, add Karim as a contact, wait one minute, open the demo, choose the lying dialog, pay. Without the contact, the attack is refused all the same, but the dialog is asked to show Karim's address in two halves instead of his name; the page says so next to the button. The ordinary account is only needed for the comparison, and can be created later from its own panel. The first attack opens the stranger's account.
- **Without a wallet or the payment dialog,** the demo shows a [recorded run](../docs/testnet.md#hacked-page-demo), labelled with its date, its automatic approval and its local origin. It is fixed text with links to both transactions, not a simulation. The start page links to the refused one.
- **What is proven:** the contract refuses a payment that differs from the text the dialog was asked to show. **What is not:** that the user reads the dialog. Someone who confirms 500 USD to a stranger really pays it.
- **Off by default.** The page opens healthy each time, even after a reload. Only a choice made there turns an attack on, and a banner stays on screen until the page is restored.
- **Separate from the wallet.** The attack lives in [`demo/`](demo/), which no file of the wallet imports: [`isolation.test.ts`](demo/isolation.test.ts) follows every import to check it. The wallet's own path always takes the dialog's lines from the call, and sends nothing that the simulation refuses.
- **The failed transaction.** The lie already fails in simulation, where an honest page stops. [`force.ts`](demo/force.ts) sends it anyway, to leave a proof on chain. The page calls it a proof only when the lying mode gets `WrongPayee` (147), the one refusal this lie can get, and says how to find that code in the explorer. Any other is shown as an unexpected failure. The code alone is not enough: an honest payment can get it too, for example when a contact changes after the page prepared it.
- **The ordinary account** needs a second passkey, a normal one that cannot open the payment dialog. The page says so before asking. The throwaway account that pays the wallet's fees brings both sides to 1,000 USD. It also opens the stranger's account, whose key is not kept.
- **Two tabs, one payment.** Like the wallet, the demo refuses a payment that another tab sent since it was prepared here, or that may still arrive. It makes the same two checks and takes the same lock, one for each account. For Truepane it also looks at the payments of the wallet page, which is the page that finds out whether those arrived.
- Balances come from the contracts' current state, and the list of results from `localStorage`, so neither needs the RPC's seven days of history.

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

`localStorage` holds the wallet's address, the passkey's public half, the throwaway key and the last 20 transactions. The demo adds its own accounts, passkey and results. Before each write, a tab checks that the browser still stores its wallet, so an old tab never replaces or removes a newer one. Removing the wallet from the browser erases them. `sessionStorage` holds what belongs to one tab: the drafts, and the hashes of the payments whose arrival it must still announce. Sites published by the same GitHub account share this storage and the passkey's domain, so a real wallet would need its own domain.

## Tests

- `npm test` covers the expected lines, amounts, names, signature encoding, the prepared authorization, the outcomes of a sent transaction, and a creation that resumes. The start and wallet pages also run in a simulated browser (happy-dom), with testnet and the dialog replaced, to cover each screen, its errors and its reloads. Creation and payments are also tested for double clicks and second tabs, and payments for old ones whose result is unknown. The browser prompts are tested up to the options they receive. The examples of [texts](../contracts/dialog-examples.json) and [contact names](../contracts/name-examples.json) are shared with the contract, and the authorizations [with the replay script](../contracts/authorization-examples.json).
- The demo page is tested the same way, together with its isolation from the wallet and the creation of the ordinary account. So is the payment dialog test page.
- [`e2e/testnet.mjs`](e2e/testnet.mjs) drives the pages on testnet, the demo included, with an **automatic** approval: a local copy, or the page whose address follows the browser's path. See [docs/testnet.md](../docs/testnet.md#through-the-web-app). It is neither in CI nor in the built site.
