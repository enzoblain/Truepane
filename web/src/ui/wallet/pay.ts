/** The payment form. */
import { addressProblem, cleanAddress } from "../../wallet/address";
import { amountText, parseAmount } from "../../wallet/amount";
import type { WalletState } from "../../wallet/chain";
import { APPROVAL_LIFE, checkPayee } from "../../wallet/payee";
import { paymentKey } from "../../wallet/sent";
import type { Activity } from "../../wallet/store";
import {
  checkField,
  choose,
  create,
  find,
  keepDraft,
  say,
  setFieldError,
} from "../dom";
import type { Ask } from "./approval";
import { afterFilling, firstWrong } from "./fields";
import type { WalletSession } from "./session";
import { waitText } from "./time";

/** The choice of the payee list that asks for an address. */
const OTHER = "other";

/** What the rest of the page asks of the payment form. */
export interface PayForm {
  /** Fills the lists in from the wallet. */
  render: (wallet: WalletState) => void;
  /** Brings the draft back, once the lists it chooses from are filled. */
  restoreDraft: () => void;
  /**
   * Says that a payment arrived. It is removed from the form, where a reload
   * had brought it back.
   */
  sayArrived: (payment: Activity) => void;
}

/**
 * Replaces the options only when they change, to keep an open list open. When
 * the chosen one is gone, the fallback is chosen rather than another payee.
 */
function setOptions(
  select: HTMLSelectElement,
  options: { value: string; text: string }[],
  onMissing: (select: HTMLSelectElement) => void,
  fallback = "",
): void {
  const key = JSON.stringify(options);
  if (select.dataset.options === key) return;
  const { value } = select;
  select.dataset.options = key;
  if (fallback) select.dataset.fallback = fallback;
  select.replaceChildren(...options.map((option) => create("option", option)));
  if (value && !choose(select, value)) onMissing(select);
}

