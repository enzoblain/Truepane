/** Signs calls with generated signatures and records how testnet answers. */
import {
  authorization,
  challengeOf,
  toOperation,
  withSignature,
} from "./calls.mjs";
import { ACCEPTED } from "./cases.mjs";
import { generateAssertion } from "./dialog.mjs";
import { Refusal } from "./errors.mjs";
import { ledgerClock } from "./rpc.mjs";
import { simulate } from "./transactions.mjs";

/** The published page. This script never opens it: it only writes its name. */
export const SITE = {
  origin: "https://enzoblain.github.io",
  rpId: "enzoblain.github.io",
  icon: "https://enzoblain.github.io/Truepane/instrument.png",
};
/** Ledgers an approval lasts, about five minutes, as in the web app. */
const APPROVAL_LEDGERS = 60;

/**
 * A signed call.
 * @typedef {object} Approved
 * @property {import("@stellar/stellar-sdk/xdr").Operation} operation
 * @property {import("@stellar/stellar-sdk/base").SorobanDataBuilder} recorded
 *   footprint of the call without the signature
 */

/**
 * How a case ended.
 * @typedef {object} Outcome
 * @property {string} observed {@link ACCEPTED} or the name of the refusal
 * @property {string} where
 * @property {import("./payer.mjs").Included} [transaction]
 */

/**
 * Signs `call` with a generated signature.
 *
 * @param {string} wallet
 * @param {{ privateKey: import("node:crypto").KeyObject }} owner
 * @param {import("./calls.mjs").Call} call
 * @param {(challenge: string) => string} sign text to sign
 * @param {import("./calls.mjs").Call[]} [hidden] approved with `call`
 * @returns {Promise<Approved>}
 * @throws {Refusal} when the call fails before it needs an approval
 */
export async function approve(wallet, owner, call, sign, hidden) {
  const [recorded, { sequence }] = await Promise.all([
    simulate(toOperation(call)),
    ledgerClock(),
  ]);
  const entry = authorization(
    wallet,
    call,
    recorded.result.auth[0].credentials.value.nonce,
    sequence + APPROVAL_LEDGERS,
    hidden,
  );
  const assertion = generateAssertion(
    owner.privateKey,
    SITE.rpId,
    sign(challengeOf(entry)),
  );
  return {
    operation: toOperation(call, [withSignature(entry, assertion)]),
    recorded: recorded.transactionData,
  };
}

/** Runs `attempt` and returns how it ended: accepted, or the refusal's name. */
export async function outcomeOf(attempt) {
  try {
    return { result: ACCEPTED, transaction: await attempt() };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { result: error.message, transaction: error.failed };
  }
}

/**
 * Checks that a refusal happens in simulation, then on chain if asked.
 *
 * @param {Approved} approved
 * @param {import("./payer.mjs").Payer} payer
 * @param {import("@stellar/stellar-sdk/xdr").LedgerKey[]} checkKeys what the
 *   wallet's check reads
 * @param {boolean} [onChain]
 * @returns {Promise<Outcome>}
 */
export async function refuse(
  { operation, recorded },
  payer,
  checkKeys,
  onChain,
) {
  const simulated = await outcomeOf(async () => {
    await simulate(operation);
  });
  if (simulated.result === ACCEPTED || !onChain) {
    return { observed: simulated.result, where: "in simulation, not sent" };
  }
  const sent = await outcomeOf(() =>
    payer.force(operation, recorded, checkKeys),
  );
  return {
    observed:
      sent.result === simulated.result
        ? sent.result
        : `${simulated.result} in simulation, ${sent.result} on chain`,
    where: "in simulation, then on chain in a failed transaction",
    transaction: sent.transaction,
  };
}
