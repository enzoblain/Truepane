/** Loads the real pages in component tests. */
import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk/base";
import { vi } from "vitest";
import { withIncludes } from "../../html-includes";
import type { Failure } from "../wallet/errors";
import { forgetWallet, type SavedWallet, saveNewWallet } from "../wallet/store";

export { contract } from "../wallet/test-address";

/**
 * Shows a page as a new tab would, before any script runs. The caller then
 * imports the script, which finds no module left from the tab before.
 *
 * @param path from the folder of the web app, such as `index.html`
 */
export function showPage(path: string): void {
  const html = withIncludes(
    readFileSync(`${import.meta.dirname}/../../${path}`, "utf8"),
  );
  document.body.innerHTML = html.slice(
    html.indexOf("<body>") + 6,
    html.indexOf('<script type="module"'),
  );
  vi.resetModules();
}

/** The element with this id, which the page must have. */
export const $ = <T extends HTMLElement = HTMLInputElement>(id: string) =>
  document.getElementById(id) as T;

/** Lets everything that is not waiting for a test end. */
export const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

/** The page's own error: each opening loads the modules again. */
export async function failure(kind: Failure) {
  const { WalletError } = await import("../wallet/errors");
  return new WalletError(kind);
}

/**
 * What another tab does: remove this wallet, and maybe store another one.
 *
 * @param changes what differs in the other one, besides its key
 */
export function otherTabRemoves(
  saved: SavedWallet,
  replaced: boolean,
  changes: Partial<SavedWallet> = {},
): SavedWallet | null {
  forgetWallet(saved);
  if (!replaced) return null;
  const other = {
    ...saved,
    ...changes,
    payerSecret: Keypair.random().secret(),
    activity: [],
  };
  saveNewWallet(other);
  return other;
}
