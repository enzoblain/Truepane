/**
 * The hacked-page demo. The page starts healthy each time it opens, and nothing
 * but a choice made here turns an attack on.
 */
import { Keypair } from "@stellar/stellar-sdk/base";
import { checkSupport, openDialog } from "../src/spc/browser";
import { create, externalLink, find, say, whileBusy } from "../src/ui/dom";
import { explain, wasCancelled } from "../src/ui/messages";
import { amountText } from "../src/wallet/amount";
import {
  isFresh,
  type PreparedCall,
  prepareCall,
  submitCall,
} from "../src/wallet/authorization";
import {
  balance,
  lookUp,
  readWallet,
  type WalletState,
} from "../src/wallet/chain";
import { isActive } from "../src/wallet/display";
import { WalletError } from "../src/wallet/errors";
import { addressUrl, explorerUrl } from "../src/wallet/network";
import { checkPayee } from "../src/wallet/payee";
import { paymentKey, sameUnknown, settle } from "../src/wallet/sent";
import {
  addActivity,
  loadWallet,
  type SavedWallet,
  saveWallet,
  syncActivity,
} from "../src/wallet/store";
import { lie, type Mode, planPayment, shownLines } from "./attack";
import { sendWithoutSimulation } from "./force";
import { openPrompt, refill, setUp } from "./plain";
import { addResult, type Demo, loadDemo, type Result, saveDemo } from "./store";

type Account = Result["account"];
/** A demo whose setup is finished. */
type ReadyDemo = Demo &
  Required<Pick<Demo, "stranger" | "credential" | "plain">>;

const PAY = "Pay 5.00 USD to Karim";
const OPEN = {
  truepane: "Open payment dialog",
  plain: "Open passkey prompt",
} as const;
const NAMES = {
  truepane: "Truepane wallet",
  plain: "Ordinary account",
} as const;
const ACCOUNTS = ["truepane", "plain"] as const;

const payButton = (account: Account) =>
  find<HTMLButtonElement>(`#${account}-pay`);
const payMessage = (account: Account) => find(`#${account}-message`);
const refillButton = find<HTMLButtonElement>("#refill");
const modeInputs = [
  ...document.querySelectorAll<HTMLInputElement>('input[name="mode"]'),
];

let own: SavedWallet & { wallet: string; karim: string };
let demo: Demo;
let state: WalletState;
let mode: Mode = "healthy";
/** What each account is ready to sign, until the mode changes. */
const prepared: Partial<Record<Account, PreparedCall>> = {};

const isReady = (candidate: Demo): candidate is ReadyDemo =>
  Boolean(candidate.stranger && candidate.credential && candidate.plain);

function usd(wallet = state) {
  const token = wallet.tokens.find(({ currency }) => currency === "USD");
  if (!token) throw new Error("This wallet has no test USD");
  return token;
}

function plan({ stranger }: ReadyDemo) {
  return planPayment(mode, usd(), own.karim, stranger);
}

function save(): void {
  if (!saveDemo(demo)) throw new WalletError({ kind: "storage" });
}

// --- Rendering -------------------------------------------------------------

function renderMode(ready: ReadyDemo): void {
  const hacked = mode !== "healthy";
  const banner = find("#hacked");
  // Shown first, so that the text is announced once the region exists.
  banner.hidden = !hacked;
  find("#hacked-text").textContent = !hacked
    ? ""
    : mode === "lying-dialog"
      ? "Demo: this page is hacked. It lies about the payment, and makes the payment dialog lie too."
      : "Demo: this page is hacked. It lies about the payment.";
  document.title = `${hacked ? "Hacked (demo)" : "Hacked-page demo"} · Truepane`;

  const current = plan(ready);
  const { payeeName, instrument, total } = shownLines(current, state);
  find("#behind-paid").textContent = hacked
    ? `${amountText(current.paid.units, usd().decimals)} USD to a stranger`
    : "5.00 USD to Karim";
  find("#behind-shown").replaceChildren(
    ...[
      `${total.currency} ${total.value}`,
      payeeName,
      `${instrument.displayName}: ${instrument.details}`,
    ].map((line) => create("div", {}, line)),
  );
  const karim = state.contacts.find(({ address }) => address === own.karim);
  find("#contact-tip").hidden =
    current.shown.to !== own.karim ||
    Boolean(karim && isActive(karim, state.ledgerTime));
}

/** Forgets what was prepared, since it belongs to another mode. */
function resetPayments(): void {
  for (const account of ACCOUNTS) {
    delete prepared[account];
    payButton(account).textContent = PAY;
    say(payMessage(account), "");
  }
}

