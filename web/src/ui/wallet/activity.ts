/** The transactions sent from this browser, and what became of them. */
import { lookUp } from "../../wallet/chain";
import { settle } from "../../wallet/sent";
import {
  type Activity,
  addActivity,
  saveWallet,
  syncActivity,
} from "../../wallet/store";
import { find } from "../dom";
import { transactionRow, UNSETTLED } from "../transactions";
import type { WalletSession } from "./session";

const OUTCOMES = {
  ...UNSETTLED,
  done: "Done",
  refused: "Refused by the contract",
};

/** Lists the transactions sent from this browser. */
export function renderActivity({ page: { own } }: WalletSession): void {
  find("#activity-section").hidden = !own || own.activity.length === 0;
  find("#activity").replaceChildren(
    ...(own?.activity ?? []).map((sent) =>
      transactionRow(sent, OUTCOMES[sent.result]),
    ),
  );
}

/** Shows the results just found, and says which payments arrived. */
function announce(
  session: WalletSession,
  found: readonly Activity[],
  onArrived: (payment: Activity) => void,
): void {
  if (found.length === 0) return;
  renderActivity(session);
  for (const activity of found) {
    if (activity.result === "done" && activity.payment) onArrived(activity);
  }
}

/**
 * Takes in what other tabs recorded. A result that one of them found is said
 * here too: this page may have told the person that it was still unknown.
 *
 * @param onArrived receives each payment found to have arrived
 * @returns what was unknown on this page until now
 */
export function syncSent(
  session: WalletSession,
  onArrived: (payment: Activity) => void,
): Activity[] {
  const { own } = session.page;
  if (!own) return [];
  const unknown = new Set(
    own.activity
      .filter(({ result }) => result === "unknown")
      .map(({ hash }) => hash),
  );
  syncActivity(own);
  const found = own.activity.filter(
    ({ hash, result }) => unknown.has(hash) && result !== "unknown",
  );
  announce(session, found, onArrived);
  return found;
}

/**
 * Looks up the transactions whose result is unknown.
 *
 * @param onArrived receives each payment found to have arrived
 */
export async function settleActivity(
  session: WalletSession,
  onArrived: (payment: Activity) => void,
): Promise<void> {
  const { own } = session.page;
  // Before the first read, the form does not hold its draft yet, and a payment
  // that arrived could not be removed from it.
  if (!own || !session.state) return;
  syncSent(session, onArrived);
  const settled = await settle(own.activity, lookUp);
  if (settled.length === 0) return;
  syncSent(session, onArrived);
  for (const activity of settled) addActivity(own, activity);
  saveWallet(own);
  announce(session, settled, onArrived);
}
