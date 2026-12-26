/** When a payee cannot be paid yet. */
import { LIFETIME_LEDGERS } from "../shared/network.mjs";
import type { WalletState } from "./chain";
import { WalletError } from "./errors";

/** About five seconds pass between two ledgers. */
const LEDGER_SECONDS = 5;
/** An approval given now may arrive up to this many seconds later. */
export const APPROVAL_LIFE = LIFETIME_LEDGERS * LEDGER_SECONDS;

/**
 * Tells whether a contact becomes active while a payment approved now is on its
 * way: the contract would expect the address or the name, depending on when the
 * payment lands.
 *
 * @param secondsLeft before the contact is active, 0 or less once it is
 */
export const isTooNew = (secondsLeft: number): boolean =>
  secondsLeft > 0 && secondsLeft < APPROVAL_LIFE;

/**
 * Refuses a contact near the end of its delay.
 *
 * @throws WalletError `contact-too-new`
 */
export function checkPayee(
  to: string,
  { contacts, ledgerTime }: Pick<WalletState, "contacts" | "ledgerTime">,
): void {
  const contact = contacts.find(({ address }) => address === to);
  if (contact && isTooNew(contact.activeAt - ledgerTime)) {
    throw new WalletError({ kind: "contact-too-new", name: contact.name });
  }
}