/** Connects the payment form to a wallet. */
export function createPayForm(session: WalletSession, ask: Ask): PayForm {
  const form = find<HTMLFormElement>("#pay-form");
  const payee = find<HTMLSelectElement>("#pay-to");
  const addressField = find("#pay-address-field");
  const address = find<HTMLInputElement>("#pay-address");
  const amount = find<HTMLInputElement>("#pay-amount");
  const token = find<HTMLSelectElement>("#pay-token");
  const reviewButton = find<HTMLButtonElement>("#pay-review");
  const message = find("#pay-message");
  let clearDraft: (() => void) | null = null;

  const showAddress = () => {
    addressField.hidden = payee.value !== OTHER;
  };
  const chosenPayee = () =>
    payee.value === OTHER ? cleanAddress(address.value) : payee.value;
  const chosenToken = () =>
    session.state?.tokens.find((other) => other.address === token.value);
  const parsedAmount = () =>
    parseAmount(amount.value, chosenToken()?.decimals ?? 0);

  /** Says that a choice is gone, so that nothing else is taken for it. */
  const sayMissing = (select: HTMLSelectElement) =>
    setFieldError(
      select,
      select === payee
        ? "The contact chosen before is no longer in your contacts. Choose who to pay again."
        : "The token chosen before is not in this wallet. Choose one.",
    );

  /**
   * Says why a contact cannot be paid yet. Near the end of its delay, the page
   * cannot know whether the contract will expect the name or the address.
   */
  const waitProblem = (to: string) => {
    const contact = session.state?.contacts.find(
      (other) => other.address === to,
    );
    const left = contact ? session.secondsLeft(contact) : 0;
    return contact && left > 0 && left < APPROVAL_LIFE
      ? `${contact.name} is a new contact: pay ${waitText(left)}, once the wallet knows this name.`
      : null;
  };

  const checkAddress = checkField(address, () => {
    const to = cleanAddress(address.value);
    return addressProblem(to, session.page.id) ?? waitProblem(to);
  });
  const checkAmount = checkField(amount, () => {
    const parsed = parsedAmount();
    if (!parsed.ok) return parsed.message;
    const held = chosenToken();
    return held && parsed.units > held.balance
      ? `Enter at most ${amountText(held.balance, held.decimals)} ${held.currency}, what the wallet holds.`
      : null;
  });
  const checkContact = () => {
    const problem = waitProblem(payee.value);
    setFieldError(payee, problem);
    return problem === null;
  };
  const checkOther = () => {
    const valid = checkAddress();
    // The address is the payee now: nothing is left to choose again.
    if (valid) setFieldError(payee, null);
    return valid;
  };

  /** The payment now in the form, or undefined when it is not complete. */
  const drafted = () => {
    const parsed = parsedAmount();
    const paid = chosenToken();
    if (!parsed.ok || !paid) return undefined;
    return paymentKey({
      kind: "pay",
      token: paid,
      to: chosenPayee(),
      units: parsed.units,
    });
  };

  const clear = () => {
    clearDraft?.();
    amount.value = "";
    address.value = "";
  };

  const submit = () => {
    const wrong = firstWrong([
      payee.value === OTHER ? [address, checkOther] : [payee, checkContact],
      [amount, checkAmount],
    ]);
    const parsed = parsedAmount();
    const paid = chosenToken();
    if (!paid) {
      setFieldError(token, "Choose a token.");
      token.focus();
      return;
    }
    if (wrong || !parsed.ok) {
      wrong?.focus();
      return;
    }
    const to = chosenPayee();
    const name = session.state?.contacts.find(
      (contact) => contact.address === to,
    )?.name;
    const payment = `${amountText(parsed.units, paid.decimals)} ${paid.currency} to ${name ?? "an address"}`;
    const call = { kind: "pay", token: paid, to, units: parsed.units } as const;
    ask(reviewButton, message, {
      title: `Pay ${payment}`,
      success: `Paid ${payment}.`,
      label: `Pay ${payment}`,
      call: () => call,
      check: (wallet) => checkPayee(to, wallet),
      payment: paymentKey(call),
      onDone: clear,
    });
  };

  /** Fills the form with the demo's payment. */
  const fillExample = () => {
    const karim = session.page.own?.karim;
    const usd = session.state?.tokens.find(
      ({ currency }) => currency === "USD",
    );
    if (!karim || !usd) return;
    const known = session.state?.contacts.some(
      (contact) => contact.address === karim,
    );
    payee.value = known ? karim : OTHER;
    address.value = known ? "" : karim;
    amount.value = "5.00";
    token.value = usd.address;
    afterFilling(form, [payee, address, amount, token]);
    showAddress();
    reviewButton.focus();
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  find("#pay-example").addEventListener("click", fillExample);
  token.addEventListener("change", () => setFieldError(token, null));
  // Typing a valid address chooses the payee without touching the list.
  address.addEventListener("input", () => {
    if (!addressProblem(cleanAddress(address.value), session.page.id)) {
      setFieldError(payee, null);
    }
  });
  payee.addEventListener("change", () => {
    setFieldError(payee, null);
    showAddress();
  });

  return {
    render: ({ contacts, tokens }) => {
      find("#pay").hidden = !session.canApprove();
      const payees = contacts.map((contact) => ({
        value: contact.address,
        text: contact.name,
      }));
      setOptions(
        payee,
        [...payees, { value: OTHER, text: "Another address" }],
        sayMissing,
        OTHER,
      );
      setOptions(
        token,
        tokens.map((held) => ({ value: held.address, text: held.currency })),
        sayMissing,
      );
      showAddress();
    },
    restoreDraft: () => {
      if (clearDraft) return;
      const key = `truepane.pay.${session.page.id}`;
      clearDraft = keepDraft(form, key, sayMissing);
      showAddress();
    },
    sayArrived: ({ payment, label, at }) => {
      if (payment === drafted()) clear();
      say(
        message,
        `"${label}", sent at ${new Date(at).toLocaleTimeString()}, has arrived. Do not send it again.`,
        "success",
      );
    },
  };
}
