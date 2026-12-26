/** Wallet page: balance, payment, contacts and recovery. */
import { Keypair, StrKey } from "@stellar/stellar-sdk/base";
import type { Support } from "../../spc/browser";
import {
  addressProblem,
  cleanAddress,
  shortAddress,
} from "../../wallet/address";
import { amountText, parseAmount } from "../../wallet/amount";
import { lookUp, readWallet, type WalletState } from "../../wallet/chain";
import type { Contact } from "../../wallet/display";
import { WalletError } from "../../wallet/errors";
import { nameProblem } from "../../wallet/names";
import { addressUrl, explorerUrl } from "../../wallet/network";
import { APPROVAL_LIFE, checkPayee } from "../../wallet/payee";
import { nextRead } from "../../wallet/refresh";
import {
  LIFETIME_LEDGERS,
  paymentKey,
  refuseTwin,
  type SentBefore,
  sentBefore,
  settle,
} from "../../wallet/sent";
import {
  type Activity,
  addActivity,
  forgetWallet,
  type SavedWallet,
  saveWallet,
  syncActivity,
  walletProblem,
} from "../../wallet/store";
import {
  checkField,
  choose,
  create,
  externalLink,
  find,
  keepDraft,
  say,
  setFieldError,
  whileBusy,
} from "../dom";
import { explain, failureText } from "../messages";
import { type Approval, review } from "../review";

/** What the page needs to show a wallet. */
export interface WalletPage {
  id: string;
  /** The wallet as saved here, or null when it is only looked at. */
  own: (SavedWallet & { wallet: string }) | null;
  support: Support;
}

const OTHER = "other";

const payTo = find<HTMLSelectElement>("#pay-to");
const payAddress = find<HTMLInputElement>("#pay-address");
const payAmount = find<HTMLInputElement>("#pay-amount");
const payToken = find<HTMLSelectElement>("#pay-token");
const contactName = find<HTMLInputElement>("#contact-name");
const contactAddress = find<HTMLInputElement>("#contact-address");

let page: WalletPage;
let state: WalletState | null = null;
/** Browser time when `state` was read, in milliseconds. */
let readAt = 0;
let reading = false;
/** Browser time when the last read ended, whatever its result. */
let triedAt = 0;
/** Reads that failed since the last success. */
let failures = 0;
/** The contract is not there or is not a wallet: reading again is useless. */
let gone = false;

const canApprove = () => page.own !== null && page.support.ok;

/** Whether another tab removed this wallet, or stored another one. */
const isReplaced = () =>
  page.own !== null && walletProblem(page.own) === "wallet-replaced";

/** Ledger time now, estimated from the last read. In seconds. */
function ledgerNow(): number {
  return (state?.ledgerTime ?? 0) + (Date.now() - readAt) / 1000;
}

/** Writes a duration in its largest exact unit. */
function duration(seconds: number): string {
  for (const [unit, length] of [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ] as const) {
    if (seconds >= length && seconds % length === 0) {
      const count = seconds / length;
      return `${count} ${unit}${count === 1 ? "" : "s"}`;
    }
  }
  return `${seconds} seconds`;
}

/** Seconds before a contact is shown by name, by the last ledger read. */
function secondsLeft(contact: Contact): number {
  if (!state || contact.activeAt <= state.ledgerTime) return 0;
  return Math.max(1, Math.ceil(contact.activeAt - ledgerNow()));
}

function waitText(seconds: number): string {
  if (seconds < 120) return `in ${seconds} s`;
  if (seconds < 7_200) return `in ${Math.ceil(seconds / 60)} min`;
  return `on ${new Date(Date.now() + seconds * 1000).toLocaleString()}`;
}

function setLink(selector: string, href: string, text: string): void {
  find(selector).replaceChildren(externalLink(href, text));
}

// --- Rendering -------------------------------------------------------------

function renderBalances(wallet: WalletState): void {
  find("#balances").replaceChildren(
    ...wallet.tokens.map((token) =>
      create(
        "li",
        {},
        create("span", {}, `Test ${token.currency}`),
        create(
          "span",
          { className: "amount" },
          `${amountText(token.balance, token.decimals)} ${token.currency}`,
        ),
      ),
    ),
  );
}

