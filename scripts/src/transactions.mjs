/** Builds and simulates transactions. */
import {
  Account,
  scValToNative,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { Api } from "@stellar/stellar-sdk/rpc";
import { buildTransaction } from "../../web/src/shared/transactions.mjs";
import { toOperation } from "./calls.mjs";
import { eventErrors, Refusal, refusalName } from "./errors.mjs";
import { NETWORK_PASSPHRASE, NOBODY } from "./network.mjs";
import { server, upToDate } from "./rpc.mjs";

/** Seconds during which the network may include a transaction. */
export const TRANSACTION_LIFETIME = 90;

/**
 * Builds a transaction, to simulate or to sign.
 *
 * @param {Account} source its sequence number goes up by one
 * @param {import("@stellar/stellar-sdk/xdr").Operation[]} operations
 * @param {import("@stellar/stellar-sdk/xdr").SorobanTransactionData} [sorobanData]
 *   what it may read, write and spend, when no simulation fills it in
 */
export function build(source, operations, sorobanData) {
  return buildTransaction(TransactionBuilder, source, operations, {
    networkPassphrase: NETWORK_PASSPHRASE,
    lifetime: TRANSACTION_LIFETIME,
    resources: sorobanData,
  });
}

/**
 * Simulates one call. Without signatures, the answer lists the authorizations
 * it needs; with them, it says whether the wallet accepts them.
 *
 * @param {string} [source] account that will send it, which approves its own
 *   part of the call by signing the transaction
 * @param {import("@stellar/stellar-sdk/xdr").SorobanTransactionData} [sorobanData]
 *   footprint, for an operation that is not a call
 * @throws {Refusal | NetworkError}
 */
export async function simulate(operation, source = NOBODY, sorobanData) {
  const transaction = build(new Account(source, "0"), [operation], sorobanData);
  const result = await upToDate(() => server.simulateTransaction(transaction));
  if (Api.isSimulationError(result)) {
    throw new Refusal(
      refusalName(`${eventErrors(result.events)} ${result.error}`),
    );
  }
  return result;
}

/** Reads a contract function that needs no approval. */
export async function read(contract, name, args = []) {
  const { result } = await simulate(toOperation({ contract, name, args }));
  return scValToNative(result.retval);
}
