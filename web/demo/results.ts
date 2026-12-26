/** The payments of the demo, and what became of them. */
import { find } from "../src/ui/dom";
import { transactionRow, UNSETTLED } from "../src/ui/transactions";
import { lookUp } from "../src/wallet/chain";
import { WalletError } from "../src/wallet/errors";
import { refuseTwinIn, settle } from "../src/wallet/sent";
import {
  type Activity,
  addActivity,
  saveWallet,
  syncActivity,
} from "../src/wallet/store";
import type { Account, DemoSession } from "./session";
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

/**
 * Gives the results known here to the wallet's copies. One left unknown would
 * stop the same payment once the demo's own entry is gone from its list.
 */
function settleCopies({ own, demo }: DemoSession): void {
  syncActivity(own);
  const known = new Map(demo.results.map(({ hash, result }) => [hash, result]));
  const stale = own.activity.filter(
    ({ hash, result }) =>
      result === "unknown" && (known.get(hash) ?? "unknown") !== "unknown",
  );
  if (stale.length === 0) return;
  for (const sent of stale) {
    addActivity(own, { ...sent, result: known.get(sent.hash) ?? sent.result });
  }
  // Not saved, a copy is only settled again next time.
  saveWallet(own);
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
  settleCopies(session);
  renderResults(session);
}

/**
 * Reads again what this browser sent from an account, in any tab. The wallet
 * page keeps its own payments in the wallet's list, next to a copy of the
 * demo's.
 */
export function sentFrom(
  { own, demo }: DemoSession,
  account: Account,
): Activity[] {
  syncResults(own, demo);
  const mine = demo.results.filter((result) => result.account === account);
  if (account === "plain") return mine;
  syncActivity(own);
  return [...mine, ...own.activity];
}

/**
 * Refuses a payment that another tab sent since it was prepared here.
 *
 * @param since browser time when its preparation started, in milliseconds
 * @throws WalletError when the same payment may still arrive, or did
 */
export function refuseSentElsewhere(
  session: DemoSession,
  account: Account,
  payment: string | undefined,
  since: number,
): void {
  const sent = sentFrom(session, account);
  renderResults(session);
  refuseTwinIn(sent, payment, since);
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
