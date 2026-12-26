/** Names the refusals of the wallet, the token and the network. */

import {
  contractErrorCodes,
  WALLET_ERRORS,
} from "../../web/src/shared/contract-errors.mjs";

export {
  eventErrors,
  WALLET_ERRORS,
} from "../../web/src/shared/contract-errors.mjs";

/**
 * The network's own refusal of an authorization that was already used. The
 * wallet still accepts the signature, which is valid; the nonce is not.
 */
export const REUSED =
  "Error(Auth, ExistingValue), nonce already used, refused by the network";

/** The network could not be reached or did not answer: nothing was proved. */
export class NetworkError extends Error {}

/**
 * Exit code once `error` stopped something: 2 when testnet is to blame. A code
 * of 1, from a failed case or a bug, is never replaced.
 *
 * @param {typeof process.exitCode} current
 * @param {unknown} error
 */
export const exitCodeAfter = (current, error) =>
  current !== 1 && error instanceof NetworkError ? 2 : 1;

/** A contract or the network refused. `message` names the refusal. */
export class Refusal extends Error {
  /**
   * @param {string} name
   * @param {import("./payer.mjs").Included} [failed] transaction that recorded it
   */
  constructor(name, failed) {
    super(name);
    this.failed = failed;
  }
}

/** Writes a wallet error as `WrongPayee (147)`. */
export const walletError = (code) => `${WALLET_ERRORS[code]} (${code})`;

/**
 * Finds the reason of a refusal in the text of a simulation or of diagnostic
 * events. The wallet's own code comes first: the token then reports only a
 * general `Error(Auth, InvalidAction)`.
 *
 * @param {string} text
 */
export function refusalName(text) {
  const codes = contractErrorCodes(text);
  const known = codes.find((code) => WALLET_ERRORS[code]);
  if (known !== undefined) return walletError(known);
  if (text.includes("Error(Auth, ExistingValue)")) return REUSED;
  if (codes.length > 0) return `token error ${codes[0]}`;
  return /Error\(\w+, \w+\)/.exec(text)?.[0] ?? "refused without a known error";
}
