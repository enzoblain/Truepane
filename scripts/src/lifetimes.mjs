/** The pure parts of lifetimes.mjs. */

/** Contract addresses cited in a document, each once, in order. */
export const citedContracts = (document) => [
  ...new Set(document.match(/\bC[A-Z2-7]{55}\b/g) ?? []),
];

/**
 * Estimates when a ledger will close. Ledgers keep about the same pace, so over
 * six months this can be wrong by a few days.
 *
 * @param {number} ledger
 * @param {{ sequence: number, time: number, secondsPerLedger: number }} clock
 */
export const closeDate = (ledger, { sequence, time, secondsPerLedger }) =>
  new Date((time + (ledger - sequence) * secondsPerLedger) * 1000);