function renderPayForm(wallet: WalletState): void {
  find("#pay").hidden = !canApprove();
  const options = [
    ...wallet.contacts.map((contact) => ({
      value: contact.address,
      text: contact.name,
    })),
    { value: OTHER, text: "Another address" },
  ];
  setOptions(payTo, options, OTHER);
  setOptions(
    payToken,
    wallet.tokens.map(({ address, currency }) => ({
      value: address,
      text: currency,
    })),
  );
  find("#pay-address-field").hidden = payTo.value !== OTHER;
}

/** Says that a choice is gone, so that nothing else is taken for it. */
function sayMissing(select: HTMLSelectElement): void {
  setFieldError(
    select,
    select === payTo
      ? "The contact chosen before is no longer in your contacts. Choose who to pay again."
      : "The token chosen before is not in this wallet. Choose one.",
  );
}

/**
 * Replaces the options only when they change, to keep an open list open. When
 * the chosen one is gone, the fallback is chosen rather than another payee.
 */
function setOptions(
  select: HTMLSelectElement,
  options: { value: string; text: string }[],
  fallback = "",
): void {
  const key = JSON.stringify(options);
  if (select.dataset.options === key) return;
  const { value } = select;
  select.dataset.options = key;
  if (fallback) select.dataset.fallback = fallback;
  select.replaceChildren(...options.map((option) => create("option", option)));
  if (value && !choose(select, value)) sayMissing(select);
}

function renderContacts(wallet: WalletState): void {
  find("#contact-delay").textContent = duration(wallet.contactDelay);
  find("#contacts-empty").hidden = wallet.contacts.length > 0;
  find("#contact-form").hidden = !canApprove();
  const list = find("#contacts");
  list.hidden = wallet.contacts.length === 0;
  const key = JSON.stringify([wallet.contacts, canApprove()]);
  // Rebuilding the rows would take the focus away from their buttons.
  if (list.dataset.contacts === key) return;
  list.dataset.contacts = key;
  list.replaceChildren(
    ...wallet.contacts.map((contact) => {
      const row = create(
        "li",
        {},
        create(
          "div",
          {},
          create("strong", {}, contact.name),
          create("span", { className: "hint contact-state" }),
          create("div", { className: "address" }, contact.address),
        ),
      );
      row.dataset.address = contact.address;
      if (canApprove()) {
        const remove = create(
          "button",
          { type: "button", className: "secondary" },
          "Remove",
        );
        remove.setAttribute("aria-label", `Remove contact ${contact.name}`);
        remove.addEventListener("click", () => removeContact(remove, contact));
        row.append(remove);
      }
      return row;
    }),
  );
}

/** Updates the countdowns, once a second. */
function renderDelays(): void {
  if (!state) return;
  for (const contact of state.contacts) {
    const status = document.querySelector(
      `#contacts [data-address="${contact.address}"] .contact-state`,
    );
    const left = secondsLeft(contact);
    if (status) {
      status.textContent =
        left > 0 ? `Pending: active ${waitText(left)}` : "Active";
    }
  }
}

function renderRecovery(wallet: WalletState): void {
  const { recovery } = wallet;
  const alert = find("#recovery-alert");
  // Written only when it changes: a screen reader reads the alert each time.
  const text = recovery ? recoveryWarning(recovery) : "";
  if (find("#recovery-alert-text").textContent !== text) {
    find("#recovery-alert-text").textContent = text;
  }
  alert.hidden = !recovery;
  find("#cancel-recovery").hidden = !canApprove();
  find("#recovery-state").textContent = recovery
    ? "In progress, see the top of the page"
    : "None in progress";
  find("#recovery-delay").textContent = duration(wallet.recoveryDelay);
  find("#recovery-text").textContent =
    "If the passkey is lost, the recovery address can move the funds to another address. It must announce it first, and the owner can cancel until the delay has passed. It can do nothing else. This app only cancels a recovery: starting or finishing one takes the Stellar command line, and this wallet's address. Keep the address with the recovery key.";
  setLink(
    "#recovery-link",
    addressUrl(wallet.recoveryAddress),
    wallet.recoveryAddress,
  );
}

function recoveryWarning({ to, readyAt }: { to: string; readyAt: bigint }) {
  const ready = Number(readyAt) <= (state?.ledgerTime ?? 0);
  const time = new Date(Number(readyAt) * 1000).toLocaleString();
  return `The recovery address can move all the funds to ${to} ${ready ? "at any moment" : `from ${time}`}. If the owner did not ask for this, it must be cancelled.`;
}

