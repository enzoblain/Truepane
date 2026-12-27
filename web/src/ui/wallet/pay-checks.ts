/** What is wrong in the payment form, said next to each field. */
import { addressProblem, cleanAddress } from "../../wallet/address";
import { amountText, parseAmount } from "../../wallet/amount";
import { isTooNew } from "../../wallet/payee";
import { checkField, setFieldError } from "../dom";
import { firstWrong } from "./fields";
import type { WalletSession } from "./session";
import { waitText } from "./time";

/** The choice of the payee list that asks for an address. */
export const OTHER = "other";

/** The elements of the payment form that a person fills in. */
export interface PayInputs {
  payee: HTMLSelectElement;
  address: HTMLInputElement;
  amount: HTMLInputElement;
  token: HTMLSelectElement;
}

/** The token chosen in the form, as the wallet holds it. */
export const chosenToken = ({ token }: PayInputs, session: WalletSession) =>
  session.state?.tokens.find((held) => held.address === token.value);

/** The amount typed in the form, in the chosen token. */
export const typedAmount = (inputs: PayInputs, session: WalletSession) =>
  parseAmount(inputs.amount.value, chosenToken(inputs, session)?.decimals ?? 0);

/** Says that a choice is gone, so that nothing else is taken for it. */
export const sayMissing = (
  { payee }: PayInputs,
  list: HTMLSelectElement,
): void =>
  setFieldError(
    list,
    list === payee
      ? "The contact chosen before is no longer in your contacts. Choose who to pay again."
      : "The token chosen before is not in this wallet. Choose one.",
  );

/** Says why a contact cannot be paid yet. */
function waitProblem(to: string, session: WalletSession): string | null {
  const contact = session.state?.contacts.find(({ address }) => address === to);
  const left = contact ? session.secondsLeft(contact) : 0;
  return contact && isTooNew(left)
    ? `${contact.name} is a new contact: pay ${waitText(left)}, once the wallet knows this name.`
    : null;
}

/**
 * Checks each field when the person leaves it, and clears its error as soon as
 * they correct it.
 *
 * @returns a function that checks the whole form now, shows what to correct,
 *   moves the focus there, and tells whether everything is right
 */
export function connectPayChecks(
  inputs: PayInputs,
  session: WalletSession,
): () => boolean {
  const { payee, address, amount, token } = inputs;

  const checkAddress = checkField(address, () => {
    const to = cleanAddress(address.value);
    return addressProblem(to, session.page.id) ?? waitProblem(to, session);
  });
  const checkAmount = checkField(amount, () => {
    const parsed = typedAmount(inputs, session);
    if (!parsed.ok) return parsed.message;
    const held = chosenToken(inputs, session);
    return held && parsed.units > held.balance
      ? `Enter at most ${amountText(held.balance, held.decimals)} ${held.currency}, what the wallet holds.`
      : null;
  });
  const checkContact = () => {
    const problem = waitProblem(payee.value, session);
    setFieldError(payee, problem);
    return problem === null;
  };
  const checkOther = () => {
    const valid = checkAddress();
    // The address is the payee now: nothing is left to choose again.
    if (valid) setFieldError(payee, null);
    return valid;
  };

  token.addEventListener("change", () => setFieldError(token, null));
  // Typing a valid address chooses the payee without touching the list.
  address.addEventListener("input", () => {
    if (!addressProblem(cleanAddress(address.value), session.page.id)) {
      setFieldError(payee, null);
    }
  });
  payee.addEventListener("change", () => setFieldError(payee, null));

  return () => {
    const wrong = firstWrong([
      payee.value === OTHER ? [address, checkOther] : [payee, checkContact],
      [amount, checkAmount],
    ]);
    if (!chosenToken(inputs, session)) {
      setFieldError(token, "Choose a token.");
      token.focus();
      return false;
    }
    wrong?.focus();
    return !wrong;
  };
}
