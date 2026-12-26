/**
 * What became of the transactions whose result this browser never read. Each
 * one is saved before it is sent, so a reload or a slow network cannot hide a
 * payment that may still arrive.
 */
import { LIFETIME_LEDGERS } from "../shared/network.mjs";
import type { OwnerCall } from "./calls";
import type { Lookup } from "./chain";
import { WalletError } from "./errors";
import {
  type Activity,
  addActivity,
  type SavedWallet,
  saveWallet,
} from "./store";

export { LIFETIME_LEDGERS };

/** Identifies a payment: the same payee, token and amount. */
export function paymentKey(call: OwnerCall): string | undefined {
  return call.kind === "pay"
    ? [call.to, call.token.address, call.units].join(" ")
    : undefined;
}

/** What to remember of a transaction before it leaves. */
export function aboutToSend(
  label: string,
  hash: string,
  { call, expires }: { call: OwnerCall; expires: number },
): Activity {
  const payment = paymentKey(call);
  return {
    label,
    hash,
    at: new Date().toISOString(),
    result: "unknown",
    expires,
    ...(payment ? { payment } : {}),
  };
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

/** Why the same payment should not be asked for now. */
export interface SentBefore {
  reason: "pending" | "arrived" | "lost";
  sent: Activity;
}

/**
 * Looks for the same payment before it is asked for again. One too old to be
 * looked up is reported once, then allowed.
 *
 * @param sync takes in what other tabs recorded. It returns what was unknown
 *   here until now: this page must say that such a payment arrived, whoever
 *   found out.
 * @param settleAll looks up what is unknown and saves the results
 */
export async function sentBefore(
  saved: SavedWallet,
  key: string | undefined,
  sync: () => readonly Activity[],
  settleAll: () => Promise<unknown>,
): Promise<SentBefore | null> {
  const arrived = sync().find(
    ({ payment, result }) =>
      key !== undefined && payment === key && result === "done",
  );
  if (arrived) return { reason: "arrived", sent: arrived };
  const before = sameUnknown(saved.activity, key);
  if (before) {
    await settleAll();
    sync();
    const sent = saved.activity.find(({ hash }) => hash === before.hash);
    if (sent?.result === "unknown") return { reason: "pending", sent };
    if (sent?.result === "done") return { reason: "arrived", sent };
  }
  const lost = saved.activity.filter(
    ({ result, payment, warned }) =>
      key !== undefined && result === "lost" && payment === key && !warned,
  );
  if (!lost[0]) return null;
  for (const sent of lost) addActivity(saved, { ...sent, warned: true });
  if (saveWallet(saved) === "wallet-replaced") {
    throw new WalletError({ kind: "wallet-replaced" });
  }
  return { reason: "lost", sent: lost[0] };
}

/**
 * Refuses a payment that another tab sent while this one was reviewing it. It
 * asks nothing to testnet, so it can run right before the dialog opens.
 *
 * @param activity what this browser sent, just read from its storage
 * @param since browser time when the review started, in milliseconds
 * @throws WalletError when the same payment may still arrive, or did
 */
export function refuseTwin(
  activity: readonly Activity[],
  key: string | undefined,
  since: number,
): void {
  if (key === undefined) return;
  const twin = activity.find(
    ({ payment, result, at }) =>
      payment === key &&
      (result === "unknown" || (result === "done" && Date.parse(at) >= since)),
  );
  if (twin) throw new WalletError({ kind: "already-sent", at: twin.at });
}
