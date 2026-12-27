/** What the page says of a payment, before and after it is sent. */
import { say } from "../src/ui/dom";
import { explain } from "../src/ui/messages";
import { sayUnconfirmed } from "../src/ui/transactions";
import { WalletError } from "../src/wallet/errors";
import type { Mode } from "./attack";
import { payMessage } from "./controls";
import type { Account } from "./session";

const NAMES = {
  truepane: "Truepane wallet",
  plain: "Ordinary account",
} as const;
const PAGES = {
  healthy: "healthy page",
  "honest-dialog": "hacked page",
  "lying-dialog": "hacked page with a lying dialog",
} as const;

/** Names a payment in the list of results. */
export function resultLabel(account: Account, mode: Mode): string {
  const payment =
    mode === "healthy" ? "5.00 USD to Karim" : "500.00 USD to the stranger";
  return `${NAMES[account]}, ${PAGES[mode]}: ${payment}`;
}

/**
 * Says what the browser is about to show, once a payment is prepared.
 *
 * @param name the name that Truepane's dialog is asked to show, or null when it
 *   is an address
 */
export function readyText(
  account: Account,
  mode: Mode,
  name: string | null,
): string {
  if (account === "plain") {
    return mode === "healthy"
      ? "Ready. The passkey prompt will show no amount and no payee."
      : "Ready. The passkey prompt will show no amount and no payee, so nothing there tells you about the 500 USD. Confirm to see what is paid.";
  }
  const payee = name ?? "Karim's address in two halves, without his name";
  switch (mode) {
    case "healthy":
      return `Ready. The dialog must show 5 USD to ${payee}.`;
    case "honest-dialog":
      return `Ready. The dialog must show 500 USD to ${name ? `${name}, your contact at the stranger's address` : "an address that is not Karim's"}. Cancel it there: if you confirm, the wallet pays.`;
    case "lying-dialog":
      return `Ready. The dialog is asked to show 5 USD to ${payee}. Confirm it to see what the contract does.`;
  }
}

/** Says what a payment that went through means. */
export function paidText(account: Account, mode: Mode): string {
  if (mode === "healthy") {
    return account === "truepane"
      ? "Paid 5.00 USD to Karim. The dialog was asked to show it, and the contract checked it."
      : "Paid 5.00 USD to Karim. Only this page showed it.";
  }
  if (account === "plain") {
    return "The stranger received 500.00 USD. This page said 5.00 USD to Karim, the prompt showed no amount, and the signature was valid.";
  }
  return mode === "honest-dialog"
    ? "The stranger received 500.00 USD. The dialog was asked to show it and was confirmed, so the wallet paid."
    : "The contract accepted a lie. This must never happen: please report it.";
}

/** Says that the prompt was closed, and what it was asked to show. */
export function cancelledText(account: Account, mode: Mode): string {
  const hidden =
    mode === "honest-dialog" && account === "truepane"
      ? " If the dialog opened, it was asked to show the 500 USD that this page hides."
      : "";
  return `The prompt was closed or timed out, or found no passkey. Nothing was sent.${hidden}`;
}

/** Says that the same payment is not asked for again yet. */
export function pendingText(account: Account): string {
  const elsewhere =
    account === "truepane"
      ? " If you sent it from your wallet page, open that page first to check it."
      : "";
  return `The same payment was just sent and may still arrive. Nothing new was sent. Wait a few minutes, then try again.${elsewhere}`;
}

/** Explains why a payment was not made, or not known to be. */
export function sayPaymentFailure(account: Account, error: unknown): void {
  const message = payMessage(account);
  const failure = error instanceof WalletError ? error.failure : null;
  if (failure?.kind !== "already-sent") {
    sayFailure(message, error);
    return;
  }
  const time = new Date(failure.at).toLocaleTimeString();
  const tab =
    account === "truepane"
      ? "another tab, of this demo or of your wallet"
      : "another tab of this demo";
  say(
    message,
    `The same payment was sent at ${time} from ${tab}. Nothing was sent from here. Check its result there before you pay again.`,
    "error",
  );
}

/** Explains why a payment could not be prepared. Nothing was signed yet. */
export function sayPreparationFailure(account: Account, error: unknown): void {
  // Before the prompt, only the stranger's account is sent to testnet.
  const uncertain =
    "Testnet did not confirm the stranger's test account in time. No payment was sent. Wait a minute, then try again: the page opens another account.";
  if (!sayUnconfirmed(payMessage(account), error, uncertain)) {
    sayPaymentFailure(account, error);
  }
}

/** Explains a failure that is not a refusal by the contract on testnet. */
export function sayFailure(message: HTMLElement, error: unknown): void {
  const failure = error instanceof WalletError ? error.failure : null;
  if (
    failure?.kind === "refused" &&
    failure.error.name === "BalanceError" &&
    !failure.hash
  ) {
    say(
      message,
      "This account does not hold enough test USD, so nothing was sent. Refill it below, then try again.",
      "error",
    );
    return;
  }
  if (failure?.kind === "unknown-outcome") {
    say(
      message,
      "The transaction was sent but testnet did not answer in time. Its result is looked up again when you pay or reload this page.",
      "error",
    );
    return;
  }
  const { text, details } = explain(error);
  say(message, text, "error", details);
}
