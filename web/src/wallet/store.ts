/**
 * What this browser remembers: public data, plus the key of the throwaway
 * account that pays the fees. That key has no right over the wallet, which is
 * why it may stay here.
 */
import type { StoredCredential } from "../spc/browser";

const STORAGE_KEY = "truepane.wallet.v1";
const MAX_ACTIVITY = 20;

/** One transaction sent from this browser. */
export interface Activity {
  label: string;
  hash: string;
  /** ISO date. */
  at: string;
  result: "done" | "refused" | "unknown";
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
}

/** Adds a transaction, newest first. */
export function addActivity(saved: SavedWallet, activity: Activity): void {
  saved.activity = [activity, ...saved.activity].slice(0, MAX_ACTIVITY);
}
