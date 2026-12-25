# Test with the real dialog

Two tests that need a person and a fingerprint. The [roadmap](roadmap.md) calls them T1b, which records what the dialog shows and signs, and T3b, which makes a first real payment on the public site. Together they take about 15 minutes. Everything is on testnet, with tokens that have no value.

Do them in this order, in the same browser and profile: the passkeys stay in that profile.

## Before starting

Keep the results outside the repository until they are checked:

```bash
mkdir -p "$HOME/truepane-test/results"
```

### Browser

Use **one** of these, on a Mac with Touch ID.

- **Chrome or Edge**, version 139 or later: a normal window, neither incognito nor guest. This is what users will have, so prefer it. Open <https://enzoblain.github.io/Truepane/spike/>.
- **Helium 0.23.4.1.** It turns payments off by default. This command starts a separate copy with payments on and its own profile, and leaves the usual one alone:

  ```bash
  open -na Helium --args \
    --user-data-dir="$HOME/truepane-test/helium-profile" \
    --enable-features=SecurePaymentConfirmationBrowser,WebPayments \
    https://enzoblain.github.io/Truepane/spike/
  ```

  Checked on 2026-12-25: with these flags, the browser says that the dialog is available. The dialog itself is untried there. If it does not open, or the passkey cannot be created, use Chrome or Edge.

The page must say **This browser can open the payment dialog.** If it does not, stop and note the message.

**On the wallet and demo pages, confirm within three minutes of opening the dialog.** It may stay open longer, but the approval expires after about five minutes: if so, cancel and start that step again. The fingerprint prompt itself times out after three minutes.

When the browser asks where to save a passkey, choose this device or this browser's profile, not a phone or a security key.

## T1b: what the dialog shows

On the [payment dialog test](https://enzoblain.github.io/Truepane/spike/) page. No money moves.

1. Select **Register passkey** and confirm with your fingerprint.
2. Select the **Open dialog…** button of each payee. **Before confirming**, take a screenshot (`Shift`+`Command`+`4`, then `Space`, then click the window) and compare:

   | Button | Payee row | Payment row | Total |
   |---|---|---|---|
   | Open dialog for the contact | `Karim` | `Truepane wallet`, then `Stellar testnet` | 5 US dollars |
   | Open dialog for the full address | `GC6XUHBK…SG7CWFE`, all 56 characters if they fit | `Truepane wallet`, then `Stellar testnet` | 5 US dollars |
   | Open dialog for the split address | `GC6XUHBK4VZYBESNN74SEWQBZKFU` | `Payee address, second half`, then `2PU7VGI4UHXKTCTSKZ5S4SG7CWFE` | 5 US dollars |

   Look for:
   - a `…`, or a last character that is not the expected one: the line is cut. **For the split address, this decides the payee format**;
   - text that appears only when the mouse is over it;
   - any line that is not in the table, and the order of the lines;
   - whether the icon appears.
3. Confirm with your fingerprint. The page should say **Every check passed.** If a check fails, keep the sample and go on: do not retry until it passes.
4. Answer **How much of the payee could you read in the dialog?** In the notes, write the last characters visible before a cut.
5. Open the contact dialog ten more times and confirm each one. Chromium adds an extra member to about one signature in five, and one of these should have it.
6. Select **Download samples** and move `dialog-samples.json` to `~/truepane-test/results/`, with the screenshots.

The file will be public. It holds the passkey's identifier and public key, the signed texts and signatures, your notes, the browser and system versions, and, if the browser adds them, a key bound to this browser and its signature. It holds no private key.

## T3b: a first real payment

On the [wallet page](https://enzoblain.github.io/Truepane/), in the same window.

1. **Create the wallet.** Select **Create test wallet** and confirm with your fingerprint. Select **Download recovery file**, tick the box, then **Create the wallet with this key**. Wait about 30 seconds. The recovery file holds a private key: never put it in the repository or in the results folder.
2. **Add a contact: the dialog with a zero total.** Under **Contacts**, select **Fill in Karim's test address**, then **Review contact**. Note the lines on the page, then **Open payment dialog**. Before confirming, take a screenshot and check:

   | Row | Expected |
   |---|---|
   | Payee | `Add contact Karim` |
   | Payment | Karim's address, characters 1 to 28, then 29 to 56 |
   | Total | Zero, in `XXX`: note exactly how it is written, for example `XXX 0.00` |

   What matters: does it look like a message, or like a free payment? Is anything missing? Then confirm.
3. **Pay.** Wait one minute, until Karim is **Active**. Select **Fill in 5 USD to Karim**, **Review payment**, then **Open payment dialog**. Take a screenshot: `Karim`, `Truepane wallet`, `Stellar testnet`, 5 US dollars. Confirm. The balance goes from 1,000 to 995 USD.
4. **Lie.** Open the [demo](https://enzoblain.github.io/Truepane/demo/) and choose **Hacked, with a lying dialog**. Select **Pay 5.00 USD to Karim** under **Truepane wallet**, then **Open payment dialog**. Take a screenshot: the dialog should show 5 US dollars to `Karim`, although the page asks for 500 to a stranger. Confirm. The page must say that the contract refused it, with `WrongPayee, 147`.
5. **Honest dialog.** Choose **Hacked**, pay the same way, and take a screenshot: it should show 500 US dollars and the stranger's address in two halves. Then **cancel**: confirming would pay.

For steps 1 to 4, copy the links of **View transaction** into `~/truepane-test/results/transactions.txt`, with one word each: wallet, contact, payment, lie. Add the browser's name and full version, from its About page, and the macOS version.

## After the tests

Look at each screenshot first: no name, account, notification or other window should be visible.

| What | Where it goes | Task |
|---|---|---|
| `dialog-samples.json` | `contracts/dialog-samples.json`, and the answers in [the result table](dialog-spike.md#result) | T1b |
| Screenshots of the dialog | `docs/images/`, under 5 MB each | T1b |
| Links of `transactions.txt` | A new series in [testnet.md](testnet.md), marked as approved by a person | T3b |

Then update every place that says it has not been done:

- [README.md](../README.md): the sentence above the evidence table, the first two points of **Not done or simulated**, and the **Tested here** column of **Browser support**;
- [submission.md](submission.md): **What is not done or simulated**;
- [dialog-spike.md](dialog-spike.md): the table at the top, and **Payee format**, which stops being provisional;
- [testnet.md](testnet.md): "none approved by a person", "None shows what the dialog displays" and "has not been tried yet";
- [roadmap.md](roadmap.md): rows T1b and T3b.

If 28 characters are cut, payments must go to contacts only: see the fallback in [dialog-spike.md](dialog-spike.md#messages-that-pay-nothing-provisional).

To remove everything:

1. On the wallet page, select **Remove wallet from this browser**.
2. Delete the recovery file from the downloads folder: it holds a private key.
3. In Chrome or Edge, delete the site's data for `enzoblain.github.io` in the browser's settings: the first step does not remove the samples and notes of the dialog test. It also clears what other sites at this address stored.
4. Delete the passkeys for `enzoblain.github.io` in the browser's password manager.
5. Delete `~/truepane-test`, which holds the Helium profile.
