/** The ways of naming a payee that the dialog test page compares. */
import { iconUrl } from "../src/spc/browser";
import type { PaymentFields } from "../src/spc/client-data";
import { toBase64Url } from "../src/spc/encoding";

/** A valid but unused public address, generated for this page. */
export const TEST_ADDRESS =
  "GC6XUHBK4VZYBESNN74SEWQBZKFU2PU7VGI4UHXKTCTSKZ5S4SG7CWFE";
const HALF = TEST_ADDRESS.length / 2;

export type CaseId = "contact" | "full-address" | "split-address";

/** One way of presenting a payee in the dialog. */
export interface DialogCase {
  id: CaseId;
  title: string;
  action: string;
  payeeName: string;
  instrument: { displayName: string; details: string };
}

export const TOTAL: PaymentFields["total"] = { value: "5.00", currency: "USD" };

const WALLET = { displayName: "Truepane wallet", details: "Stellar testnet" };

export const CASES: readonly DialogCase[] = [
  {
    id: "contact",
    title: "Known contact",
    action: "Open dialog for the contact",
    payeeName: "Karim",
    instrument: WALLET,
  },
  {
    id: "full-address",
    title: "Full address on one line",
    action: "Open dialog for the full address",
    payeeName: TEST_ADDRESS,
    instrument: WALLET,
  },
  {
    id: "split-address",
    title: "Address split over two lines",
    action: "Open dialog for the split address",
    payeeName: TEST_ADDRESS.slice(0, HALF),
    instrument: {
      displayName: "Payee address, second half",
      details: TEST_ADDRESS.slice(HALF),
    },
  },
];

/** What to ask the dialog for, with a new challenge. */
export function requestFor(dialogCase: DialogCase): PaymentFields {
  return {
    challenge: toBase64Url(crypto.getRandomValues(new Uint8Array(32))),
    origin: location.origin,
    rpId: location.hostname,
    payeeName: dialogCase.payeeName,
    total: TOTAL,
    instrument: { icon: iconUrl(), ...dialogCase.instrument },
  };
}