function renderActivity(): void {
  const { own } = page;
  find("#activity-section").hidden = !own || own.activity.length === 0;
  const results = {
    done: "Done",
    refused: "Refused by the contract",
    unknown: "Sent, result unknown",
    expired: "Never arrived, nothing moved",
    lost: "Too old to check here, open the transaction",
  };
  find("#activity").replaceChildren(
    ...(own?.activity ?? []).map(({ label, hash, at, result }) =>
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
            `${results[result]}, ${new Date(at).toLocaleString()}`,
          ),
        ),
        externalLink(explorerUrl("tx", hash), "View transaction"),
      ),
    ),
  );
}

function render(): void {
  if (!state) return;
  renderBalances(state);
  renderPayForm(state);
  renderContacts(state);
  renderDelays();
  renderRecovery(state);
  renderActivity();
}

// --- Reading ---------------------------------------------------------------

/** Reads the wallet again. An error keeps the last values, with their time. */
async function refresh(): Promise<void> {
  if (reading) return;
  reading = true;
  const message = find("#wallet-message");
  try {
    state = await readWallet(page.id);
    readAt = Date.now();
    failures = 0;
    gone = false;
    const replaced = isReplaced();
    say(
      message,
      replaced ? failureText({ kind: "wallet-replaced" }) : "",
      replaced ? "error" : undefined,
    );
    find("#wallet-title").textContent = "Test wallet";
    find("#wallet-note").hidden = canApprove();
    find("#wallet-retry").hidden = true;
    find("#wallet-body").hidden = false;
    render();
    restoreDrafts();
  } catch (error) {
    failures += 1;
    showReadError(message, error);
  } finally {
    reading = false;
    triedAt = Date.now();
    find("#wallet-loading").hidden = true;
  }
}

function showReadError(message: HTMLElement, error: unknown): void {
  const kind = error instanceof WalletError ? error.failure.kind : null;
  gone = kind === "wallet-missing" || kind === "not-a-wallet";
  const lost = gone && page.own !== null;
  const { text, details } = explain(error);
  const old =
    state && !gone
      ? ` Showing the values of ${new Date(readAt).toLocaleTimeString()}.`
      : "";
  say(
    message,
    lost
      ? "Testnet has no wallet at this address. The network is erased a few times a year, and everything on it is lost. Try again to be sure, before you remove it."
      : text + old,
    "error",
    details,
  );
  if (gone) {
    find("#wallet-title").textContent = "Wallet not found";
    find("#wallet-note").hidden = true;
  }
  find("#wallet-retry").hidden = false;
  find("#retry").hidden = kind === "not-a-wallet";
  find("#forget-gone").hidden = !lost;
  find("#wallet-leave").hidden = page.own !== null;
  find("#wallet-body").hidden = !state || gone;
}

/** Reads again because the person asked. */
async function retry(): Promise<void> {
  failures = 0;
  await refresh();
  // The button is gone when the read succeeded, and the focus with it.
  if (find("#wallet-retry").hidden) find("#wallet-title").focus();
  await settleSent();
}

function leave(): void {
  if (page.own) forgetWallet(page.own);
  location.assign("./");
}

/** Reads again when it is time: see {@link nextRead}. */
function tick(): void {
  if (document.hidden) return;
  renderDelays();
  const due = state?.contacts.some(
    (contact) =>
      contact.activeAt > (state?.ledgerTime ?? 0) &&
      contact.activeAt <= ledgerNow(),
  );
  const wait = gone ? null : nextRead(failures, Boolean(due));
  if (wait !== null && Date.now() - triedAt > wait) {
    refresh().then(settleSent);
  }
}

/**
 * Looks up the transactions whose result is unknown. A payment found to have
 * arrived is removed from the form, where a reload had brought it back.
 */
async function settleSent(): Promise<Activity[]> {
  const { own } = page;
  // Before the first read, the form does not hold its draft yet, and a payment
  // that arrived could not be removed from it.
  if (!own || !state) return [];
  syncActivity(own);
  const settled = await settle(own.activity, lookUp);
  if (settled.length === 0) return [];
  syncActivity(own);
  for (const activity of settled) addActivity(own, activity);
  saveWallet(own);
  renderActivity();
  for (const { payment, result, label, at } of settled) {
    if (result !== "done" || !payment) continue;
    if (payment === draftedPayment()) clearPayment();
    say(
      find("#pay-message"),
      `"${label}", sent at ${new Date(at).toLocaleTimeString()}, has arrived. Do not send it again.`,
      "success",
    );
  }
  return settled;
}

// --- Actions ---------------------------------------------------------------