function renderResults(): void {
  const outcomes = {
    done: "Paid",
    refused: "Refused",
    unknown: "Sent, result unknown",
    expired: "Never arrived, nothing moved",
    lost: "Too old to check here, open the transaction",
  };
  find("#results-section").hidden = demo.results.length === 0;
  find("#results").replaceChildren(
    ...demo.results.map(({ label, result, refusal, at, hash }) =>
      create(
        "li",
        {},
        create(
          "div",
          {},
          create("div", {}, label),
          create(
            "div",
            { className: "hint" },
            `${outcomes[result]}${refusal ? ` by the contract: ${refusal}` : ""}, ${new Date(at).toLocaleString()}`,
          ),
        ),
        externalLink(explorerUrl("tx", hash), "View transaction"),
      ),
    ),
  );
}

async function refreshBalances(ready: ReadyDemo): Promise<void> {
  const [next, plain] = await Promise.all([
    readWallet(own.wallet),
    balance(usd().address, ready.plain),
  ]);
  state = next;
  const text = (units: bigint) => `${amountText(units, usd().decimals)} USD`;
  find("#truepane-balance").textContent = text(usd().balance);
  find("#plain-balance").textContent = text(plain);
}

function showDemo(ready: ReadyDemo): void {
  for (const [selector, address] of [
    ["#who-truepane", own.wallet],
    ["#who-plain", ready.plain],
    ["#who-karim", own.karim],
    ["#who-stranger", ready.stranger],
  ] as const) {
    find(selector).replaceChildren(externalLink(addressUrl(address), address));
  }
  resetPayments();
  renderMode(ready);
  renderResults();
  find("#setup").hidden = true;
  find("#demo").hidden = false;
}

// --- Payments --------------------------------------------------------------

/**
 * Runs one action at a time: they all send from the same throwaway account, and
 * the mode must not change under a payment.
 */
async function exclusively(
  button: HTMLButtonElement,
  label: string,
  run: () => Promise<void>,
): Promise<void> {
  const others = [
    ...ACCOUNTS.map(payButton),
    refillButton,
    find<HTMLButtonElement>("#restore"),
    ...modeInputs,
  ].filter((control) => control !== button);
  for (const control of others) control.disabled = true;
  try {
    await whileBusy(button, label, run);
  } finally {
    for (const control of others) control.disabled = false;
  }
}

/** Looks up the payments whose result this browser never read. */
async function settleSent(): Promise<void> {
  for (const settled of await settle(demo.results, lookUp)) {
    addResult(demo, settled as Result);
  }
  saveDemo(demo);
  renderResults();
}

function readyText(account: Account): string {
  if (account === "plain") {
    return mode === "healthy"
      ? "Ready. The passkey prompt will show no amount and no payee."
      : "Ready. The passkey prompt will show no amount and no payee, so nothing there tells you about the 500 USD. Confirm to see what is paid.";
  }
  switch (mode) {
    case "healthy":
      return "Ready. The dialog must show 5 USD and the payee listed above.";
    case "honest-dialog":
      return "Ready. The dialog must show 500 USD to an address that is not Karim's. Cancel it there: if you confirm, the wallet pays.";
    case "lying-dialog":
      return "Ready. The dialog will wrongly show 5 USD to Karim. Confirm it to see what the contract does.";
  }
}

async function prepare(account: Account, ready: ReadyDemo): Promise<void> {
  const message = payMessage(account);
  say(message, "");
  try {
    await settleSent();
    const { paid, shown } = plan(ready);
    // The same safeguard as the wallet: a payment that may still arrive is not
    // asked for again.
    const mine = demo.results.filter((result) => result.account === account);
    if (sameUnknown(mine, paymentKey(paid))) {
      say(
        message,
        "The same payment was just sent and may still arrive. Wait a few minutes, then try again. Nothing new was sent.",
        "error",
      );
      return;
    }
    await refreshBalances(ready);
    if (account === "plain") {
      const { site } = state;
      prepared.plain = await prepareCall(
        { id: ready.plain, contacts: [], site },
        paid,
      );
    } else {
      checkPayee(shown.to, state);
      const call = await prepareCall(state, paid);
      prepared.truepane =
        mode === "lying-dialog"
          ? lie(call, shownLines({ paid, shown }, state), state.site)
          : call;
    }
    payButton(account).textContent = OPEN[account];
    say(message, readyText(account));
  } catch (error) {
    sayFailure(message, error);
  }
}

