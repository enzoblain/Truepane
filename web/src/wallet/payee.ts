/** When a payee cannot be paid yet. */
import type { WalletState } from "./chain";
import { WalletError } from "./errors";

/** An approval given now may arrive up to this many seconds later. */
export const APPROVAL_LIFE = 5 * 60;

/**
 * Refuses a contact near the end of its delay: the contract would expect the
 * address or the name, depending on when the payment lands.
 *
 * @throws WalletError `contact-too-new`
 */
export function checkPayee(
  to: string,
  { contacts, ledgerTime }: Pick<WalletState, "contacts" | "ledgerTime">,
): void {
  const contact = contacts.find(({ address }) => address === to);
  const left = contact ? contact.activeAt - ledgerTime : 0;
  if (contact && left > 0 && left < APPROVAL_LIFE) {
    throw new WalletError({ kind: "contact-too-new", name: contact.name });
  }
}
