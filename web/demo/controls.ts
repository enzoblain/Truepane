/** The controls of the demo page, of which only one works at a time. */
import { find, isBusy, whileBusy } from "../src/ui/dom";
import { ACCOUNTS, type Account } from "./session";

export const payButton = (account: Account) =>
  find<HTMLButtonElement>(`#${account}-pay`);
export const payMessage = (account: Account) => find(`#${account}-message`);
export const refillButton = find<HTMLButtonElement>("#refill");
export const createButton = find<HTMLButtonElement>("#create-plain");
export const restoreButton = find<HTMLButtonElement>("#restore");
export const modeInputs = [
  ...document.querySelectorAll<HTMLInputElement>('input[name="mode"]'),
];

/**
 * Runs one action at a time: they all send from the same throwaway account, and
 * the mode must not change under a payment.
 */
export async function exclusively(
  button: HTMLButtonElement,
  label: string,
  run: () => Promise<void>,
): Promise<void> {
  // A second click must not free the other controls during the first action.
  if (isBusy(button)) return;
  const others = [
    ...ACCOUNTS.map(payButton),
    refillButton,
    createButton,
    restoreButton,
    ...modeInputs,
  ].filter((control) => control !== button);
  for (const control of others) control.disabled = true;
  try {
    await whileBusy(button, label, run);
  } finally {
    for (const control of others) control.disabled = false;
  }
}
