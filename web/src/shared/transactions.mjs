/** Builds transactions, for the web app and the scripts. */

/**
 * Stroops of testnet XLM for each operation, a hundred times the minimum: high
 * enough to be included when testnet is busy.
 */
const FEE = "10000";

/**
 * Builds a transaction, to simulate or to sign.
 *
 * @param {typeof import("@stellar/stellar-sdk/base").TransactionBuilder} TransactionBuilder
 *   given by the caller, since this folder imports no package
 * @param {import("@stellar/stellar-sdk/base").Account} source its sequence
 *   number goes up by one
 * @param {Parameters<import("@stellar/stellar-sdk/base").TransactionBuilder["addOperation"]>[0][]} operations
 * @param {object} options
 * @param {string} options.networkPassphrase
 * @param {number} options.lifetime seconds during which the network may include it
 * @param {import("@stellar/stellar-sdk/xdr").SorobanTransactionData | undefined} [options.resources]
 *   what the call may read, write and spend, when no simulation fills it in
 */
export function buildTransaction(
  TransactionBuilder,
  source,
  operations,
  { networkPassphrase, lifetime, resources },
) {
  const builder = new TransactionBuilder(source, {
    fee: FEE,
    networkPassphrase,
  });
  for (const operation of operations) builder.addOperation(operation);
  if (resources) builder.setSorobanData(resources);
  return builder.setTimeout(lifetime).build();
}
