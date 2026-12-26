/** Asks testnet's RPC again when it is slow, busy or behind. */
import { Server } from "@stellar/stellar-sdk/rpc";
import { NetworkError } from "./errors.mjs";
import { RPC_URL } from "./network.mjs";

const REQUEST_MS = 20_000;
const ATTEMPTS = 4;
const PAUSE_MS = 1_500;

export const server = new Server(RPC_URL, { timeout: REQUEST_MS });

export const pause = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** The RPC client throws plain objects as well as errors. */
const describe = (error) =>
  error instanceof Error ? error.message : JSON.stringify(error);

/**
 * Asks something that is safe to ask twice, and gives up after a few attempts.
 *
 * @template T
 * @param {string} who named in the message when it never answers
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 * @throws {NetworkError}
 */
export async function retry(who, run) {
  let last;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    if (attempt > 0) await pause(PAUSE_MS * attempt);
    try {
      return await run();
    } catch (error) {
      last = error;
    }
  }
  throw new NetworkError(
    `${who} did not answer after ${ATTEMPTS} attempts (${describe(last)}). Testnet may be slow or down: try again in a few minutes.`,
  );
}

/** Same, for one question to the RPC. */
export const rpc = (run) => retry(`The testnet RPC (${RPC_URL})`, run);

/**
 * The last ledger in which one of our transactions was included. The RPC is
 * several servers: one that is behind would still describe the past, so its
 * answers are asked again.
 */
let newest = 0;

/** Tells that one of our transactions is in `ledger`. */
export function sawLedger(ledger) {
  newest = Math.max(newest, ledger);
}

/** Asks the RPC until its answer is not older than our last transaction. */
export const upToDate = (run) =>
  rpc(async () => {
    const answer = await run();
    if (answer.latestLedger < newest) throw new Error("its answer is outdated");
    return answer;
  });

/** Latest ledger, its time in seconds, and the average time between ledgers. */
export async function ledgerClock() {
  const health = await upToDate(() => server.getHealth());
  const time = Number(health.latestLedgerCloseTime);
  return {
    sequence: health.latestLedger,
    time,
    secondsPerLedger:
      (time - Number(health.oldestLedgerCloseTime)) /
      (health.latestLedger - health.oldestLedger),
  };
}

/** Reads ledger entries by key. An absent entry is left out. */
export const readEntries = (keys) =>
  upToDate(() => server.getLedgerEntries(...keys));
