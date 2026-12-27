/**
 * The hacked-page demo. The page starts healthy each time it opens, and nothing
 * but a choice made here turns an attack on.
 */
import { checkSupport } from "../src/spc/browser";
import { find, say, whileBusy } from "../src/ui/dom";
import { explain } from "../src/ui/messages";
import { readWallet } from "../src/wallet/chain";
import { loadWallet } from "../src/wallet/store";
import { connectAccounts, refreshBalances, renderAccounts } from "./accounts";
import type { Mode } from "./attack";
import { modeInputs, restoreButton } from "./controls";
import { renderMode } from "./mode";
import { createPayments, type Payments } from "./payments";
import { renderResults, settleResults } from "./results";
import { DemoSession } from "./session";
import { loadDemo } from "./store";

const message = find("#demo-message");

/**
 * Reads the wallet, then shows the demo.
 *
 * @param onShown called as soon as the demo is there to use
 */
async function open(
  session: DemoSession,
  payments: Payments,
  onShown: () => void = () => {},
): Promise<void> {
  say(message, "Reading your wallet on testnet…");
  try {
    session.state = await readWallet(session.own.wallet);
    await refreshBalances(session);
    renderAccounts(session);
    payments.reset();
    renderMode(session);
    renderResults(session);
    find("#demo").hidden = false;
    find("#demo-retry").hidden = true;
    say(message, "");
    onShown();
    await settleResults(session);
  } catch (error) {
    const { text, details } = explain(error);
    say(message, text, "error", details);
    find("#demo-retry").hidden = false;
  }
}

/** Connects the choice of the mode, and the button that ends an attack. */
function connectMode(session: DemoSession, payments: Payments): void {
  const setMode = (mode: Mode) => {
    session.mode = mode;
    for (const input of modeInputs) input.checked = input.value === mode;
    payments.reset();
    renderMode(session);
  };
  for (const input of modeInputs) {
    input.addEventListener("change", () => setMode(input.value as Mode));
  }
  restoreButton.addEventListener("click", () => {
    setMode("healthy");
    // The banner is gone, and the focus with it.
    modeInputs.find(({ checked }) => checked)?.focus();
  });
}

/** Sends people without a wallet to create one. */
function askForWallet(): void {
  say(
    message,
    "This demo attacks your own test wallet. Create one first, then come back here.",
  );
  find("#demo-leave").hidden = false;
  find("#demo-recorded").hidden = false;
  // Here the main action is to create a wallet.
  find("#recorded-refused").classList.add("secondary");
}

async function start(): Promise<void> {
  const saved = loadWallet();
  const support = await checkSupport();
  if (!support.ok) {
    // Not an error: the recorded run shows here what this browser cannot play.
    const tone = support.details ? "error" : "neutral";
    say(message, support.message, tone, support.details);
    find("#demo-recorded").hidden = false;
    return;
  }
  if (!saved?.wallet || !saved.karim) {
    askForWallet();
    return;
  }
  const { wallet, karim } = saved;
  const session = new DemoSession(
    { ...saved, wallet, karim },
    loadDemo(wallet),
  );
  const payments = createPayments(session);
  connectMode(session, payments);
  connectAccounts(session);
  const retry = find<HTMLButtonElement>("#retry");
  retry.addEventListener("click", () =>
    whileBusy(retry, "Trying again…", () =>
      // The button is gone, and the focus with it.
      open(session, payments, () => find("#mode-title").focus()),
    ),
  );
  await open(session, payments);
}

start();