type Request = Pick<
  Approval,
  "title" | "success" | "label" | "call" | "check"
> & {
  /** Which payment it is, so that it is not sent twice by mistake. */
  payment?: string | undefined;
  /** Runs after the transaction succeeded. */
  onDone?: () => void;
};

/** Tells the person why the same payment is not asked for now. */
function sentBeforeText({ reason, sent }: SentBefore): string {
  const time = new Date(sent.at).toLocaleTimeString();
  switch (reason) {
    case "pending": {
      const minutes = Math.ceil((LIFETIME_LEDGERS * 5) / 60) + 1;
      return `This same payment was sent at ${time} and may still arrive. If it does not, you can send it again about ${minutes} minutes after that time. Nothing new was sent.`;
    }
    case "arrived":
      return `This same payment, sent at ${time}, has arrived. Nothing new was sent.`;
    case "lost":
      return `This same payment was sent on ${new Date(sent.at).toLocaleString()}, too long ago to check here, and it may have arrived. Open it in the list of transactions first. If it did not arrive, review the payment again.`;
  }
}

/** One approval at a time: a second would replace the lines being read. */
let asking = false;

/** Prepares an approval, or says next to the button why it is refused. */
function ask(
  button: HTMLButtonElement,
  message: HTMLElement,
  { onDone, payment, ...request }: Request,
): Promise<void> {
  if (asking) {
    say(message, "Another check is running. Wait for it to finish.");
    return Promise.resolve();
  }
  asking = true;
  return whileBusy(button, "Checking…", async () => {
    const { own } = page;
    if (!own) return;
    say(message, "");
    const refuseReplaced = () => {
      if (isReplaced()) throw new WalletError({ kind: "wallet-replaced" });
    };
    try {
      refuseReplaced();
      const before = await sentBefore(own, payment, settleSent);
      if (before) {
        renderActivity();
        say(message, sentBeforeText(before), "error");
        return;
      }
      const started = Date.now();
      await review({
        ...request,
        walletId: own.wallet,
        payer: Keypair.fromSecret(own.payerSecret),
        credentialId: own.credential.id,
        refuseTwin: () => {
          refuseReplaced();
          refuseTwin(own, payment, started);
        },
        record: (activity) => {
          // The last moment before sending: another tab may have been faster.
          if (activity.result === "unknown") {
            refuseTwin(own, payment, started);
          }
          syncActivity(own);
          addActivity(own, activity);
          const problem = saveWallet(own);
          renderActivity();
          if (activity.result === "unknown") {
            if (problem) throw new WalletError({ kind: problem });
            return;
          }
          if (activity.result === "done") onDone?.();
          refresh();
        },
        forget: (hash) => {
          syncActivity(own);
          own.activity = own.activity.filter((sent) => sent.hash !== hash);
          saveWallet(own);
          renderActivity();
        },
      });
    } catch (error) {
      const { text, details } = explain(error);
      say(message, text, "error", details);
    }
  }).finally(() => {
    asking = false;
  });
}

/**
 * Says why a contact cannot be paid yet. Near the end of its delay, the page
 * cannot know whether the contract will expect the name or the address.
 */
function waitProblem(address: string): string | null {
  const contact = state?.contacts.find((other) => other.address === address);
  const left = contact ? secondsLeft(contact) : 0;
  return contact && left > 0 && left < APPROVAL_LIFE
    ? `${contact.name} is a new contact: pay ${waitText(left)}, once the wallet knows this name.`
    : null;
}

const checkPayAddress = checkField(payAddress, () => {
  const address = cleanAddress(payAddress.value);
  return addressProblem(address, page.id) ?? waitProblem(address);
});
const chosenToken = () =>
  state?.tokens.find(({ address }) => address === payToken.value);
const parsedAmount = () =>
  parseAmount(payAmount.value, chosenToken()?.decimals ?? 0);
const checkPayAmount = checkField(payAmount, () => {
  const amount = parsedAmount();
  if (!amount.ok) return amount.message;
  const token = chosenToken();
  return token && amount.units > token.balance
    ? `Enter at most ${amountText(token.balance, token.decimals)} ${token.currency}, what the wallet holds.`
    : null;
});

/** Runs every check and goes to the first field to correct. */
function firstWrong(
  checks: [HTMLElement, () => boolean][],
): HTMLElement | undefined {
  return (
    checks.map(([field, check]) => (check() ? null : field)).find(Boolean) ??
    undefined
  );
}

