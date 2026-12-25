/** Hands over the recovery key before the wallet that names it is created. */
import type { Keypair } from "@stellar/stellar-sdk/base";
import { recoveryFile } from "../wallet/recovery-file";
import { create, find, say } from "./dom";

const panel = find("#recovery-key");
const secret = find("#recovery-secret");
const message = find("#key-message");
const problem = find("#key-saved-error");
const confirmed = find<HTMLInputElement>("#key-saved");

let current: { key: Keypair; wallet: string; onSaved: () => void } | null =
  null;
/** The key was downloaded, copied or shown at least once. */
let taken = false;

function take(): void {
  taken = true;
  problem.textContent = "";
}

function show(): void {
  if (!current) return;
  secret.textContent = current.key.secret();
  find("#recovery-shown").hidden = false;
  find("#show-key").hidden = true;
  // The button that had the focus is gone.
  find("#recovery-shown").focus();
  take();
}

find("#download-key").addEventListener("click", () => {
  if (!current) return;
  const { key, wallet } = current;
  const url = URL.createObjectURL(
    new Blob([recoveryFile(wallet, key)], { type: "text/plain" }),
  );
  create("a", {
    href: url,
    download: `truepane-recovery-${wallet.slice(0, 6)}.txt`,
  }).click();
  // The browser reads the file after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  take();
  say(message, "Recovery file downloaded. Move it to a safe place.", "success");
});

find("#copy-key").addEventListener("click", async () => {
  if (!current) return;
  try {
    await navigator.clipboard.writeText(
      recoveryFile(current.wallet, current.key),
    );
    take();
    say(
      message,
      "Key and wallet address copied. Paste them in your password manager.",
      "success",
    );
  } catch {
    show();
    say(
      message,
      "The browser refused to copy. Select the key and the address above instead.",
      "error",
    );
  }
});

find("#show-key").addEventListener("click", show);
confirmed.addEventListener("change", () => {
  problem.textContent = "";
});

find("#key-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!current) return;
  if (!taken || !confirmed.checked) {
    problem.textContent = taken
      ? "Tick this box once the key and the address are saved."
      : "Download, copy or show the recovery key first.";
    (taken ? confirmed : find("#download-key")).focus();
    return;
  }
  const { onSaved } = current;
  // From here on, nothing in the page knows the key.
  current = null;
  secret.textContent = "";
  panel.hidden = true;
  onSaved();
});

/** Shows the key with the address of its wallet, until both are saved. */
export function showRecoveryKey(
  key: Keypair,
  wallet: string,
  onSaved: () => void,
): void {
  current = { key, wallet, onSaved };
  taken = false;
  confirmed.checked = false;
  secret.textContent = "";
  find("#recovery-wallet").textContent = wallet;
  find("#recovery-shown").hidden = true;
  find("#show-key").hidden = false;
  say(message, "");
  panel.hidden = false;
  find("#recovery-key-title").focus();
}
