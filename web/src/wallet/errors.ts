import {
  contractErrorCodes,
  WALLET_ERRORS,
} from "../shared/contract-errors.mjs";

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
  /** Another tab is paying from this account now. Nothing was sent from here. */
  | { kind: "payment-in-progress" }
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
 * Tells whether the network did not take a transaction, so that it can never
 * arrive. An error of another kind proves nothing.
 */
export function wasNotTaken(error: unknown): boolean {
  return (
    error instanceof WalletError &&
    !("hash" in error.failure && error.failure.hash)
  );
}

/**
 * Finds the contract error in the text of a simulation or of diagnostic events.
 * The wallet's own code wins over the `Auth` error that the token reports next.
 */
export function findContractError(text: string): ContractError | null {
  const codes = contractErrorCodes(text);
  for (const names of [WALLET_ERRORS, TOKEN_ERRORS]) {
    const code = codes.find((candidate) => names[candidate]);
    if (code !== undefined) return { code, name: names[code] ?? "" };
  }
  return null;
}
