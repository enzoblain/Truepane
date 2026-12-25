/** Names the refusals of the wallet, the token and the network. */

/** Errors of the wallet contract: soroban/README.md. */
export const WALLET_ERRORS = {
  101: "InvalidKey",
  102: "InvalidSite",
  103: "InvalidToken",
  104: "InvalidDelay",
  105: "InvalidRecovery",
  110: "InvalidName",
  111: "LookalikeName",
  112: "KnownAddress",
  113: "UnknownContact",
  114: "TooManyContacts",
  115: "StaleRevision",
  120: "NoRecovery",
  121: "RecoveryNotReady",
  122: "WrongRecovery",
  130: "NotOneCall",
  131: "CallNotAllowed",
  132: "TokenNotAllowed",
  133: "MuxedPayee",
  134: "InvalidAmount",
  140: "InvalidAuthenticatorData",
  141: "WrongRelyingParty",
  142: "UserNotVerified",
  143: "TextTooLong",
  144: "WrongType",
  145: "WrongChallenge",
  146: "WrongOrigin",
  147: "WrongPayee",
  148: "WrongAmount",
  149: "WrongInstrument",
  150: "UnexpectedMember",
};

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
 * @param {number | undefined} current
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
  const codes = [...text.matchAll(/Error\(Contract, #(\d+)\)/g)].map(
    ([, code]) => Number(code),
  );
  const known = codes.find((code) => WALLET_ERRORS[code]);
  if (known !== undefined) return walletError(known);
  if (text.includes("Error(Auth, ExistingValue)")) return REUSED;
  if (codes.length > 0) return `token error ${codes[0]}`;
  return /Error\(\w+, \w+\)/.exec(text)?.[0] ?? "refused without a known error";
}

/** Text form of the errors found in diagnostic events. */
export function eventErrors(events = []) {
  const pascal = (name) => name.replace(/^sc(e|ec)(?=[A-Z])/, "");
  return events
    .flatMap(({ event }) => [...event.body.value.topics, event.body.value.data])
    .filter((value) => value.type === "scvError")
    .map(({ value }) =>
      value.type === "sceContract"
        ? `Error(Contract, #${value.value})`
        : `Error(${pascal(value.type)}, ${pascal(value.value.name)})`,
    )
    .join(" ");
}
