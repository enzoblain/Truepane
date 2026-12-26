/** The fields of the payment form: what they hold, and how they are filled. */
import { cleanAddress } from "../../wallet/address";
import type { OwnerCall } from "../../wallet/calls";
import type { WalletState } from "../../wallet/chain";
import { create, find } from "../dom";
import { afterFilling, choose } from "../fields";
import {
  chosenToken,
  connectPayChecks,
  OTHER,
  type PayInputs,
  sayMissing,
  typedAmount,
} from "./pay-checks";
import type { WalletSession } from "./session";

type Payment = Extract<OwnerCall, { kind: "pay" }>;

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

/** Shows the wallet's contacts and tokens in the two lists. */
function renderLists(
  inputs: PayInputs,
  { contacts, tokens }: WalletState,
): void {
  const onMissing = (list: HTMLSelectElement) => sayMissing(inputs, list);
  const payees = contacts.map(({ address, name }) => ({
    value: address,
    text: name,
  }));
  setOptions(
    inputs.payee,
    [...payees, { value: OTHER, text: "Another address" }],
    onMissing,
    OTHER,
  );
  setOptions(
    inputs.token,
    tokens.map(({ address, currency }) => ({ value: address, text: currency })),
    onMissing,
  );
}

/** The payment now in the form, or null when it is not complete. */
function readPayment(
  inputs: PayInputs,
  session: WalletSession,
): Payment | null {
  const { payee, address } = inputs;
  const typed = typedAmount(inputs, session);
  const token = chosenToken(inputs, session);
  if (!typed.ok || !token) return null;
  const to = payee.value === OTHER ? cleanAddress(address.value) : payee.value;
  return { kind: "pay", token, to, units: typed.units };
}

/** Connects the fields of the payment form to a wallet. */
export function createPayFields(
  form: HTMLFormElement,
  session: WalletSession,
): PayFields {
  const inputs: PayInputs = {
    payee: find("#pay-to"),
    address: find("#pay-address"),
    amount: find("#pay-amount"),
    token: find("#pay-token"),
  };
  const { payee, address, amount, token } = inputs;
  const addressField = find("#pay-address-field");
  const isRight = connectPayChecks(inputs, session);

  const read = () => readPayment(inputs, session);
  const showAddress = () => {
    addressField.hidden = payee.value !== OTHER;
  };
  payee.addEventListener("change", showAddress);

  return {
    render: (wallet) => {
      renderLists(inputs, wallet);
      showAddress();
    },
    read,
    check: () => (isRight() ? read() : null),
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
    sayMissing: (list) => sayMissing(inputs, list),
  };
}
