/**
 * What the dialog must show for a call: the same decision as `display.rs`, from
 * the same data. The page asks the dialog for these lines, and the contract
 * refuses any others.
 */
import type { PaymentFields } from "../spc/client-data";
import { amountText } from "./amount";
import type { OwnerCall } from "./calls";

/** The parts of the dialog that depend on the call. */
export interface DialogLines {
  payeeName: string;
  total: PaymentFields["total"];
  instrument: { displayName: string; details: string };
}

/** The page a wallet belongs to, as the browser writes it. */
export interface Site {
  origin: string;
  rpId: string;
  icon: string;
}

/** A named address. Times are in seconds, from the ledger. */
export interface Contact {
  name: string;
  address: string;
  activeAt: number;
}

const HALF = 28;
/** No amount: a payment is never zero and no token uses this code. */
const NOTHING = { value: "0.00", currency: "XXX" };

const halves = (address: string) =>
  [address.slice(0, HALF), address.slice(HALF)] as const;

function message(payeeName: string, address: string): DialogLines {
  const [displayName, details] = halves(address);
  return { payeeName, total: NOTHING, instrument: { displayName, details } };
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
      const total = {
        value: amountText(call.units, call.token.decimals),
        currency: call.token.currency,
      };
      const contact = contacts.find(({ address }) => address === call.to);
      if (contact && isActive(contact, ledgerTime)) {
        return {
          payeeName: contact.name,
          total,
          instrument: {
            displayName: "Truepane wallet",
            details: "Stellar testnet",
          },
        };
      }
      const [payeeName, details] = halves(call.to);
      return {
        payeeName,
        total,
        instrument: { displayName: "Payee address, second half", details },
      };
    }
    case "add-contact":
      return message(`Add contact ${call.name}`, call.address);
    case "remove-contact":
      return message(`Remove contact ${call.name}`, call.address);
    case "cancel-recovery": {
      const day = new Date(Number(call.readyAt) * 1000)
        .toISOString()
        .slice(0, 10);
      return message(`Cancel recovery ${day}`, call.to);
    }
  }
}

/** Completes the lines with the values that tie them to one authorization. */
export function paymentFields(
  lines: DialogLines,
  site: Site,
  challenge: string,
): PaymentFields {
  return {
    challenge,
    origin: site.origin,
    rpId: site.rpId,
    payeeName: lines.payeeName,
    total: lines.total,
    instrument: { icon: site.icon, ...lines.instrument },
  };
}