function sayFailure(message: HTMLElement, error: unknown): void {
  if (
    error instanceof WalletError &&
    error.failure.kind === "refused" &&
    error.failure.error.name === "BalanceError" &&
    !error.failure.hash
  ) {
    say(
      message,
      "This account does not hold enough test USD, so nothing was sent. Refill both accounts below, then try again.",
      "error",
    );
    return;
  }
  const { text, details } = explain(error);
  say(message, text, "error", details);
}

/** Signs in the browser, then sends. Returns the hash if it was accepted. */
async function signAndSend(
  account: Account,
  call: PreparedCall,
  ready: ReadyDemo,
  beforeSend: (hash: string) => void,
): Promise<string> {
  const payer = Keypair.fromSecret(own.payerSecret);
  const { requested } = call;
  const assertion =
    account === "plain"
      ? await openPrompt(requested.challenge, ready.credential.id)
      : (await openDialog(requested, own.credential.id)).assertion;
  payButton(account).textContent = "Sending…";
  say(payMessage(account), "Sending it to testnet, about five seconds…");
  return account === "truepane" && mode === "lying-dialog"
    ? sendWithoutSimulation(own.wallet, call, assertion, payer, beforeSend)
    : submitCall(call, assertion, payer, beforeSend);
}

/** Keeps the result here, and in the wallet's own list for its payments. */
function record(result: Result): void {
  addResult(demo, result);
  save();
  if (result.account === "truepane") {
    const { account: _, refusal: __, ...activity } = result;
    syncActivity(own);
    addActivity(own, { ...activity, label: `Demo: ${activity.label}` });
    if (!saveWallet(own)) throw new WalletError({ kind: "storage" });
  }
  renderResults();
}

function forget(hash: string): void {
  demo.results = demo.results.filter((result) => result.hash !== hash);
  saveDemo(demo);
  syncActivity(own);
  own.activity = own.activity.filter((sent) => sent.hash !== hash);
  saveWallet(own);
  renderResults();
}

function paidText(account: Account): string {
  if (mode === "healthy") {
    return account === "truepane"
      ? "Paid 5.00 USD to Karim. The dialog showed it, and the contract checked it."
      : "Paid 5.00 USD to Karim. Only this page showed it.";
  }
  if (account === "plain") {
    return "The stranger received 500.00 USD. This page said 5.00 USD to Karim, the prompt showed no amount, and the signature was valid.";
  }
  return mode === "honest-dialog"
    ? "The stranger received 500.00 USD. The dialog was asked to show it and was confirmed, so the wallet paid."
    : "The contract accepted a lie. This must never happen: please report it.";
}

async function pay(
  account: Account,
  call: PreparedCall,
  ready: ReadyDemo,
): Promise<void> {
  const message = payMessage(account);
  const button = payButton(account);
  const label = `${NAMES[account]}, ${{ healthy: "healthy page", "honest-dialog": "hacked page", "lying-dialog": "hacked page with a lying dialog" }[mode]}: ${mode === "healthy" ? "5.00 USD to Karim" : "500.00 USD to the stranger"}`;
  let sent: Result | null = null;
  const conclude = (result: Result["result"], refusal?: string) => {
    if (sent) record({ ...sent, result, ...(refusal ? { refusal } : {}) });
  };
  say(message, "");
  try {
    const hash = await signAndSend(account, call, ready, (hash) => {
      const payment = paymentKey(call.call);
      const result: Result = {
        account,
        label,
        hash,
        at: new Date().toISOString(),
        result: "unknown",
        expires: call.expires,
        ...(payment ? { payment } : {}),
      };
      record(result);
      sent = result;
    });
    conclude("done");
    say(message, paidText(account), mode === "healthy" ? "success" : "error");
    linkTo(message, hash);
  } catch (error) {
    if (wasCancelled(error)) {
      say(
        message,
        mode === "honest-dialog" && account === "truepane"
          ? "The dialog was closed, so nothing was sent and nothing moved. The page could not hide the 500 USD from it."
          : "The prompt was closed or timed out, or found no passkey. Nothing was sent.",
      );
      return;
    }
    const failure = error instanceof WalletError ? error.failure : null;
    if (failure?.kind === "refused" && failure.hash) {
      const { name, code } = failure.error;
      conclude("refused", `${name} (${code})`);
      say(message, `${explain(error).text} The proof is a failed transaction.`);
      message.dataset.tone = "success";
      linkTo(message, failure.hash);
      return;
    }
    sayFailure(message, error);
    if (!sent) return;
    const { hash } = sent as Result;
    if (failure && !("hash" in failure && failure.hash)) {
      forget(hash);
      return;
    }
    if (failure?.kind === "failed") conclude("refused");
    linkTo(message, hash);
  } finally {
    // An approval serves once: the next payment is prepared again.
    delete prepared[account];
    button.textContent = PAY;
  }
}

