/** Tries the cases on one wallet. */
import { approve, outcomeOf, refuse } from "./approval.mjs";
import { ACCEPTED, REPLAY } from "./cases.mjs";
import { Refusal } from "./errors.mjs";
import { report } from "./report.mjs";

/**
 * Where the cases run.
 * @typedef {object} Stage
 * @property {string} wallet
 * @property {{ privateKey: import("node:crypto").KeyObject }} owner
 * @property {() => import("./payer.mjs").Payer} nextPayer gives an account that
 *   no other case uses, since each sends one transaction at a time
 * @property {import("@stellar/stellar-sdk/xdr").LedgerKey[]} checkKeys what the
 *   wallet's check reads
 * @property {Promise<void>} contactActive settles once the contact has a name
 */

/**
 * Runs one case and prints it.
 *
 * @param {import("./cases.mjs").Case} item
 * @param {Stage} stage
 * @returns {Promise<boolean[]>} for the case, and for its replay if it has one,
 *   whether it behaved as expected
 */
async function runCase(item, stage) {
  const { wallet, owner, nextPayer, checkKeys } = stage;
  if (item.when === "contact active") await stage.contactActive;
  let approved;
  try {
    approved = await approve(wallet, owner, item.call, item.sign, item.hidden);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    const shown = `none, refused before any signature. Prepared: ${item.shown}`;
    const where = "in simulation, not sent";
    return [report({ ...item, shown }, { observed: error.message, where })];
  }
  if (item.expected !== ACCEPTED) {
    const { onChain } = item;
    return [
      report(item, await refuse(approved, nextPayer(), checkKeys, onChain)),
    ];
  }
  const { result, transaction } = await outcomeOf(() =>
    nextPayer().submit(approved.operation),
  );
  const results = [
    report(item, {
      observed: result,
      where: transaction ? "on chain" : "in simulation, not sent",
      transaction,
    }),
  ];
  if (item.replayed && result === ACCEPTED) {
    results.push(
      report(REPLAY, await refuse(approved, nextPayer(), checkKeys, true)),
    );
  }
  return results;
}

/**
 * Runs every case, in parallel. One that cannot finish does not stop the
 * others.
 *
 * @param {import("./cases.mjs").Case[]} cases
 * @param {Stage} stage
 * @returns {Promise<{ passed: number, stopped: { title: string, error: unknown }[] }>}
 *   how many behaved as expected, and the ones that did not finish
 */
export async function runCases(cases, stage) {
  const settled = await Promise.allSettled(
    cases.map((item) => runCase(item, stage)),
  );
  return {
    passed: settled
      .flatMap((end) => (end.status === "fulfilled" ? end.value : []))
      .filter(Boolean).length,
    stopped: settled.flatMap((end, index) =>
      end.status === "rejected"
        ? [{ title: cases[index].title, error: end.reason }]
        : [],
    ),
  };
}
