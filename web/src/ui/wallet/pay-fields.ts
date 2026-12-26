/** The fields of the payment form: what they hold, and what is wrong there. */
import { addressProblem, cleanAddress } from "../../wallet/address";
import { amountText, parseAmount } from "../../wallet/amount";
import type { OwnerCall } from "../../wallet/calls";
import type { WalletState } from "../../wallet/chain";
import { APPROVAL_LIFE } from "../../wallet/payee";
import { checkField, choose, create, find, setFieldError } from "../dom";
import { afterFilling, firstWrong } from "./fields";
import type { WalletSession } from "./session";
import { waitText } from "./time";

type Payment = Extract<OwnerCall, { kind: "pay" }>;

/** The choice of the payee list that asks for an address. */
const OTHER = "other";

/** The payment that the form holds. */
export interface PayFields {
  /** Fills the lists in from the wallet. */
  render: (wallet: WalletState) => void;
  /** The payment now in the form, or null when it is not complete. */
  read: () => Payment | null;
  /** Same as `read`, but shows what to correct and moves the focus there. */
  check: () => Payment | null;
  /** Fills the form in with a payment. */
  fill: (payment: { to: string; amount: string; token: string }) => void;
  /** Empties what was typed. The choices stay. */
  clear: () => void;
  /** Shows the address field when the chosen payee needs it. */
  showAddress: () => void;
  /** Says that a choice is gone, so that nothing else is taken for it. */
  sayMissing: (list: HTMLSelectElement) => void;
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

/** Connects the fields of the payment form to a wallet. */
export function createPayFields(
  form: HTMLFormElement,
  session: WalletSession,
): PayFields {
  const payee = find<HTMLSelectElement>("#pay-to");
  const addressField = find("#pay-address-field");
  const address = find<HTMLInputElement>("#pay-address");
  const amount = find<HTMLInputElement>("#pay-amount");
  const token = find<HTMLSelectElement>("#pay-token");

  const showAddress = () => {
    addressField.hidden = payee.value !== OTHER;
  };
  const chosenPayee = () =>
    payee.value === OTHER ? cleanAddress(address.value) : payee.value;
  const chosenToken = () =>
    session.state?.tokens.find((other) => other.address === token.value);
  const parsedAmount = () =>
    parseAmount(amount.value, chosenToken()?.decimals ?? 0);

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

  const read = (): Payment | null => {
    const parsed = parsedAmount();
    const paid = chosenToken();
    if (!parsed.ok || !paid) return null;
    return { kind: "pay", token: paid, to: chosenPayee(), units: parsed.units };
  };

  const check = () => {
    const wrong = firstWrong([
      payee.value === OTHER ? [address, checkOther] : [payee, checkContact],
      [amount, checkAmount],
    ]);
    if (!chosenToken()) {
      setFieldError(token, "Choose a token.");
      token.focus();
      return null;
    }
    wrong?.focus();
    return wrong ? null : read();
  };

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
    read,
    check,
    fill: (payment) => {
      const known = session.state?.contacts.some(
        (contact) => contact.address === payment.to,
      );
      payee.value = known ? payment.to : OTHER;
      address.value = known ? "" : payment.to;
      amount.value = payment.amount;
      token.value = payment.token;
      afterFilling(form, [payee, address, amount, token]);
      showAddress();
    },
    clear: () => {
      amount.value = "";
      address.value = "";
    },
    showAddress,
    sayMissing,
  };
}
