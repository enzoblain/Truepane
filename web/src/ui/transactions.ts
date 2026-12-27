/** How the pages show the transactions sent from this browser. */
import { WalletError } from "../wallet/errors";
import { explorerUrl } from "../wallet/network";
import type { Activity } from "../wallet/store";
import { create, externalLink, say } from "./dom";

/** What is said of a transaction that no contract accepted or refused. */
export const UNSETTLED = {
  unknown: "Sent, result unknown",
  expired: "Never arrived, nothing moved",
  lost: "Too old to check here, open the transaction",
} as const;

const linkTo = (hash: string) =>
  externalLink(explorerUrl("tx", hash), "View transaction");

/** Ends a message with a link to its transaction. */
export function appendLink(message: HTMLElement, hash: string): void {
  message.append(" ", linkTo(hash));
}

/**
 * Says what to do after a transaction that testnet did not confirm in time.
 *
 * @returns whether this was the failure. If not, nothing is said.
 */
export function sayUnconfirmed(
  message: HTMLElement,
  error: unknown,
  text: string,
): boolean {
  if (
    !(error instanceof WalletError) ||
    error.failure.kind !== "unknown-outcome"
  ) {
    return false;
  }
  say(message, text, "error");
  appendLink(message, error.failure.hash);
  return true;
}

/** One line of a list of transactions, with its outcome in words. */
export function transactionRow(
  { label, hash, at }: Pick<Activity, "label" | "hash" | "at">,
  outcome: string,
): HTMLLIElement {
  return create(
    "li",
    {},
    create(
      "div",
      {},
      create("div", {}, label),
      create(
        "div",
        { className: "hint" },
        `${outcome}, ${new Date(at).toLocaleString()}`,
      ),
    ),
    linkTo(hash),
  );
}
