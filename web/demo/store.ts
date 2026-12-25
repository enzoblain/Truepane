/** What this browser remembers of the demo. Everything here is public. */
import type { StoredCredential } from "../src/spc/browser";
import {
  type Activity,
  DEMO_STORAGE_KEY,
  type SavedWallet,
  type SaveProblem,
  walletProblem,
} from "../src/wallet/store";

const MAX_RESULTS = 20;

/** One transaction of the demo, with what the contract answered. */
export interface Result extends Activity {
  account: "truepane" | "plain";
  /** Why it was refused, when it was. */
  refusal?: string;
}

export interface Demo {
  /** The Truepane wallet it goes with. */
  wallet: string;
  /** Test account that stands for the attacker's. Nobody has its key. */
  stranger?: string;
  /** Ordinary passkey of the ordinary account. */
  credential?: StoredCredential;
  /** Address of the ordinary account, once every step is done. */
  plain?: string;
  results: Result[];
}

/** Reads the demo of a wallet, or starts one. */
export function loadDemo(wallet: string): Demo {
  try {
    const saved: Demo | null = JSON.parse(
      localStorage.getItem(DEMO_STORAGE_KEY) ?? "null",
    );
    if (saved?.wallet === wallet) return saved;
  } catch {
    // An unreadable demo starts again.
  }
  return { wallet, results: [] };
}

/**
 * Saves the demo, unless the browser now stores another wallet. What another tab
 * set up first is kept, and taken into `demo`: its passkey has no other copy.
 *
 * @returns why it could not be saved, or null
 */
export function saveDemo(own: SavedWallet, demo: Demo): SaveProblem | null {
  const problem = walletProblem(own);
  if (problem) return problem;
  const { stranger, credential, plain } = loadDemo(demo.wallet);
  Object.assign(
    demo,
    stranger && { stranger },
    credential && { credential },
    plain && { plain },
  );
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(demo));
    return null;
  } catch {
    return "storage";
  }
}

/** Takes in the results that another tab recorded for the same wallet. */
export function syncResults(own: SavedWallet, demo: Demo): void {
  if (!walletProblem(own)) demo.results = loadDemo(demo.wallet).results;
}

/** Adds a result, or replaces the one with the same hash, newest first. */
export function addResult(demo: Demo, result: Result): void {
  const others = demo.results.filter(({ hash }) => hash !== result.hash);
  demo.results = [result, ...others].slice(0, MAX_RESULTS);
}
