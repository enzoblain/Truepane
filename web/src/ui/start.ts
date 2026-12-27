/** Start page: create a wallet, or open one to look at it. */
import { type Keypair, StrKey } from "@stellar/stellar-sdk/base";
import { iconUrl, registerCredential } from "../spc/browser";
import { addressProblem, cleanAddress } from "../wallet/address";
import { WalletError } from "../wallet/errors";
import {
  createWallet,
  newWallet,
  offerRecovery,
  STEPS,
  type StepId,
} from "../wallet/setup";
import {
  loadWallet,
  type SavedWallet,
  type SaveProblem,
  saveNewWallet,
  saveWallet,
} from "../wallet/store";
import { create, find, say, whileBusy } from "./dom";
import { checkField } from "./fields";
import { explain, failureText, wasCancelled } from "./messages";
import { showRecoveryKey } from "./recovery-key";
import { appendLink } from "./transactions";
import { showWallet } from "./wallet/page";

const message = find("#create-message");
const button = find<HTMLButtonElement>("#create");
const own = find<HTMLInputElement>("#recovery-own");
const recoveryField = find<HTMLInputElement>("#recovery-address");
const recoveryOptions = find<HTMLDetailsElement>("#create-form details");
const lookField = find<HTMLInputElement>("#look-id");

let saved: SavedWallet | null = null;
/** Whether `saved` was stored once. Before that, it must not replace another. */
let stored = false;

const checkRecovery = checkField(recoveryField, () =>
  addressProblem(cleanAddress(recoveryField.value)),
);
const checkLook = checkField(lookField, () =>
  StrKey.isValidContract(cleanAddress(lookField.value))
    ? null
    : "Enter a contract ID: 56 characters, starting with C.",
);

/** Shows the address field when it is the one chosen. */
function showRecoveryField(): void {
  find("#recovery-field").hidden = !own.checked;
}

function showSteps(current: StepId | "done", failed = false): void {
  const list = find("#steps");
  const at = STEPS.findIndex(({ id }) => id === current);
  list.hidden = false;
  list.replaceChildren(
    ...STEPS.map(({ label }, index) => {
      const state =
        current === "done" || index < at
          ? "Done"
          : index > at
            ? "Next"
            : failed
              ? "Stopped"
              : "Running";
      const item = create(
        "li",
        { className: "step" },
        create("span", { className: "step-state" }, state),
        create("span", {}, label),
      );
      item.dataset.state = state.toLowerCase();
      return item;
    }),
  );
}

const STORAGE_REFUSED =
  "The browser refused to store the wallet, so it would be lost on reload. Allow storage for this site, then try again.";

function save(wallet: SavedWallet): SaveProblem | null {
  const problem = stored ? saveWallet(wallet) : saveNewWallet(wallet);
  if (!problem) stored = true;
  return problem;
}

const problemText = (problem: SaveProblem) =>
  problem === "storage" ? STORAGE_REFUSED : failureText({ kind: problem });

/**
 * Asks for the passkey if there is none yet, then for the recovery key to be
 * saved, then runs the steps left. The contract is created last, so that it
 * never names a key that an interruption lost.
 */
async function createFromForm(): Promise<void> {
  if (!saved) {
    // Before the prompt, so that no passkey is made for nothing.
    if (loadWallet()) {
      say(message, problemText("wallet-replaced"), "error");
      return;
    }
    say(message, "Confirm the new passkey in the browser's prompt.");
    const date = new Date().toISOString().slice(0, 10);
    const credential = await registerCredential(`Test wallet ${date}`);
    saved = newWallet(credential);
  }
  const current = saved;
  const typed = !hasRecovery(current) && own.checked;
  if (typed) current.ownRecovery = cleanAddress(recoveryField.value);
  const problem = save(current);
  if (problem) {
    // Kept, it would hide the address typed for the next attempt.
    if (typed) delete current.ownRecovery;
    say(message, problemText(problem), "error");
    return;
  }
  if (!hasRecovery(current)) {
    askToSaveKey(current);
    return;
  }
  await finishCreation(current);
}

