/** Start page: create a wallet, or open one to look at it. */
import { type Keypair, StrKey } from "@stellar/stellar-sdk/base";
import { iconUrl, registerCredential } from "../spc/browser";
import { addressProblem, cleanAddress } from "../wallet/address";
import { WalletError } from "../wallet/errors";
import { explorerUrl } from "../wallet/network";
import {
  createWallet,
  newWallet,
  offerRecovery,
  STEPS,
  type StepId,
} from "../wallet/setup";
import { type SavedWallet, saveWallet } from "../wallet/store";
import { checkField, create, externalLink, find, say, whileBusy } from "./dom";
import { explain, wasCancelled } from "./messages";
import { showRecoveryKey } from "./recovery-key";
import { showWallet } from "./wallet";

const message = find("#create-message");
const button = find<HTMLButtonElement>("#create");
const own = find<HTMLInputElement>("#recovery-own");
const recoveryField = find<HTMLInputElement>("#recovery-address");
const lookField = find<HTMLInputElement>("#look-id");

let saved: SavedWallet | null = null;

const checkRecovery = checkField(recoveryField, () =>
  addressProblem(cleanAddress(recoveryField.value)),
);
const checkLook = checkField(lookField, () =>
  StrKey.isValidContract(cleanAddress(lookField.value))
    ? null
    : "Enter a contract ID: 56 characters, starting with C.",
);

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

/**
 * Asks for the passkey if there is none yet, then for the recovery key to be
 * saved, then runs the steps left. The contract is created last, so that it
 * never names a key that an interruption lost.
 */
async function createFromForm(): Promise<void> {
  if (!saved) {
    say(message, "Confirm the new passkey in the browser's prompt.");
    const date = new Date().toISOString().slice(0, 10);
    const credential = await registerCredential(`Test wallet ${date}`);
    saved = newWallet(credential);
  }
  const current = saved;
  if (!hasRecovery(current) && own.checked) {
    current.ownRecovery = cleanAddress(recoveryField.value);
  }
  if (!saveWallet(current)) {
    say(message, STORAGE_REFUSED, "error");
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
      if (saveWallet(current)) return finishCreation(current);
      delete current.savedRecovery;
      say(message, STORAGE_REFUSED, "error");
      return Promise.resolve();
    });
  });
}

/** Runs the steps left on testnet, then opens the wallet. */
async function finishCreation(current: SavedWallet): Promise<void> {
  find("#create-form details").hidden = true;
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
      () => saveWallet(current),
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
          "Testnet did not confirm this step in time. Resume in a minute: the page first looks at what was done. ",
          "error",
        );
        message.append(
          externalLink(
            explorerUrl("tx", error.failure.hash),
            "View transaction",
          ),
        );
        return;
      }
      const { text, details } = explain(error);
      say(message, text, "error", details);
    }
  });
}

for (const id of ["#recovery-new", "#recovery-own"]) {
  find(id).addEventListener("change", () => {
    find("#recovery-field").hidden = !own.checked;
  });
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
  find("#create-form").hidden = !supported;
  if (!supported) {
    say(
      message,
      "Creating a wallet needs the payment dialog, which this browser does not have.",
    );
  } else if (unfinished) {
    const ready = hasRecovery(unfinished);
    find("#create-form details").hidden = ready;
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
