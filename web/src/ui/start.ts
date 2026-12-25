/** Start page: create a wallet, or open one to look at it. */
import { Keypair, StrKey } from "@stellar/stellar-sdk/base";
import { iconUrl, registerCredential } from "../spc/browser";
import { addressProblem, cleanAddress } from "../wallet/address";
import { createWallet, newWallet, STEPS, type StepId } from "../wallet/setup";
import { type SavedWallet, saveWallet } from "../wallet/store";
import { checkField, create, find, say, whileBusy } from "./dom";
import { explain, wasCancelled } from "./messages";
import { showWallet } from "./wallet";

const message = find("#create-message");
const button = find<HTMLButtonElement>("#create");
const own = find<HTMLInputElement>("#recovery-own");
const recoveryField = find<HTMLInputElement>("#recovery-address");
const lookField = find<HTMLInputElement>("#look-id");

let saved: SavedWallet | null = null;
/** Lives in memory only, and only until the person has saved it. */
let recoveryKey: Keypair | null = null;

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

/** Asks for the passkey if there is none yet, then runs the steps left. */
async function createFromForm(): Promise<void> {
  if (!saved) {
    say(message, "Confirm the new passkey in the browser's prompt.");
    const date = new Date().toISOString().slice(0, 10);
    const credential = await registerCredential(`Test wallet ${date}`);
    saved = newWallet(credential);
    if (own.checked) saved.ownRecovery = cleanAddress(recoveryField.value);
  }
  const current = saved;
  if (!saveWallet(current)) {
    say(
      message,
      "The browser refused to store the wallet, so it would be lost on reload. Allow storage for this site, then try again.",
      "error",
    );
    return;
  }
  find("#create-form details").hidden = true;
  say(message, "Creating the wallet on testnet. Keep this page open.");
  recoveryKey ??= current.ownRecovery ? null : Keypair.random();
  let step: StepId = "account";
  try {
    await createWallet(
      current,
      { origin: location.origin, rpId: location.hostname, icon: iconUrl() },
      current.ownRecovery ?? recoveryKey?.publicKey() ?? "",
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
    recoveryKey,
  });
  find("#wallet-title").focus();
}

find<HTMLFormElement>("#create-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!saved && own.checked && !checkRecovery()) {
    recoveryField.focus();
    return;
  }
  whileBusy(button, "Creating test wallet…", async () => {
    try {
      await createFromForm();
    } catch (error) {
      if (wasCancelled(error)) {
        say(
          message,
          "The passkey prompt was closed or timed out, so nothing was created. Try again when ready.",
          "error",
        );
        return;
      }
      const { text, details } = explain(error);
      say(message, text, "error", details);
      if (saved) button.textContent = "Resume creation";
    }
  });
});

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
    find("#create-form details").hidden = true;
    button.textContent = "Resume creation";
    say(
      message,
      "The last creation stopped before the end. Resume it: finished steps are kept, and your passkey too.",
    );
  }
  find("#start").hidden = false;
}
