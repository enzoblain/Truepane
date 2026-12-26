/**
 * The last page step before the browser's dialog: it lists the lines to expect
 * there, opens it, then sends what was approved.
 */
import type { Keypair } from "@stellar/stellar-sdk/base";
import { openDialog } from "../spc/browser";
import {
  isFresh,
  type PreparedCall,
  prepareCall,
  submitCall,
} from "../wallet/authorization";
import type { OwnerCall } from "../wallet/calls";
import { readWallet, type WalletState } from "../wallet/chain";
import type { DialogLines } from "../wallet/display";
import { WalletError, wasNotTaken } from "../wallet/errors";
import { whileNoOtherTabPays } from "../wallet/payment-lock";
import { aboutToSend } from "../wallet/sent";
import type { Activity } from "../wallet/store";
import { create, find, say, whileBusy } from "./dom";
import { explain, wasCancelled } from "./messages";
import { appendLink } from "./transactions";

/** One approval to ask for. */
export interface Approval {
  walletId: string;
  title: string;
  /** Said once it is done, such as "Paid 5.00 USD to Karim." */
  success: string;
  /** Short label for the list of transactions. */
  label: string;
  payer: Keypair;
  credentialId: string;
  /** Builds the call from the wallet as it is now. */
  call: (wallet: WalletState) => OwnerCall;
  /** Throws when another tab sent the same call since the review started. */
  refuseTwin: () => void;
  /** Throws the reason why the call would be asked for too early. */
  check?: (wallet: WalletState) => void;
  /**
   * Records the transaction: once before it is sent, with an unknown result,
   * then with its result. Throws when the browser cannot store it.
   */
  record: (activity: Activity) => void;
  /** Forgets a transaction that the network did not take. */
  forget: (hash: string) => void;
}

const dialog = find<HTMLDialogElement>("#review");
const lines = find("#review-lines");
const message = find("#review-message");
const confirmButton = find<HTMLButtonElement>("#review-confirm");
const closeButton = find<HTMLButtonElement>("#review-close");
const OPEN = "Open payment dialog";
const CHECK = "Check again";

let approval: Approval | null = null;
let prepared: PreparedCall | null = null;

const isBusy = () => confirmButton.getAttribute("aria-busy") === "true";

/** Whether the lines hold an address that the person must recognize. */
const showsNewAddress = ({ call, lines }: PreparedCall) =>
  call.kind === "add-contact" ||
  (call.kind === "pay" &&
    call.to === lines.payeeName + lines.instrument.details);

/** Lists the lines in the order of the browser's dialog. */
function showLines(ready: PreparedCall): void {
  const { payeeName, instrument, total }: DialogLines = ready.lines;
  const row = (term: string, ...values: string[]) => [
    create("dt", {}, term),
    create("dd", {}, ...values.map((value) => create("div", {}, value))),
  ];
  lines.replaceChildren(
    ...row("Payee", payeeName),
    ...row("Payment method", instrument.displayName, instrument.details),
    ...row("Total", `${total.currency} ${total.value}`),
  );
  // The dialog cannot help here: a hacked page could give the thief's address,
  // and the dialog would show it faithfully.
  find("#review-address-hint").textContent = showsNewAddress(ready)
    ? "Compare the address with one you got from the payee outside this page."
    : "";
  find("#review-total-hint").textContent =
    total.currency === "XXX"
      ? "XXX means no currency: this approval moves no money."
      : "The browser may write the amount its own way, such as $5.00.";
}

async function prepare(next: Approval): Promise<PreparedCall> {
  const { walletId, call, check } = next;
  next.refuseTwin();
  const wallet = await readWallet(walletId);
  check?.(wallet);
  return prepareCall(wallet, call(wallet));
}

/**
 * Prepares an approval, then shows what the browser's dialog must say.
 *
 * @throws WalletError when the contract would refuse the call.
 */
export async function review(next: Approval): Promise<void> {
  prepared = await prepare(next);
  approval = next;
  find("#review-title").textContent = next.title;
  find("#review-intro").hidden = false;
  showLines(prepared);
  say(message, "");
  confirmButton.hidden = false;
  confirmButton.textContent = OPEN;
  closeButton.textContent = "Cancel";
  dialog.showModal();
  closeButton.focus();
}

/** Prepares again, since an approval lives only about five minutes. */
async function refresh(current: Approval): Promise<void> {
  await whileBusy(confirmButton, "Checking…", async () => {
    try {
      prepared = await prepare(current);
      showLines(prepared);
      confirmButton.textContent = OPEN;
      say(
        message,
        "Checked again just now. Read the lines, then open the dialog.",
      );
    } catch (error) {
      prepared = null;
      confirmButton.textContent = CHECK;
      const { text, details } = explain(error);
      say(message, text, "error", details);
    }
  });
}

async function approve(current: Approval, call: PreparedCall): Promise<void> {
  await whileBusy(confirmButton, "Waiting for the browser…", async () => {
    let sent: Activity | null = null;
    const conclude = (result: Activity["result"]) => {
      if (sent) current.record({ ...sent, result });
    };
    const askAndSend = async () => {
      current.refuseTwin();
      const { assertion } = await openDialog(
        call.requested,
        current.credentialId,
      );
      confirmButton.textContent = "Sending…";
      say(message, "Approved. Sending it to testnet, about five seconds…");
      return submitCall(call, assertion, current.payer, (hash) => {
        const activity = aboutToSend(current.label, hash, call);
        current.record(activity);
        sent = activity;
      });
    };
    say(message, "");
    try {
      // Only payments wait for each other: a dialog left open in another tab
      // must not stop someone from cancelling a recovery.
      const hash = await (call.call.kind === "pay"
        ? whileNoOtherTabPays(current.walletId, askAndSend)
        : askAndSend());
      say(message, current.success, "success");
      appendLink(message, hash);
      conclude("done");
      find("#review-intro").hidden = true;
      confirmButton.hidden = true;
      closeButton.textContent = "Close";
      closeButton.focus();
    } catch (error) {
      if (wasCancelled(error)) {
        confirmButton.textContent = OPEN;
        say(
          message,
          "The dialog was closed or timed out, or found no passkey for this wallet. Nothing was sent.",
          "error",
        );
        return;
      }
      prepared = null;
      confirmButton.textContent = CHECK;
      const { text, details } = explain(error);
      say(message, text, "error", details);
      if (!sent) return;
      const { hash } = sent as Activity;
      if (wasNotTaken(error)) {
        current.forget(hash);
        return;
      }
      const known =
        error instanceof WalletError &&
        error.failure.kind !== "unknown-outcome";
      appendLink(message, hash);
      if (known) conclude("refused");
      // Another approval could pay twice, so this one must be looked up first.
      confirmButton.hidden = !known;
      closeButton.textContent = "Close";
      if (!known) closeButton.focus();
    }
  });
}

confirmButton.addEventListener("click", () => {
  if (!approval || isBusy()) return;
  // The browser opens its dialog only right after a click, so a new
  // preparation needs another one.
  if (prepared && isFresh(prepared)) approve(approval, prepared);
  else refresh(approval);
});
closeButton.addEventListener("click", () => {
  if (!isBusy()) dialog.close();
});
// Chrome lets a second Escape through `cancel`, so the key is stopped as well.
dialog.addEventListener("cancel", (event) => {
  if (isBusy()) event.preventDefault();
});
dialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && isBusy()) event.preventDefault();
});
