/** The payments of the demo, and what became of them. */
import { find } from "../src/ui/dom";
import { transactionRow, UNSETTLED } from "../src/ui/transactions";
import { lookUp } from "../src/wallet/chain";
import { WalletError } from "../src/wallet/errors";
import { settle } from "../src/wallet/sent";
import { addActivity, saveWallet, syncActivity } from "../src/wallet/store";
import type { DemoSession } from "./session";
import { addResult, type Result, saveDemo, syncResults } from "./store";

const OUTCOMES = {
  ...UNSETTLED,
  done: "Paid",
  refused: "Refused, for a reason not read here",
};

/** Lists the payments of the demo. */
export function renderResults({ demo: { results } }: DemoSession): void {
  find("#results-section").hidden = results.length === 0;
  find("#results").replaceChildren(
    ...results.map((sent) =>
      transactionRow(
        sent,
        sent.refusal
          ? `Refused by the contract: ${sent.refusal}`
          : OUTCOMES[sent.result],
      ),
    ),
  );
}

/** Looks up the payments whose result this browser never read. */
export async function settleResults(session: DemoSession): Promise<void> {
  const { own, demo } = session;
  syncResults(own, demo);
  const settled = await settle(demo.results, lookUp);
  syncResults(own, demo);
  for (const result of settled) addResult(demo, result as Result);
  // Not saved, a result is only looked up again next time.
  saveDemo(own, demo);
  renderResults(session);
}

/**
 * Keeps a result here, and in the wallet's own list for its payments.
 *
 * @throws WalletError when the browser cannot store it
 */
export function recordResult(session: DemoSession, result: Result): void {
  const { own, demo } = session;
  syncResults(own, demo);
  addResult(demo, result);
  renderResults(session);
  session.save();
  if (result.account === "truepane") {
    const { account: _, refusal: __, ...activity } = result;
    syncActivity(own);
    addActivity(own, { ...activity, label: `Demo: ${activity.label}` });
    const problem = saveWallet(own);
    if (problem) throw new WalletError({ kind: problem });
  }
}

/** Forgets a payment that the network did not take. */
export function forgetResult(session: DemoSession, hash: string): void {
  const { own, demo } = session;
  syncResults(own, demo);
  demo.results = demo.results.filter((result) => result.hash !== hash);
  saveDemo(own, demo);
  syncActivity(own);
  own.activity = own.activity.filter((sent) => sent.hash !== hash);
  saveWallet(own);
  renderResults(session);
}
