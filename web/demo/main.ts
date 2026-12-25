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
  walletProblem,
} from "../src/wallet/store";
import { lie, type Mode, planPayment, shownLines } from "./attack";
import { sendWithoutSimulation } from "./force";
import { openPrompt, openStranger, refill, setUp } from "./plain";
import {
  addResult,
  type Demo,
  loadDemo,
  type Result,
  saveDemo,
  syncResults,
} from "./store";

type Account = Result["account"];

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

/**
 * `WrongPayee`, the only refusal this lie can get: it names Karim for a payment
 * to the stranger, and the contract compares the payee before the amount. The
 * code alone proves nothing, since an honest payment can get it too, for example
 * when a contact changes meanwhile. It counts only in the lying mode.
 */
const LIE_CODE = 147;

const payButton = (account: Account) =>
  find<HTMLButtonElement>(`#${account}-pay`);
const payMessage = (account: Account) => find(`#${account}-message`);
const refillButton = find<HTMLButtonElement>("#refill");
const createButton = find<HTMLButtonElement>("#create-plain");
const modeInputs = [
  ...document.querySelectorAll<HTMLInputElement>('input[name="mode"]'),
];

let own: SavedWallet & { wallet: string; karim: string };
let demo: Demo;
let state: WalletState;
let mode: Mode = "healthy";
/** What each account is ready to sign, until the mode changes. */
const prepared: Partial<Record<Account, PreparedCall>> = {};

function usd(wallet = state) {
  const token = wallet.tokens.find(({ currency }) => currency === "USD");
  if (!token) throw new Error("This wallet has no test USD");
  return token;
}

function plan() {
  if (!demo.stranger) throw new Error("The stranger has no account yet");
  return planPayment(mode, usd(), own.karim, demo.stranger);
}

function save(): void {
  const problem = saveDemo(own, demo);
  if (problem) throw new WalletError({ kind: problem });
}

/** Stops a tab whose wallet was removed or replaced by another tab. */
function refuseReplaced(): void {
  if (walletProblem(own) === "wallet-replaced") {
    throw new WalletError({ kind: "wallet-replaced" });
  }
}

/** The lines Truepane's dialog is asked to show in this mode. */
function askedLines(): string[] {
  // The stranger's account is opened by the first attack.
  if (mode === "honest-dialog" && !demo.stranger) {
    return ["USD 500.00", "The stranger's address, in two halves"];
  }
  const said = planPayment("healthy", usd(), own.karim, "");
  const { payeeName, instrument, total } = shownLines(
    mode === "honest-dialog" ? plan() : said,
    state,
  );
  return [
    `${total.currency} ${total.value}`,
    payeeName,
    `${instrument.displayName}: ${instrument.details}`,
  ];
}

// --- Rendering -------------------------------------------------------------

function renderMode(): void {
  const hacked = mode !== "healthy";
  const banner = find("#hacked");
  // Shown first, so that the text is announced once the region exists.
  banner.hidden = !hacked;
  find("#hacked-text").textContent = !hacked
    ? ""
    : mode === "lying-dialog"
      ? "Demo: this page is hacked. It lies about the payment, and asks the payment dialog to lie too."
      : "Demo: this page is hacked. It lies about the payment.";
  document.title = `${hacked ? "Hacked (demo)" : "Hacked-page demo"} · Truepane`;

  find("#behind-paid").textContent = hacked
    ? "500.00 USD to a stranger"
    : "5.00 USD to Karim";
  find("#behind-shown").replaceChildren(
    ...askedLines().map((line) => create("div", {}, line)),
  );
  const karim = state.contacts.find(({ address }) => address === own.karim);
  find("#contact-tip").hidden =
    mode === "honest-dialog" ||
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
    refused: "Refused, for a reason not read here",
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
            `${refusal ? `Refused by the contract: ${refusal}` : outcomes[result]}, ${new Date(at).toLocaleString()}`,
          ),
        ),
        externalLink(explorerUrl("tx", hash), "View transaction"),
      ),
    ),
  );
}

async function refreshBalances(): Promise<void> {
  const [next, plain] = await Promise.all([
    readWallet(own.wallet),
    demo.plain ? balance(usd().address, demo.plain) : null,
  ]);
  state = next;
  const text = (units: bigint) => `${amountText(units, usd().decimals)} USD`;
  find("#truepane-balance").textContent = text(usd().balance);
  if (plain !== null) find("#plain-balance").textContent = text(plain);
}

