/**
 * Resources of a call sent although its simulation refuses it, to leave a failed
 * transaction that anyone can look up. Only the demo and the replay do that.
 */

/** More than the wallet's check needs, about 5 million instructions. */
const INSTRUCTIONS = 20_000_000;
const DISK_READ_BYTES = 5_000;
const WRITE_BYTES = 5_000;
/** Stroops (0.5 XLM of testnet), so that the fee is never the reason. */
const RESOURCE_FEE = 5_000_000;

/**
 * Completes what a simulation without signature recorded. It did not run the
 * wallet's check, so what that check reads may be missing. The network refuses a
 * key listed twice.
 *
 * @param {typeof import("@stellar/stellar-sdk/base").SorobanDataBuilder} SorobanDataBuilder
 *   given by the caller, since this folder imports no package
 * @param {import("@stellar/stellar-sdk/base").SorobanDataBuilder} recorded
 * @param {import("@stellar/stellar-sdk/xdr").LedgerKey[]} checkKeys what the
 *   wallet's check reads
 */
export function forcedResources(SorobanDataBuilder, recorded, checkKeys) {
  const known = new Set(
    [...recorded.getReadWrite(), ...recorded.getReadOnly()].map((key) =>
      key.toXdr("base64"),
    ),
  );
  const missing = checkKeys.filter((key) => !known.has(key.toXdr("base64")));
  return new SorobanDataBuilder(recorded.build())
    .appendFootprint(missing, [])
    .setResources(INSTRUCTIONS, DISK_READ_BYTES, WRITE_BYTES)
    .setResourceFee(RESOURCE_FEE)
    .build();
}