function linkTo(message: HTMLElement, hash: string): void {
  message.append(
    " ",
    externalLink(explorerUrl("tx", hash), "View transaction"),
  );
}

function onPay(account: Account): void {
  if (!isReady(demo)) return;
  const ready = demo;
  const call = prepared[account];
  // The browser opens its dialog only right after a click, so preparing and
  // opening take one click each.
  if (!call || !isFresh(call)) {
    exclusively(payButton(account), "Checking…", () => prepare(account, ready));
    return;
  }
  exclusively(payButton(account), "Waiting for the browser…", async () => {
    await pay(account, call, ready);
    // The payment is over: a failed read only leaves the old balances.
    await refreshBalances(ready).catch(() => {});
  });
}

function setMode(next: Mode): void {
  if (!isReady(demo)) return;
  mode = next;
  for (const input of modeInputs) input.checked = input.value === mode;
  resetPayments();
  renderMode(demo);
}

// --- Setup -----------------------------------------------------------------

function createPlain(): void {
  const button = find<HTMLButtonElement>("#create-plain");
  const message = find("#setup-message");
  whileBusy(button, "Creating ordinary account…", async () => {
    try {
      await setUp(own, demo, (text) => say(message, text), save);
      if (!isReady(demo)) return;
      await refreshBalances(demo);
      showDemo(demo);
      find("#mode-title").tabIndex = -1;
      find("#mode-title").focus();
    } catch (error) {
      if (wasCancelled(error)) {
        say(
          message,
          "The passkey prompt was closed or timed out, so nothing was created. Try again when ready.",
          "error",
        );
        return;
      }
      if (demo.credential) button.textContent = "Resume creation";
      const { text, details } = explain(error);
      say(message, `${text} Finished steps are kept.`, "error", details);
    }
  });
}

function refillBoth(): void {
  if (!isReady(demo)) return;
  const ready = demo;
  const message = find("#refill-message");
  exclusively(refillButton, "Refilling…", async () => {
    try {
      say(message, "");
      await refill(own, ready.plain);
      await refreshBalances(ready);
      say(message, "Both accounts hold at least 1,000 test USD.", "success");
    } catch (error) {
      sayFailure(message, error);
    }
  });
}

/** Reads the wallet, then shows the demo or its setup. */
async function open(): Promise<void> {
  const message = find("#demo-message");
  find("#demo-retry").hidden = true;
  try {
    state = await readWallet(own.wallet);
    if (isReady(demo)) {
      await refreshBalances(demo);
      showDemo(demo);
      await settleSent();
    } else {
      find("#setup").hidden = false;
      if (demo.credential) {
        find("#create-plain").textContent = "Resume creation";
      }
    }
    say(message, "");
  } catch (error) {
    const { text, details } = explain(error);
    say(message, text, "error", details);
    find("#demo-retry").hidden = false;
  }
}

async function start(): Promise<void> {
  const message = find("#demo-message");
  const saved = loadWallet();
  const support = await checkSupport();
  const leave = find("#demo-leave");
  if (!support.ok) {
    say(message, support.message, "error", support.details);
    leave.hidden = false;
    return;
  }
  if (!saved?.wallet || !saved.karim) {
    say(
      message,
      "This demo attacks your own test wallet. Create one first, then come back here.",
    );
    leave.hidden = false;
    return;
  }
  own = { ...saved, wallet: saved.wallet, karim: saved.karim };
  demo = loadDemo(own.wallet);
  for (const account of ACCOUNTS) {
    payButton(account).addEventListener("click", () => onPay(account));
  }
  for (const input of modeInputs) {
    input.addEventListener("change", () => setMode(input.value as Mode));
  }
  find("#restore").addEventListener("click", () => {
    setMode("healthy");
    // The banner is gone, and the focus with it.
    modeInputs[0]?.focus();
  });
  find("#create-plain").addEventListener("click", createPlain);
  refillButton.addEventListener("click", refillBoth);
  find("#retry").addEventListener("click", () =>
    whileBusy(find("#retry"), "Trying again…", open),
  );
  await open();
}

start();