/** Shows which accounts exist, and what can be done with them. */
function renderAccounts(): void {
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

function showDemo(): void {
  renderAccounts();
  resetPayments();
  renderMode();
  renderResults();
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
    createButton,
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
  syncResults(own, demo);
  const settled = await settle(demo.results, lookUp);
  syncResults(own, demo);
  for (const result of settled) addResult(demo, result as Result);
  // Not saved, a result is only looked up again next time.
  saveDemo(own, demo);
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
      return "Ready. The dialog must show 5 USD and the payee listed below.";
    case "honest-dialog":
      return "Ready. The dialog must show 500 USD to an address that is not Karim's. Cancel it there: if you confirm, the wallet pays.";
    case "lying-dialog":
      return "Ready. The dialog is asked to show 5 USD to Karim. Confirm it to see what the contract does.";
  }
}

async function prepare(account: Account): Promise<void> {
  const message = payMessage(account);
  say(message, "");
  try {
    refuseReplaced();
    await settleSent();
    if (!demo.stranger && mode !== "healthy") {
      say(message, "First attack: opening the stranger's test account…");
      await openStranger(own, demo, save);
      renderAccounts();
      renderMode();
    }
    const { paid, shown } =
      mode === "healthy" ? planPayment(mode, usd(), own.karim, "") : plan();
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
    await refreshBalances();
    if (account === "plain") {
      if (!demo.plain) throw new Error("The ordinary account does not exist");
      const { site } = state;
      prepared.plain = await prepareCall(
        { id: demo.plain, contacts: [], site },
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
      "This account does not hold enough test USD, so nothing was sent. Refill it below, then try again.",
      "error",
    );
    return;
  }
  if (
    error instanceof WalletError &&
    error.failure.kind === "unknown-outcome"
  ) {
    say(
      message,
      "The transaction was sent but testnet did not answer in time. Its result is looked up again when you pay or reload this page.",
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
  beforeSend: (hash: string) => void,
): Promise<string> {
  const payer = Keypair.fromSecret(own.payerSecret);
  const { requested } = call;
  refuseReplaced();
  const assertion =
    account === "plain"
      ? await openPrompt(requested.challenge, demo.credential?.id ?? "")
      : (await openDialog(requested, own.credential.id)).assertion;
  payButton(account).textContent = "Sending…";
  say(payMessage(account), "Sending it to testnet, about five seconds…");
  return account === "truepane" && mode === "lying-dialog"
    ? sendWithoutSimulation(own.wallet, call, assertion, payer, beforeSend)
    : submitCall(call, assertion, payer, beforeSend);
}

/** Keeps the result here, and in the wallet's own list for its payments. */
function record(result: Result): void {
  syncResults(own, demo);
  addResult(demo, result);
  renderResults();
  save();
  if (result.account === "truepane") {
    const { account: _, refusal: __, ...activity } = result;
    syncActivity(own);
    addActivity(own, { ...activity, label: `Demo: ${activity.label}` });
    const problem = saveWallet(own);
    if (problem) throw new WalletError({ kind: problem });
  }
}

function forget(hash: string): void {
  syncResults(own, demo);
  demo.results = demo.results.filter((result) => result.hash !== hash);
  saveDemo(own, demo);
  syncActivity(own);
  own.activity = own.activity.filter((sent) => sent.hash !== hash);
  saveWallet(own);
  renderResults();
}

function paidText(account: Account): string {
  if (mode === "healthy") {
    return account === "truepane"
      ? "Paid 5.00 USD to Karim. The dialog was asked to show it, and the contract checked it."
      : "Paid 5.00 USD to Karim. Only this page showed it.";
  }
  if (account === "plain") {
    return "The stranger received 500.00 USD. This page said 5.00 USD to Karim, the prompt showed no amount, and the signature was valid.";
  }
  return mode === "honest-dialog"
    ? "The stranger received 500.00 USD. The dialog was asked to show it and was confirmed, so the wallet paid."
    : "The contract accepted a lie. This must never happen: please report it.";
}

async function pay(account: Account, call: PreparedCall): Promise<void> {
  const message = payMessage(account);
  const button = payButton(account);
  const label = `${NAMES[account]}, ${{ healthy: "healthy page", "honest-dialog": "hacked page", "lying-dialog": "hacked page with a lying dialog" }[mode]}: ${mode === "healthy" ? "5.00 USD to Karim" : "500.00 USD to the stranger"}`;
  let sent: Result | null = null;
  const conclude = (result: Result["result"], refusal?: string) => {
    if (!sent) return;
    try {
      record({ ...sent, result, ...(refusal ? { refusal } : {}) });
    } catch {
      // It was sent, so what happened matters more than this. The stored result
      // stays unknown and is looked up later.
    }
  };
  say(message, "");
  try {
    const hash = await signAndSend(account, call, (hash) => {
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
      // First, so that a result which could not be stored is forgotten below.
      sent = result;
      record(result);
    });
    conclude("done");
    say(message, paidText(account), mode === "healthy" ? "success" : "error");
    linkTo(message, hash);
  } catch (error) {
    if (wasCancelled(error)) {
      say(
        message,
        `The prompt was closed or timed out, or found no passkey. Nothing was sent.${
          mode === "honest-dialog" && account === "truepane"
            ? " If the dialog opened, it was asked to show the 500 USD that this page hides."
            : ""
        }`,
      );
      return;
    }
    const failure = error instanceof WalletError ? error.failure : null;
    if (failure?.kind === "refused" && failure.hash) {
      const { name, code } = failure.error;
      const caught =
        account === "truepane" && mode === "lying-dialog" && code === LIE_CODE;
      const reason = `${name} (${code})`;
      conclude("refused", caught ? reason : `${reason}, unexpected`);
      const { text } = explain(error);
      if (caught) {
        say(message, `${text} The proof is a failed transaction.`, "success");
      } else {
        say(
          message,
          `Unexpected failure, which proves nothing: it is not the refusal expected for this lie. ${text}`,
          "error",
          `${reason}, ${account}, ${mode}, ${failure.hash}`,
        );
      }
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
  const call = prepared[account];
  // The browser opens its dialog only right after a click, so preparing and
  // opening take one click each.
  if (!call || !isFresh(call)) {
    exclusively(payButton(account), "Checking…", () => prepare(account));
    return;
  }
  exclusively(payButton(account), "Waiting for the browser…", async () => {
    await pay(account, call);
    // The payment is over: a failed read only leaves the old balances.
    await refreshBalances().catch(() => {});
  });
}

function setMode(next: Mode): void {
  mode = next;
  for (const input of modeInputs) input.checked = input.value === mode;
  resetPayments();
  renderMode();
}

// --- Setup -----------------------------------------------------------------

function createPlain(): void {
  const message = find("#setup-message");
  exclusively(createButton, "Creating ordinary account…", async () => {
    try {
      refuseReplaced();
      await setUp(own, demo, (text) => say(message, text), save);
      await refreshBalances();
      say(message, "");
      renderAccounts();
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
      const { text, details } = explain(error);
      say(message, `${text} Finished steps are kept.`, "error", details);
    }
  });
}

function refillAccounts(): void {
  const message = find("#refill-message");
  exclusively(refillButton, "Refilling…", async () => {
    try {
      say(message, "");
      refuseReplaced();
      await refill(own, demo.plain);
      await refreshBalances();
      say(
        message,
        `${demo.plain ? "Both accounts hold" : "The wallet holds"} at least 1,000 test USD.`,
        "success",
      );
    } catch (error) {
      sayFailure(message, error);
    }
  });
}

/** Reads the wallet, then shows the demo. */
async function open(): Promise<void> {
  const message = find("#demo-message");
  find("#demo-retry").hidden = true;
  try {
    state = await readWallet(own.wallet);
    await refreshBalances();
    showDemo();
    say(message, "");
    await settleSent();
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
  if (!support.ok) {
    // Not an error: the recorded run shows here what this browser cannot play.
    const tone = support.details ? "error" : "neutral";
    say(message, support.message, tone, support.details);
    find("#demo-recorded").hidden = false;
    return;
  }
  if (!saved?.wallet || !saved.karim) {
    say(
      message,
      "This demo attacks your own test wallet. Create one first, then come back here.",
    );
    find("#demo-leave").hidden = false;
    find("#demo-recorded").hidden = false;
    // Here the main action is to create a wallet.
    find("#recorded-refused").classList.add("secondary");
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
    modeInputs.find(({ checked }) => checked)?.focus();
  });
  createButton.addEventListener("click", createPlain);
  refillButton.addEventListener("click", refillAccounts);
  find("#retry").addEventListener("click", () =>
    whileBusy(find("#retry"), "Trying again…", open),
  );
  await open();
}

start();
