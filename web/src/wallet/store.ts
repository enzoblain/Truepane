/**
 * What this browser remembers: public data, plus the key of the throwaway
 * account that pays the fees. That key has no right over the wallet, which is
 * why it may stay here.
 */
import type { StoredCredential } from "../spc/browser";

const STORAGE_KEY = "truepane.wallet.v1";
/** Kept by the hacked-page demo (`demo/`) about the same wallet. */
export const DEMO_STORAGE_KEY = "truepane.demo.v1";
const MAX_ACTIVITY = 20;

/** One transaction sent from this browser. */
export interface Activity {
  label: string;
  hash: string;
  /** ISO date. */
  at: string;
  /**
   * `unknown`: sent, and it may still arrive. `expired`: it never arrived and no
   * longer can. `lost`: too old to be looked up on testnet.
   */
  result: "done" | "refused" | "unknown" | "expired" | "lost";
  /** Last ledger at which it can still arrive. */
  expires?: number;
  /** Which payment it is, to recognize the same one asked for again. */
  payment?: string;
  /** Set once the person was told that this `lost` payment may have arrived. */
  warned?: boolean;
}

/** A wallet created here, or one whose creation stopped on the way. */
export interface SavedWallet {
  credential: StoredCredential;
  /** Secret key of the throwaway testnet account. Never log it. */
  payerSecret: string;
  /** base64url, 32 bytes. With the payer, it fixes the wallet's address. */
  salt: string;
  /** Recovery address given by the person, instead of a new key. */
  ownRecovery?: string;
  /** Address of the new recovery key, once the person confirmed having saved it. */
  savedRecovery?: string;
  /** Test account that stands for a payee, once it can receive the test USD. */
  karim?: string;
  /** Address of the wallet, once every step is done. */
  wallet?: string;
  activity: Activity[];
}

/** Reads the saved wallet, or null if there is none. */
export function loadWallet(): SavedWallet | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Saves the wallet. Returns false when the browser refuses to store it. */
export function saveWallet(saved: SavedWallet): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

/** Forgets the wallet. Its contract stays on testnet. */
export function forgetWallet(): void {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(DEMO_STORAGE_KEY);
}

/**
 * Adds a transaction, or replaces the one with the same hash, newest first. One
 * whose result is unknown is never dropped to make room.
 */
export function addActivity(saved: SavedWallet, activity: Activity): void {
  const known = saved.activity.some(({ hash }) => hash === activity.hash);
  const all = known
    ? saved.activity.map((old) => (old.hash === activity.hash ? activity : old))
    : [activity, ...saved.activity];
  saved.activity = all.filter(
    ({ result }, index) => index < MAX_ACTIVITY || result === "unknown",
  );
}

/** Takes in what another tab recorded for the same wallet. */
export function syncActivity(saved: SavedWallet): void {
  const stored = loadWallet();
  if (stored?.salt === saved.salt) saved.activity = stored.activity;
}
