/** Loads the real pages in component tests. */
import { readFileSync } from "node:fs";
import { Keypair, StrKey } from "@stellar/stellar-sdk/base";
import { vi } from "vitest";
import { withIncludes } from "../../html-includes";
import { forgetWallet, type SavedWallet, saveNewWallet } from "../wallet/store";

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

/** A valid contract address made of one repeated byte. */
export const contract = (byte: number) =>
  StrKey.encodeContract(new Uint8Array(32).fill(byte));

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
