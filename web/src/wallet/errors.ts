/** Errors of the wallet contract, by code. See soroban/README.md. */
const WALLET_ERRORS: Record<number, string> = {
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

/** Errors of Stellar's own token contract that a payment can meet. */
const TOKEN_ERRORS: Record<number, string> = {
  6: "AccountMissingError",
  10: "BalanceError",
  11: "BalanceDeauthorizedError",
  12: "OverflowError",
  13: "TrustlineMissingError",
  14: "InsufficientAccountReserve",
  15: "TooManyAccountSubentries",
};

/** A refusal by a contract, named. */
export interface ContractError {
  code: number;
  name: string;
}

/** Why something did not work, in terms the page can explain. */
export type Failure =
  /** A contract refused. `hash` is set when it happened on the network. */
  | { kind: "refused"; error: ContractError; hash?: string }
  /** Refused or failed without a code this page knows. */
  | { kind: "failed"; hash?: string }
  /** Sent, but its result was never read. */
  | { kind: "unknown-outcome"; hash: string }
  | { kind: "network" }
  | { kind: "friendbot" }
  /** No contract at this address: a wrong ID, or testnet was reset. */
  | { kind: "wallet-missing" }
  | { kind: "not-a-wallet" }
  /** The wallet's code is gone from testnet, so none can be created. */
  | { kind: "code-missing" }
  | { kind: "payer-missing" }
  /** The browser would not remember the transaction, so it was not sent. */
  | { kind: "storage" }
  /** Another tab removed this wallet from the browser, or stored another. */
  | { kind: "wallet-replaced" }
  /** The same payment left from another tab. Nothing was sent from this one. */
  | { kind: "already-sent"; at: string }
  /** The contract may expect the name or the address: too early to tell. */
  | { kind: "contact-too-new"; name: string };

/** An error that carries its {@link Failure}. `details` never holds a key. */
export class WalletError extends Error {
  readonly failure: Failure;
  readonly details: string | undefined;

  constructor(failure: Failure, details?: string) {
    super(failure.kind);
    this.name = "WalletError";
    this.failure = failure;
    this.details = details;
  }
}

/**
 * Finds the contract error in the text of a simulation or of diagnostic events.
 * The wallet's own code wins over the `Auth` error that the token reports next.
 */
export function findContractError(text: string): ContractError | null {
  const codes = [...text.matchAll(/Error\(Contract, #(\d+)\)/g)].map((match) =>
    Number(match[1]),
  );
  for (const names of [WALLET_ERRORS, TOKEN_ERRORS]) {
    const code = codes.find((candidate) => names[candidate]);
    if (code !== undefined) return { code, name: names[code] ?? "" };
  }
  return null;
}