/** The payment now in the form, or undefined when it is not complete. */
function draftedPayment(): string | undefined {
  const amount = parsedAmount();
  const token = chosenToken();
  if (!amount.ok || !token) return undefined;
  const to =
    payTo.value === OTHER ? cleanAddress(payAddress.value) : payTo.value;
  return paymentKey({ kind: "pay", token, to, units: amount.units });
}

function clearPayment(): void {
  clearPayDraft();
  payAmount.value = "";
  payAddress.value = "";
}

function submitPayment(): void {
  const toContact = payTo.value !== OTHER;
  const wrong = firstWrong([
    toContact
      ? [
          payTo,
          () => {
            const problem = waitProblem(payTo.value);
            setFieldError(payTo, problem);
            return problem === null;
          },
        ]
      : [
          payAddress,
          () => {
            const valid = checkPayAddress();
            // The address is the payee now: nothing is left to choose again.
            if (valid) setFieldError(payTo, null);
            return valid;
          },
        ],
    [payAmount, checkPayAmount],
  ]);
  const amount = parsedAmount();
  const token = chosenToken();
  if (!token) {
    setFieldError(payToken, "Choose a token.");
    payToken.focus();
    return;
  }
  if (wrong || !amount.ok) {
    wrong?.focus();
    return;
  }
  const to = toContact ? payTo.value : cleanAddress(payAddress.value);
  const name = state?.contacts.find(({ address }) => address === to)?.name;
  const payment = `${amountText(amount.units, token.decimals)} ${token.currency} to ${name ?? "an address"}`;
  ask(find("#pay-review"), find("#pay-message"), {
    title: `Pay ${payment}`,
    success: `Paid ${payment}.`,
    label: `Pay ${payment}`,
    call: () => ({ kind: "pay", token, to, units: amount.units }),
    check: (wallet) => checkPayee(to, wallet),
    payment: paymentKey({ kind: "pay", token, to, units: amount.units }),
    onDone: clearPayment,
  });
}

const checkContactName = checkField(contactName, () =>
  nameProblem(
    contactName.value.trim(),
    state?.contacts.map(({ name }) => name) ?? [],
  ),
);
const checkContactAddress = checkField(contactAddress, () => {
  const address = cleanAddress(contactAddress.value);
  const known = state?.contacts.find((other) => other.address === address);
  return (
    addressProblem(address, page.id) ??
    (known ? `This address is already your contact ${known.name}.` : null)
  );
});

function submitContact(): void {
  const wrong = firstWrong([
    [contactName, checkContactName],
    [contactAddress, checkContactAddress],
  ]);
  if (wrong) {
    wrong.focus();
    return;
  }
  const name = contactName.value.trim();
  const address = cleanAddress(contactAddress.value);
  const delay = duration(state?.contactDelay ?? 0);
  ask(find("#contact-review"), find("#contact-message"), {
    title: `Add contact ${name}`,
    success: `${name} is added and can be paid by name in ${delay}.`,
    label: `Add contact ${name}`,
    call: ({ revision }) => ({ kind: "add-contact", name, address, revision }),
    onDone: () => {
      clearContactDraft();
      contactName.value = "";
      contactAddress.value = "";
    },
  });
}

function removeContact(button: HTMLButtonElement, contact: Contact): void {
  const { name, address } = contact;
  ask(button, find("#contacts-message"), {
    title: `Remove contact ${name}`,
    success: `${name} is removed. Payments to this address show it in full again.`,
    label: `Remove contact ${name}`,
    call: ({ revision }) => ({
      kind: "remove-contact",
      name,
      address,
      revision,
    }),
  });
}

function cancelRecovery(): void {
  const recovery = state?.recovery;
  if (!recovery) return;
  ask(find("#cancel-recovery"), find("#cancel-message"), {
    title: "Cancel the recovery",
    success: "The recovery is cancelled. The funds stay in this wallet.",
    label: "Cancel recovery",
    // The one that was read on the page, so that another is never cancelled
    // in its place: the contract refuses if it changed.
    call: () => ({ kind: "cancel-recovery", ...recovery }),
  });
}

/** Fills the payment form with the demo's payment. */
function fillPayment(): void {
  const karim = page.own?.karim;
  const usd = state?.tokens.find(({ currency }) => currency === "USD");
  if (!karim || !usd) return;
  const contact = state?.contacts.some(({ address }) => address === karim);
  payTo.value = contact ? karim : OTHER;
  payAddress.value = contact ? "" : karim;
  payAmount.value = "5.00";
  payToken.value = usd.address;
  afterFilling(find("#pay-form"), [payTo, payAddress, payAmount, payToken]);
  find("#pay-address-field").hidden = Boolean(contact);
  find("#pay-review").focus();
}

