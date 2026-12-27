/** The accounts of the demo: who they are, what they hold, and their setup. */
import { externalLink, find, say } from "../src/ui/dom";
import { explain, RESUME_LATER, wasCancelled } from "../src/ui/messages";
import { sayUnconfirmed } from "../src/ui/transactions";
import { amountText } from "../src/wallet/amount";
import { balance, readWallet } from "../src/wallet/chain";
import { addressUrl } from "../src/wallet/network";
import { createButton, exclusively, refillButton } from "./controls";
import { refill, setUp } from "./plain";
import type { DemoSession } from "./session";
import { sayFailure } from "./texts";

/** Reads both balances again and shows them. */
export async function refreshBalances(session: DemoSession): Promise<void> {
  const { own, demo } = session;
  const [next, plain] = await Promise.all([
    readWallet(own.wallet),
    demo.plain ? balance(session.usd.address, demo.plain) : null,
  ]);
  session.state = next;
  const { usd } = session;
  const text = (units: bigint) => `${amountText(units, usd.decimals)} USD`;
  find("#truepane-balance").textContent = text(usd.balance);
  if (plain !== null) find("#plain-balance").textContent = text(plain);
}

/** Shows which accounts exist, and what can be done with them. */
export function renderAccounts({ own, demo }: DemoSession): void {
  for (const [selector, address, missing] of [
    ["#who-truepane", own.wallet, ""],
    ["#who-plain", demo.plain, "Not created yet"],
    ["#who-karim", own.karim, ""],
    ["#who-stranger", demo.stranger, "Opened by the first attack"],
  ] as const) {
    find(selector).replaceChildren(
      address ? externalLink(addressUrl(address), address) : missing,
    );
  }
  find("#plain-setup").hidden = Boolean(demo.plain);
  find("#plain-ready").hidden = !demo.plain;
  if (demo.credential) createButton.textContent = "Resume creation";
  refillButton.textContent = demo.plain
    ? "Refill both accounts to 1,000 test USD"
    : "Refill the wallet to 1,000 test USD";
}

async function createPlain(session: DemoSession): Promise<void> {
  const { own, demo } = session;
  const message = find("#setup-message");
  try {
    session.refuseReplaced();
    await setUp(
      own,
      demo,
      (text) => say(message, text),
      () => session.saveAccount(),
    );
    await refreshBalances(session);
    say(message, "");
    renderAccounts(session);
    find("#plain-title").tabIndex = -1;
    find("#plain-title").focus();
  } catch (error) {
    if (wasCancelled(error)) {
      say(
        message,
        "The passkey prompt was closed or timed out, so nothing was created. Try again when ready.",
        "error",
      );
      return;
    }
    if (demo.credential) createButton.textContent = "Resume creation";
    if (sayUnconfirmed(message, error, RESUME_LATER)) return;
    const { text, details } = explain(error);
    say(message, `${text} Finished steps are kept.`, "error", details);
  }
}

async function refillAccounts(session: DemoSession): Promise<void> {
  const { own, demo } = session;
  const message = find("#refill-message");
  try {
    say(message, "");
    session.refuseReplaced();
    await refill(own, demo.plain);
    await refreshBalances(session);
    say(
      message,
      `${demo.plain ? "Both accounts hold" : "The wallet holds"} at least 1,000 test USD.`,
      "success",
    );
  } catch (error) {
    const uncertain =
      "Testnet did not confirm the refill in time. Wait a minute, then refill again: only what is still missing is added.";
    if (!sayUnconfirmed(message, error, uncertain)) sayFailure(message, error);
  }
}

/** Connects the buttons that create and refill the accounts. */
export function connectAccounts(session: DemoSession): void {
  createButton.addEventListener("click", () =>
    exclusively(createButton, "Creating ordinary account…", () =>
      createPlain(session),
    ),
  );
  refillButton.addEventListener("click", () =>
    exclusively(refillButton, "Refilling…", () => refillAccounts(session)),
  );
}
