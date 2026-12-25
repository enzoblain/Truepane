/**
 * What became of the transactions whose result this browser never read. Each
 * one is saved before it is sent, so a reload or a slow network cannot hide a
 * payment that may still arrive.
 */
import type { OwnerCall } from "./calls";
import type { Lookup } from "./chain";
import type { Activity } from "./store";

/** Ledgers between the preparation of a call and its expiration. */
export const LIFETIME_LEDGERS = 60;

/** Identifies a payment: the same payee, token and amount. */
export function paymentKey(call: OwnerCall): string | undefined {
  return call.kind === "pay"
    ? [call.to, call.token.address, call.units].join(" ")
    : undefined;
}

/** Reads the result of a sent transaction from what testnet knows of it. */
export function resultOf(
  { expires }: Pick<Activity, "expires">,
  { status, latestLedger, oldestLedger }: Lookup,
): Activity["result"] {
  if (status === "SUCCESS") return "done";
  if (status === "FAILED") return "refused";
  // Until its authorization expires, a missing transaction may still arrive.
  if (expires === undefined || latestLedger <= expires) return "unknown";
  // Testnet keeps only recent transactions: an old one may have been forgotten.
  return oldestLedger <= expires - LIFETIME_LEDGERS ? "expired" : "lost";
}

/**
 * Looks up every transaction whose result is unknown.
 *
 * @returns the ones whose result is now known. One that cannot be looked up
 *   stays unknown.
 */
export async function settle(
  activity: readonly Activity[],
  lookUp: (hash: string) => Promise<Lookup>,
): Promise<Activity[]> {
  const results = await Promise.all(
    activity
      .filter(({ result }) => result === "unknown")
      .map(async (sent) => {
        try {
          return { ...sent, result: resultOf(sent, await lookUp(sent.hash)) };
        } catch {
          return sent;
        }
      }),
  );
  return results.filter(({ result }) => result !== "unknown");
}

/** Finds the same payment among those whose result is not known. */
export function sameUnknown(
  activity: readonly Activity[],
  key: string | undefined,
): Activity | undefined {
  return activity.find(
    ({ result, payment }) =>
      key !== undefined && result === "unknown" && payment === key,
  );
}
