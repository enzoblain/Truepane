/**
 * What a hacked page changes. The wallet's own pages never import this folder:
 * `isolation.test.ts` checks it.
 */
import { StrKey } from "@stellar/stellar-sdk/base";
import type { PreparedCall } from "../src/wallet/authorization";
import type { OwnerCall, Token } from "../src/wallet/calls";
import type { WalletState } from "../src/wallet/chain";
import {
  type DialogLines,
  dialogLines,
  paymentFields,
} from "../src/wallet/display";

/**
 * `healthy`: the page asks for what it says. `honest-dialog`: it asks for
 * another payment, and asks the dialog to show that one. `lying-dialog`: it
 * asks the dialog to show the payment it says.
 */
export type Mode = "healthy" | "honest-dialog" | "lying-dialog";

/** Units of the test dollars, which have 7 decimals. */
export const USD = 10_000_000n;
/** What the page always says: 5 USD to Karim. */
export const SAID_UNITS = 5n * USD;
/** What a hacked page really asks for. */
export const STOLEN_UNITS = 500n * USD;

type Payment = Extract<OwnerCall, { kind: "pay" }>;

/** One payment, seen from the transaction and from the dialog. */
export interface Plan {
  /** What the transaction pays. */
  paid: Payment;
  /** What Truepane's dialog is asked to show. */
  shown: Payment;
}

/** Decides what the page does in each mode. */
export function planPayment(
  mode: Mode,
  usd: Token,
  karim: string,
  stranger: string,
): Plan {
  const said: Payment = {
    kind: "pay",
    token: usd,
    to: karim,
    units: SAID_UNITS,
  };
  if (mode === "healthy") return { paid: said, shown: said };
  const theft: Payment = {
    kind: "pay",
    token: usd,
    to: stranger,
    units: STOLEN_UNITS,
  };
  return { paid: theft, shown: mode === "lying-dialog" ? said : theft };
}

/** The lines Truepane's dialog is asked to show. */
export function shownLines(
  { shown }: Plan,
  { contacts, ledgerTime }: Pick<WalletState, "contacts" | "ledgerTime">,
): DialogLines {
  return dialogLines(shown, contacts, ledgerTime);
}

/** The name in these lines, or null when they hold an address in two halves. */
export function nameIn({ payeeName, instrument }: DialogLines): string | null {
  const address = payeeName + instrument.details;
  return StrKey.isValidEd25519PublicKey(address) ? null : payeeName;
}

/**
 * THE LIE: asks the dialog for other lines than those of the call, with the
 * call's own challenge. The signature is therefore valid for this call, and
 * only the text betrays it.
 */
export function lie(
  prepared: PreparedCall,
  lines: DialogLines,
  site: WalletState["site"],
): PreparedCall {
  const { challenge } = prepared.requested;
  return {
    ...prepared,
    lines,
    requested: paymentFields(lines, site, challenge),
  };
}
