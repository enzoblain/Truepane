# Test with the real dialog

**Done once, on 2026-12-27**, in Chrome on a Mac: [what was seen](dialog-spike.md#result), [the transactions](testnet.md#by-a-person). Follow it again for another browser or system, or for the steps left: Karim added then paid as a contact, and the dialog that removes a contact.

Two tests that need a person and a fingerprint. The [roadmap](roadmap.md) calls them T1b, which records what the dialog shows and signs, and T3b, which makes a first real payment on the public site. Together they take about 15 minutes. Everything is on testnet, with tokens that have no value.

Do them in this order, in the same browser and profile: the passkeys stay in that profile.

**The question that matters most: can a person read a whole address in the dialog?** The contract asks for an address in two halves of 28 characters, in two places: a payment to an unknown address, and **a contact being added**. Look at both, then see [what to do in each case](#what-to-do-with-what-you-saw).

## Before starting

Keep the results outside the repository until they are checked. This opens a file for your notes:

```bash
mkdir -p "$HOME/truepane-test/results"
touch "$HOME/truepane-test/results/notes.txt"
open -e "$HOME/truepane-test/results/notes.txt"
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

**On the wallet and demo pages, confirm within three minutes of opening the dialog.** It may stay open longer, but the approval expires after about five minutes: if so, cancel and start that step again. If you confirmed too late, the page says that testnet would refuse this and that nothing was sent: select **Check again**. And if more than a minute passes between the review and **Open payment dialog**, the first click only checks again: select it a second time to open the dialog. The fingerprint prompt itself times out after three minutes.

When the browser asks where to save a passkey, choose this device or this browser's profile, not a phone, a security key, iCloud Keychain or Google Password Manager. On macOS, [Chrome's payment dialog](https://developer.chrome.com/docs/payments/secure-payment-confirmation) only uses the profile's passkeys.

## T1b: what the dialog shows

On the [payment dialog test](https://enzoblain.github.io/Truepane/spike/) page. No money moves.

1. Select **Register passkey** and confirm with your fingerprint.
2. Select the **Open dialog for…** button of each payee. **Before confirming**, take a screenshot (`Shift`+`Command`+`4`, then `Space`, then click the window) and compare:

   | Button | Payee row | Payment row | Total |
   |---|---|---|---|
   | Open dialog for the contact | `Karim` | `Truepane wallet`, then `Stellar testnet` | 5 US dollars |
   | Open dialog for the full address | `GC6XUHBK…SG7CWFE`, all 56 characters if they fit | `Truepane wallet`, then `Stellar testnet` | 5 US dollars |
   | Open dialog for the split address | `GC6XUHBK4VZYBESNN74SEWQBZKFU` | `Payee address, second half`, then `2PU7VGI4UHXKTCTSKZ5S4SG7CWFE` | 5 US dollars |

   **For the split address, check each half on its own:** the first must end with `ZKFU`, the second with `CWFE`. A `…`, or another last character, means that the half is **cut**. So does text that appears only when the mouse is over it.

   Also look for:
   - the room left after each half. Letters have different widths, so a half that barely fits here could be cut for another address;
   - any line that is not in the table, and the order of the lines;
   - whether the icon appears.
3. Confirm with your fingerprint. The page should say **Every check passed.** If a check fails, keep the sample and go on: do not retry until it passes.
4. Under each payee, answer **How much of the payee could you read in the dialog?** For the split address, **Every character** means both halves. In the page's notes, write the last characters visible before a cut.
5. Open the contact dialog five more times and confirm each one. Chromium adds an extra member to about one signature in five, so one of the eight will probably have it. If none does, go on.
6. Select **Download samples** and move `dialog-samples.json` to `~/truepane-test/results/`, with the screenshots.

The file will be public. It holds the passkey's identifier and public key, the signed texts and signatures, your notes, the browser and system versions, and, if the browser adds them, a key bound to this browser and its signature. It holds no private key.

## T3b: a first real payment

On the [wallet page](https://enzoblain.github.io/Truepane/), in the same window.

1. **Create the wallet.** Select **Create test wallet** and confirm with your fingerprint. Select **Download recovery file**, tick the box, then **Create the wallet with this key**. Wait about 30 seconds. The recovery file holds a private key: never put it in the repository or in the results folder.
2. **Add a contact: the address again, and a zero total.** Under **Contacts**, select **Fill in Karim's test address**, then **Review contact**. The page lists the lines to expect: note the last four characters of the two under **Payment method**, then select **Open payment dialog**. Before confirming, take a screenshot and check:

   | Row | Expected |
   |---|---|
   | Payee | `Add contact Karim` |
   | Payment | Karim's address, characters 1 to 28, then 29 to 56. **Each half complete, or cut?** |
   | Total | Zero, in `XXX`: note exactly how it is written, for example `XXX 0.00` |

   Write in `notes.txt`: first half complete or cut, second half complete or cut, and the last characters visible. Does it look like a message, or like a free payment? Then confirm, and select **Close**.
3. **Try the longest name, added then removed.** No need to wait for Karim's one-minute delay. Two dialogs, one fingerprint:
   - **Add it.** Type `Maximilian Weber` under **Name**: 16 characters, the most the contract accepts. As the address, paste the test page's `GC6XUHBK4VZYBESNN74SEWQBZKFU2PU7VGI4UHXKTCTSKZ5S4SG7CWFE`. Select **Review contact**, then **Open payment dialog**. The first line should be `Add contact Maximilian Weber`, 28 characters: note whether it is complete or cut, and check the two halves again. Take a screenshot, confirm, and select **Close**. The next dialog needs this contact to exist.
   - **Open its removal, then cancel.** Under **Contacts**, select **Remove** next to `Maximilian Weber`, even if it is still pending, then **Open payment dialog**. The first line should be `Remove contact Maximilian Weber`, 31 characters: the longest first line by number of characters, not the widest, since letters have different widths. It shows whether this name fits, and nothing about other names. Note whether it is complete or cut, the last letter visible, and the room left after it: the screenshots are what allows the width available to be measured. Take a screenshot, then **cancel** in the dialog and on the page. The page says that nothing was sent. The contact stays, which changes nothing below: never pay it, since nobody uses this address.
4. **Pay.** Wait until Karim is **Active**. Select **Fill in 5 USD to Karim**, **Review payment**, then **Open payment dialog**. Take a screenshot: `Karim`, `Truepane wallet`, `Stellar testnet`, 5 US dollars. Confirm. The balance goes from 1,000 to 995 USD.
5. **Lie.** Open the [demo](https://enzoblain.github.io/Truepane/demo/) and choose **Hacked, with a lying dialog**. Select **Pay 5.00 USD to Karim** under **Truepane wallet**, then **Open payment dialog**. Take a screenshot: the dialog should show 5 US dollars to `Karim`, although the page asks for 500 to a stranger. Confirm. The page must say that the contract refused it, with `WrongPayee, 147`.
6. **Honest dialog.** Choose **Hacked**, pay the same way, and take a screenshot: it should show 500 US dollars and the stranger's address in two halves. Compare their last characters with **Truepane's payment dialog is asked to show**, on the page. Then **cancel**: confirming would pay.

Copy the **View transaction** links into `notes.txt`, with one word each: wallet, contact (the one for Karim), payment, lie. They are all on the wallet page, under **Transactions from this browser**; the one for the wallet is `Create the wallet contract`. Add the browser's name and full version, from its About page, and the macOS version.

## What to do with what you saw

The contract alone decides these lines, in [`display.rs`](../soroban/wallet/src/display.rs), and refuses any other. Changing the page is not enough to show an address differently.

| What you saw | What to do |
|---|---|
| Both halves complete with room left, for the split address **and** for the contact | Nothing to change: the format becomes final |
| A half barely fits | Count it as uncertain, and say so in the README's limits: another address could be cut |
| A half cut for the split address, but complete for the contact | The app can offer payments to contacts only. The contract would still accept an unknown address, so a hacked page could ask for one: anyone who sees a cut address must cancel |
| **A half cut when a contact is added** | Paying contacts only does **not** solve it, since adding one relies on the same two halves. It takes a contract change: another layout, new code on testnet, and every proof made again. Finish the test, then decide. Without that change, the README and the submission must say that a new address cannot be fully checked in the dialog |
| `Add contact Maximilian Weber` cut | Write down the last letter visible, and measure the width of the line on the screenshot. The app can refuse names that are too wide, but only a contract change can enforce it. No number of letters is safe, since wide letters take more room. In this message, two names that differ only after the cut would look the same |
| Only `Remove contact Maximilian Weber` cut | Write down the last letter visible, and say so in the README's limits. It is less serious: a removal moves no money, and the two halves below still give the address. As above, no number of letters is safe, and only a contract change can enforce a limit |
| Both lines with `Maximilian Weber` complete | This name fits. It does not prove that every 16-letter name does: compare the room left on the screenshots with the width of a name in wide letters before saying so |
| The full address complete on one line | Nothing to change: the two halves work too, and one line would take a contract change |

## After the tests

Look at each screenshot first: no name, account, notification or other window should be visible.

| What | Where it goes | Task |
|---|---|---|
| `dialog-samples.json` | `contracts/dialog-samples.json`, and the answers in [the result table](dialog-spike.md#result) | T1b |
| Screenshots of the dialog | `docs/images/`, under 5 MB each | T1b |
| What `notes.txt` says of the halves, the two lines with the long name and the zero total | [The result table](dialog-spike.md#result) | T1b, T3b |
| Links in `notes.txt` | A new series in [testnet.md](testnet.md), marked as approved by a person | T3b |

Then update every place that says it has not been done:

- [README.md](../README.md): every sentence that says nobody has used the dialog or the public site. They are in **What this does not prove**, **Try it**, above the evidence table, in the first three points of **Not done or simulated**, in the **Tested here** column of **Browser support**, and in **For wallet teams**;
- [submission.md](submission.md): the paragraph above the links, and **What is not done or simulated**;
- [dialog-spike.md](dialog-spike.md): the table at the top and the sentence below it, "not yet observed", and **Payee format**, which stops being provisional;
- [testnet.md](testnet.md): "none approved by a person", "None shows what the dialog displays" and "no person has done it yet";
- [roadmap.md](roadmap.md): rows T1b and T3b.

To remove everything:

1. On the wallet page, select **Remove wallet from this browser**, then **Remove wallet**.
2. Delete the recovery file from the downloads folder: it holds a private key.
3. In Chrome or Edge, delete the site's data for `enzoblain.github.io` in the browser's settings: the first step does not remove the samples and notes of the dialog test. It also clears what other sites at this address stored.
4. Delete the passkeys for `enzoblain.github.io` in the browser's settings: one is named `Dialog test`, the other `Test wallet` with its date.
5. Once the results are in the repository, delete `~/truepane-test`, which also holds the Helium profile.
