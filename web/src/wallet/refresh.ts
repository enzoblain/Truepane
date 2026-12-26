/** When to read the wallet again. */
const REFRESH_MS = 30_000;
const FIRST_RETRY_MS = 5_000;
/** Failed reads in a row after which only the person can start another. */
const MAX_FAILURES = 4;
/** A contact is about to become active: look sooner. */
const DUE_MS = 3_000;

/**
 * Milliseconds to wait after a read before the next one, or null to stop. Each
 * failure doubles the wait, so that a busy testnet is not asked every second.
 */
export function nextRead(failures: number, due: boolean): number | null {
  if (failures >= MAX_FAILURES) return null;
  if (failures > 0) return FIRST_RETRY_MS * 2 ** (failures - 1);
  return due ? DUE_MS : REFRESH_MS;
}
