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
  syncActivity(own);
  const settled = await settle(own.activity, lookUp);
  if (settled.length === 0) return;
  syncActivity(own);
  for (const activity of settled) addActivity(own, activity);
  saveWallet(own);
  renderActivity(session);
  for (const activity of settled) {
    if (activity.result === "done" && activity.payment) onArrived(activity);
  }
}
