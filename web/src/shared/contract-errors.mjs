/** Finds which error a contract gave, in what testnet answers. */

/**
 * Errors of the wallet contract, by code. See soroban/README.md.
 * @type {Record<number, string>}
 */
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
 * Codes of the contract errors named in the text of a simulation or of
 * diagnostic events, in order.
 *
 * @param {string} text
 */
export const contractErrorCodes = (text) =>
  [...text.matchAll(/Error\(Contract, #(\d+)\)/g)].map(([, code]) =>
    Number(code),
  );

/**
 * The wallet's own code among those of a refusal, if it gave one. It is the
 * reason: the token then only reports a general error of its own.
 *
 * @param {number[]} codes from {@link contractErrorCodes}
 */
export const walletErrorCode = (codes) =>
  codes.find((code) => WALLET_ERRORS[code]);

/**
 * Text form of the errors found in diagnostic events, as simulations write it.
 *
 * @param {readonly import("@stellar/stellar-sdk/xdr").DiagnosticEvent[]} [events]
 */
export function eventErrors(events = []) {
  /** @param {string} name */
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
