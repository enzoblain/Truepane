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
import { type Ending, type SendGuards, sendOnce } from "../wallet/send-once";
import { create, find, isBusy, say, whileBusy } from "./dom";
import { explain, wasCancelled } from "./messages";
import { appendLink } from "./transactions";

/** One approval to ask for, with what keeps it from being sent twice. */
export interface Approval extends SendGuards {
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
  /** Throws the reason why the call would be asked for too early. */
  check?: (wallet: WalletState) => void;
  /** Runs once the review is closed. */
  onClosed?: () => void;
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
  next.refuseReplaced();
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
    say(message, "");
    const ending = await sendOnce(current.label, call, {
      ...current,
      payingFrom: call.call.kind === "pay" ? current.walletId : null,
      sign: () => openDialog(call.requested, current.credentialId),
      send: ({ assertion }, beforeSend) => {
        confirmButton.textContent = "Sending…";
        say(message, "Approved. Sending it to testnet, about five seconds…");
        return submitCall(call, assertion, current.payer, beforeSend);
      },
    });
    if (ending.outcome === "done") {
      say(message, current.success, "success");
      appendLink(message, ending.hash);
      find("#review-intro").hidden = true;
      confirmButton.hidden = true;
      closeButton.textContent = "Close";
      closeButton.focus();
      return;
    }
    sayFailure(ending);
  });
}

/** Says why it was not approved, and offers what is safe to do next. */
function sayFailure(ending: Exclude<Ending, { outcome: "done" }>): void {
  if (wasCancelled(ending.error)) {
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
  const { text, details } = explain(ending.error);
  say(message, text, "error", details);
  if (ending.outcome === "unsent") return;
  appendLink(message, ending.hash);
  closeButton.textContent = "Close";
  // Another approval could pay twice, so this one must be looked up first.
  const unknown = ending.outcome === "unknown";
  confirmButton.hidden = unknown;
  if (unknown) closeButton.focus();
}

confirmButton.addEventListener("click", () => {
  if (!approval || isBusy(confirmButton)) return;
  // The browser opens its dialog only right after a click, so a new
  // preparation needs another one.
  if (prepared && isFresh(prepared)) approve(approval, prepared);
  else refresh(approval);
});
closeButton.addEventListener("click", () => {
  if (!isBusy(confirmButton)) dialog.close();
});
// The browser has already tried to give the focus back.
dialog.addEventListener("close", () => approval?.onClosed?.());
// Chrome lets a second Escape through `cancel`, so the key is stopped as well.
dialog.addEventListener("cancel", (event) => {
  if (isBusy(confirmButton)) event.preventDefault();
});
dialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && isBusy(confirmButton)) event.preventDefault();
});
