/**
 * What the dialog must show for a call: the same decision as `display.rs`, from
 * the same data. The page asks the dialog for these lines, and the contract
 * refuses any others.
 */
import {
  addressLines,
  amountText,
  contactLines,
  type DialogLines,
  messageLines,
} from "../shared/dialog.mjs";
import type { OwnerCall } from "./calls";

export {
  type DialogLines,
  paymentFields,
  type Site,
} from "../shared/dialog.mjs";

/** A named address. Times are in seconds, from the ledger. */
export interface Contact {
  name: string;
  address: string;
  activeAt: number;
}

/** Tells whether a contact is shown by name at a ledger time. */
export function isActive(contact: Contact, ledgerTime: number): boolean {
  return contact.activeAt <= ledgerTime;
}

/**
 * Returns the lines the dialog must show.
 *
 * @param ledgerTime close time of the latest ledger, in seconds. The computer's
 *   clock would be wrong near the moment a contact becomes active.
 */
export function dialogLines(
  call: OwnerCall,
  contacts: readonly Contact[],
  ledgerTime: number,
): DialogLines {
  switch (call.kind) {
    case "pay": {
      const { currency, decimals } = call.token;
      const value = amountText(call.units, decimals);
      const contact = contacts.find(({ address }) => address === call.to);
      return contact && isActive(contact, ledgerTime)
        ? contactLines(contact.name, value, currency)
        : addressLines(call.to, value, currency);
    }
    case "add-contact":
      return messageLines(`Add contact ${call.name}`, call.address);
    case "remove-contact":
      return messageLines(`Remove contact ${call.name}`, call.address);
    case "cancel-recovery": {
      const day = new Date(Number(call.readyAt) * 1000)
        .toISOString()
        .slice(0, 10);
      return messageLines(`Cancel recovery ${day}`, call.to);
    }
  }
}
