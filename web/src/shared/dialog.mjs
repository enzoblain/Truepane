/**
 * What the payment dialog is asked to show for a call, and the text that Chrome
 * signs for it. The contract decides the same in `display.rs` and `dialog.rs`;
 * contracts/dialog-examples.json keeps both sides together.
 */

/**
 * What the page asks the dialog to show, plus the values that bind it.
 * @typedef {object} PaymentFields
 * @property {string} challenge base64url without padding
 * @property {string} origin origin of the page, without a trailing slash
 * @property {string} rpId
 * @property {string} payeeName
 * @property {{ value: string, currency: string }} total
 * @property {{ icon: string, displayName: string, details?: string }} instrument
 */

/**
 * The parts of the dialog that depend on the call.
 * @typedef {object} DialogLines
 * @property {string} payeeName
 * @property {{ value: string, currency: string }} total
 * @property {{ displayName: string, details: string }} instrument
 */

/**
 * The page a wallet belongs to, as the browser writes it.
 * @typedef {{ origin: string, rpId: string, icon: string }} Site
 */

const HALF_ADDRESS = 28;
/** Fewest decimals written, as in the contract. */
const MIN_DECIMALS = 2;

/** @param {string} address */
const firstHalf = (address) => address.slice(0, HALF_ADDRESS);
/** @param {string} address */
const secondHalf = (address) => address.slice(HALF_ADDRESS);

/**
 * Writes an amount exactly as the contract does: in full, never rounded, and
 * without the zeros that follow the second decimal.
 *
 * @param {bigint} units amount in the token's smallest unit
 * @param {number} decimals
 */
export function amountText(units, decimals) {
  const digits = units.toString().padStart(decimals + 1, "0");
  const point = digits.length - decimals;
  const fraction = digits.slice(point).replace(/0+$/, "");
  return `${digits.slice(0, point)}.${fraction.padEnd(MIN_DECIMALS, "0")}`;
}

/**
 * Lines for a payment to an active contact.
 *
 * @param {string} name
 * @param {string} value from {@link amountText}
 * @param {string} currency
 * @returns {DialogLines}
 */
export const contactLines = (name, value, currency) => ({
  payeeName: name,
  total: { value, currency },
  instrument: { displayName: "Truepane wallet", details: "Stellar testnet" },
});

/**
 * Lines for a payment to any other address, shown in two halves.
 *
 * @param {string} address
 * @param {string} value from {@link amountText}
 * @param {string} currency
 * @returns {DialogLines}
 */
export const addressLines = (address, value, currency) => ({
  payeeName: firstHalf(address),
  total: { value, currency },
  instrument: {
    displayName: "Payee address, second half",
    details: secondHalf(address),
  },
});

/**
 * Lines for a message that pays nothing, such as `Add contact Karim`. A payment
 * is never zero and no token uses this currency.
 *
 * @param {string} message
 * @param {string} address
 * @returns {DialogLines}
 */
export const messageLines = (message, address) => ({
  payeeName: message,
  total: { value: "0.00", currency: "XXX" },
  instrument: {
    displayName: firstHalf(address),
    details: secondHalf(address),
  },
});

/**
 * Completes the lines with the values that tie them to one authorization.
 *
 * @param {DialogLines} lines
 * @param {Site} site
 * @param {string} challenge
 * @returns {PaymentFields}
 */
export const paymentFields = (lines, site, challenge) => ({
  challenge,
  origin: site.origin,
  rpId: site.rpId,
  payeeName: lines.payeeName,
  total: lines.total,
  instrument: { icon: site.icon, ...lines.instrument },
});

/**
 * Escapes a string the way Chromium does: only the quote, the backslash and
 * control characters. JSON.stringify differs (it writes \n, not \u000a).
 *
 * @param {string} text
 */
export function chromiumJsonString(text) {
  let out = '"';
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (char === '"' || char === "\\") out += `\\${char}`;
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += char;
  }
  return `${out}"`;
}

/**
 * Rebuilds clientDataJSON up to and including the brace that closes
 * `instrument`. Everything the dialog was asked to show is before that point.
 * The browser builds the text by string concatenation in a fixed order, so it
 * can be compared byte for byte. See docs/dialog-spike.md for the sources.
 *
 * @param {PaymentFields} fields
 * @param {boolean} [logosMember] whether the empty logo list is written:
 *   Chromium writes `[]`, while the specification omits the member.
 */
export function expectedPrefix(fields, logosMember = true) {
  const s = chromiumJsonString;
  const { total, instrument } = fields;
  const details =
    instrument.details === undefined
      ? ""
      : `,"details":${s(instrument.details)}`;
  const logos = logosMember ? ',"paymentEntitiesLogos":[]' : "";
  return (
    `{"type":"payment.get","challenge":${s(fields.challenge)}` +
    `,"origin":${s(fields.origin)},"crossOrigin":false` +
    `,"payment":{"rpId":${s(fields.rpId)},"topOrigin":${s(fields.origin)}` +
    `,"payeeName":${s(fields.payeeName)}${logos}` +
    `,"total":{"value":${s(total.value)},"currency":${s(total.currency)}}` +
    `,"instrument":{"icon":${s(instrument.icon)}` +
    `,"displayName":${s(instrument.displayName)}${details}}`
  );
}