function fillContact(): void {
  contactName.value = "Karim";
  contactAddress.value = page.own?.karim ?? "";
  afterFilling(find("#contact-form"), [contactName, contactAddress]);
  find("#contact-review").focus();
}

function afterFilling(
  form: HTMLElement,
  fields: (HTMLInputElement | HTMLSelectElement)[],
): void {
  for (const field of fields) setFieldError(field, null);
  form.dispatchEvent(new Event("input"));
}

let clearPayDraft = () => {};
let clearContactDraft = () => {};
let draftsRestored = false;

/** Brings the drafts back, once the lists they choose from are known. */
function restoreDrafts(): void {
  if (draftsRestored) return;
  draftsRestored = true;
  const { id } = page;
  clearPayDraft = keepDraft(
    find("#pay-form"),
    `truepane.pay.${id}`,
    sayMissing,
  );
  clearContactDraft = keepDraft(
    find("#contact-form"),
    `truepane.contact.${id}`,
  );
  find("#pay-address-field").hidden = payTo.value !== OTHER;
}

function connect(): void {
  const onSubmit = (selector: string, run: () => void) =>
    find(selector).addEventListener("submit", (event) => {
      event.preventDefault();
      run();
    });
  const onClick = (selector: string, run: () => void) =>
    find(selector).addEventListener("click", run);

  onSubmit("#pay-form", submitPayment);
  onSubmit("#contact-form", submitContact);
  onClick("#pay-example", fillPayment);
  onClick("#contact-example", fillContact);
  onClick("#cancel-recovery", cancelRecovery);
  onClick("#retry", () => whileBusy(find("#retry"), "Trying again…", retry));
  payToken.addEventListener("change", () => setFieldError(payToken, null));
  // Typing a valid address chooses the payee without touching the list.
  payAddress.addEventListener("input", () => {
    if (!addressProblem(cleanAddress(payAddress.value), page.id)) {
      setFieldError(payTo, null);
    }
  });
  payTo.addEventListener("change", () => {
    setFieldError(payTo, null);
    find("#pay-address-field").hidden = payTo.value !== OTHER;
  });

  const forgetDialog = find<HTMLDialogElement>("#forget-dialog");
  const askToForget = () => {
    find("#forget-text").textContent =
      `The contract stays on testnet, but its test funds can no longer be paid from anywhere${page.own?.ownRecovery ? " except through the recovery address" : " except with the recovery key and this wallet's address, if you saved both"}. This cannot be undone.`;
    forgetDialog.showModal();
    find("#forget-cancel").focus();
  };
  onClick("#forget", askToForget);
  onClick("#forget-gone", askToForget);
  onClick("#forget-cancel", () => forgetDialog.close());
  onClick("#forget-confirm", leave);
}

/** Shows a wallet and keeps it up to date. */
export async function showWallet(next: WalletPage): Promise<void> {
  page = next;
  const { id, own, support } = page;
  find("#wallet").hidden = false;
  find("#wallet-body").hidden = true;
  const message = find("#wallet-message");
  if (!StrKey.isValidContract(id)) {
    find("#wallet-title").textContent = "Wallet not found";
    say(
      message,
      "The address of this page does not hold a contract ID. Check the link.",
      "error",
    );
    find("#wallet-loading").hidden = true;
    find("#wallet-retry").hidden = false;
    find("#retry").hidden = true;
    return;
  }
  setLink("#wallet-id", explorerUrl("contract", id), id);

  const note = find("#wallet-note");
  if (!own) {
    note.replaceChildren(
      "You are looking at this wallet. Only the browser that created it can pay from it. ",
      create("a", { href: "./" }, "Go to your own wallet"),
    );
  } else if (!support.ok) {
    say(note, support.message, "error", support.details);
  }
  note.hidden = canApprove();

  if (own) {
    const payer = Keypair.fromSecret(own.payerSecret).publicKey();
    setLink("#payer-link", explorerUrl("account", payer), shortAddress(payer));
    find("#browser-section").hidden = false;
  }
  connect();
  say(message, "Reading the wallet on testnet…");
  await refresh();
  await settleSent();
  setInterval(tick, 1000);
}
