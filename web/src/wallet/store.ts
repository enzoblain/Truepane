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

/** Why something was not stored, as the kind of a `WalletError`. */
export type SaveProblem = "storage" | "wallet-replaced";

/**
 * Tells whether the browser still stores this wallet. Every write asks first: a
 * tab left open must not write its old wallet over the one made since, whose
 * only copy of the passkey's id and of the throwaway key is there.
 */
export function walletProblem(saved: SavedWallet): SaveProblem | null {
  try {
    // Unlike `loadWallet`, tells a refused read from an empty storage.
    localStorage.getItem(STORAGE_KEY);
  } catch {
    return "storage";
  }
  const stored = loadWallet();
  if (stored?.payerSecret !== saved.payerSecret) return "wallet-replaced";
  // The salt changes until the recovery is confirmed, then fixes the address.
  const settled = stored.ownRecovery ?? stored.savedRecovery ?? stored.wallet;
  return stored.salt === saved.salt || !settled ? null : "wallet-replaced";
}

function write(saved: SavedWallet): SaveProblem | null {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    return null;
  } catch {
    return "storage";
  }
}

/** Saves a wallet for the first time, unless the browser already has one. */
export function saveNewWallet(saved: SavedWallet): SaveProblem | null {
  return loadWallet() ? "wallet-replaced" : write(saved);
}

/** Saves the wallet again. Returns why it could not, or null. */
export function saveWallet(saved: SavedWallet): SaveProblem | null {
  return walletProblem(saved) ?? write(saved);
}

/**
 * Forgets this wallet, but never another one stored since. Its contract stays on
 * testnet.
 */
export function forgetWallet(saved: SavedWallet): void {
  if (walletProblem(saved)) return;
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(DEMO_STORAGE_KEY);
}

/**
 * Adds a transaction, or replaces the one with the same hash, newest first. Only
 * a new one makes room, so a result just found stays until the next new one:
 * long enough to be announced. One whose result is unknown is never dropped.
 */
export function addActivity(saved: SavedWallet, activity: Activity): void {
  if (saved.activity.some(({ hash }) => hash === activity.hash)) {
    saved.activity = saved.activity.map((old) =>
      old.hash === activity.hash ? activity : old,
    );
    return;
  }
  saved.activity = [activity, ...saved.activity].filter(
    ({ result }, index) => index < MAX_ACTIVITY || result === "unknown",
  );
}

/** Forgets a transaction that the network did not take. */
export function forgetActivity(saved: SavedWallet, hash: string): void {
  syncActivity(saved);
  saved.activity = saved.activity.filter((sent) => sent.hash !== hash);
  saveWallet(saved);
}

/** Takes in what another tab recorded for the same wallet. */
export function syncActivity(saved: SavedWallet): void {
  const stored = loadWallet();
  if (stored && !walletProblem(saved)) saved.activity = stored.activity;
}
