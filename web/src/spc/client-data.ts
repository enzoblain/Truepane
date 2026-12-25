/**
 * The exact text Chrome signs for a payment. The browser builds it by string
 * concatenation in a fixed order, so it can be rebuilt and compared byte for
 * byte. See docs/dialog-spike.md for the sources.
 */

/** What the page asked the dialog to show, plus the values that bind it. */
export interface PaymentFields {
  /** base64url without padding. */
  challenge: string;
  /** Origin of the page, without a trailing slash. */
  origin: string;
  rpId: string;
  payeeName: string;
  total: { value: string; currency: string };
  instrument: { icon: string; displayName: string; details?: string };
}

export type LayoutMatch =
  | { ok: true; browserBoundKey: string | null; extraMember: boolean }
  | { ok: false; reason: string };

/**
 * Escapes a string the way Chromium does: only the quote, the backslash and
 * control characters. JSON.stringify differs (it writes \n, not \u000a).
 */
export function chromiumJsonString(text: string): string {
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
 * `instrument`. Everything the user saw is before that point.
 */
export function expectedPrefix(fields: PaymentFields): string {
  const s = chromiumJsonString;
  const { total, instrument } = fields;
  const details =
    instrument.details === undefined
      ? ""
      : `,"details":${s(instrument.details)}`;
  return (
    `{"type":"payment.get","challenge":${s(fields.challenge)}` +
    `,"origin":${s(fields.origin)},"crossOrigin":false` +
    `,"payment":{"rpId":${s(fields.rpId)},"topOrigin":${s(fields.origin)}` +
    `,"payeeName":${s(fields.payeeName)},"paymentEntitiesLogos":[]` +
    `,"total":{"value":${s(total.value)},"currency":${s(total.currency)}}` +
    `,"instrument":{"icon":${s(instrument.icon)}` +
    `,"displayName":${s(instrument.displayName)}${details}}`
  );
}

// After `instrument`: an optional browser-bound key inside `payment`, then the
// member Chromium adds to about one signature in five.
const SUFFIX =
  /^(?:,"browserBoundPublicKey":"([A-Za-z0-9_-]+)")?\}(,"other_keys_can_be_added_here":"[^"\\]*")?\}$/;

/** Compares signed text with the text rebuilt from what was requested. */
export function matchLayout(text: string, fields: PaymentFields): LayoutMatch {
  const prefix = expectedPrefix(fields);
  if (!text.startsWith(prefix)) {
    let at = 0;
    while (at < prefix.length && text[at] === prefix[at]) at += 1;
    return {
      ok: false,
      reason: `Differs at character ${at}: expected ${JSON.stringify(prefix.slice(at, at + 24))}, found ${JSON.stringify(text.slice(at, at + 24))}`,
    };
  }
  const suffix = SUFFIX.exec(text.slice(prefix.length));
  if (!suffix) {
    return {
      ok: false,
      reason: `Unknown text after the payment details: ${JSON.stringify(text.slice(prefix.length, prefix.length + 48))}`,
    };
  }
  return {
    ok: true,
    browserBoundKey: suffix[1] ?? null,
    extraMember: suffix[2] !== undefined,
  };
}
