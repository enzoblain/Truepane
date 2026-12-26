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
export function renderActivity({
  page: { own },
  awaited,
}: WalletSession): void {
  const activity = own?.activity ?? [];
  find("#activity-section").hidden = activity.length === 0;
  find("#activity").replaceChildren(
    ...activity.map((sent) => transactionRow(sent, OUTCOMES[sent.result])),
  );
  awaited.update(activity);
}

/** Looks up the transactions whose result is unknown, and lists what it finds. */
export async function settleActivity(session: WalletSession): Promise<void> {
  const { own } = session.page;
  if (!own || !session.state) return;
  syncActivity(own);
  // Also what another tab sent and this one has not shown yet.
  session.awaited.update(own.activity);
  const settled = await settle(own.activity, lookUp);
  // Again, or what another tab sent during the lookup would be erased.
  syncActivity(own);
  for (const activity of settled) addActivity(own, activity);
  if (settled.length > 0) saveWallet(own);
  renderActivity(session);
}

/**
 * Says which payments arrived, whichever tab found out.
 *
 * @param sayArrived receives them all at once
 */
export function announceArrived(
  { page: { own }, state, awaited }: WalletSession,
  sayArrived: (payments: readonly Activity[]) => void,
): void {
  // Before the first read, the form does not hold its draft yet, and a payment
  // that arrived could not be removed from it.
  if (!own || !state) return;
  const arrived = awaited.arrived(own.activity);
  if (arrived.length === 0) return;
  sayArrived(arrived);
  for (const payment of arrived) awaited.told(payment);
}