const hasRecovery = (wallet: SavedWallet) =>
  Boolean(wallet.ownRecovery ?? wallet.savedRecovery);

/** Shows the recovery key, and goes on once the person confirmed saving it. */
function askToSaveKey(current: SavedWallet): void {
  const { key, wallet }: { key: Keypair; wallet: string } =
    offerRecovery(current);
  say(message, "");
  find("#create-form").hidden = true;
  showRecoveryKey(key, wallet, () => {
    current.savedRecovery = key.publicKey();
    find("#create-form").hidden = false;
    button.focus();
    run(() => {
      const problem = save(current);
      if (!problem) return finishCreation(current);
      delete current.savedRecovery;
      say(message, problemText(problem), "error");
      return Promise.resolve();
    });
  });
}

/** Runs the steps left on testnet, then opens the wallet. */
async function finishCreation(current: SavedWallet): Promise<void> {
  recoveryOptions.hidden = true;
  say(message, "Creating the wallet on testnet. Keep this page open.");
  let step: StepId = "account";
  try {
    await createWallet(
      current,
      { origin: location.origin, rpId: location.hostname, icon: iconUrl() },
      (next) => {
        step = next;
        showSteps(step);
      },
      () => {
        if (save(current) === "wallet-replaced") {
          throw new WalletError({ kind: "wallet-replaced" });
        }
      },
    );
  } catch (error) {
    showSteps(step, true);
    throw error;
  }
  if (!current.wallet) return;
  find("#start").hidden = true;
  showWallet({
    id: current.wallet,
    own: { ...current, wallet: current.wallet },
    support: { ok: true },
  });
  find("#wallet-title").focus();
}

find<HTMLFormElement>("#create-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!(saved && hasRecovery(saved)) && own.checked && !checkRecovery()) {
    // A hidden field takes no focus, and its error would not be seen.
    recoveryOptions.open = true;
    showRecoveryField();
    recoveryField.focus();
    return;
  }
  run(createFromForm);
});

/** Runs a part of the creation and explains what stopped it. */
function run(part: () => Promise<void>): void {
  whileBusy(button, "Creating test wallet…", async () => {
    try {
      await part();
    } catch (error) {
      if (wasCancelled(error)) {
        say(
          message,
          "The passkey prompt was closed or timed out, so nothing was created. Try again when ready.",
          "error",
        );
        return;
      }
      if (saved) button.textContent = "Resume creation";
      if (
        error instanceof WalletError &&
        error.failure.kind === "unknown-outcome"
      ) {
        say(
          message,
          "Testnet did not confirm this step in time. Resume in a minute: the page first looks at what was done.",
          "error",
        );
        appendLink(message, error.failure.hash);
        return;
      }
      const { text, details } = explain(error);
      say(message, text, "error", details);
    }
  });
}

for (const id of ["#recovery-new", "#recovery-own"]) {
  find(id).addEventListener("change", showRecoveryField);
}

find<HTMLFormElement>("#look-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (checkLook()) location.search = `?wallet=${cleanAddress(lookField.value)}`;
  else lookField.focus();
});

/**
 * Shows the start page.
 *
 * @param unfinished a wallet whose creation stopped, to resume
 */
export function showStart(
  unfinished: SavedWallet | null,
  supported: boolean,
): void {
  saved = unfinished;
  stored = saved !== null;
  find("#create-form").hidden = !supported;
  if (!supported) {
    say(
      message,
      "Creating a wallet needs the payment dialog, which this browser does not have.",
    );
  } else if (unfinished) {
    const ready = hasRecovery(unfinished);
    recoveryOptions.hidden = ready;
    button.textContent = "Resume creation";
    say(
      message,
      ready
        ? "The last creation stopped before the end. Resume it: finished steps are kept, and your passkey too."
        : "The last creation stopped before the recovery key was confirmed. Resume it with your passkey: you get a new recovery key, so discard the one shown before.",
    );
  }
  find("#start").hidden = false;
}
