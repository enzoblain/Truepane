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
  | {
      ok: true;
      /** Whether the empty logo list is written, as Chromium does. */
      logosMember: boolean;
      browserBoundKey: string | null;
      /** Names of the members added after `payment`. */
      extraMembers: string[];
    }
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
 *
 * @param logosMember whether the empty logo list is written: Chromium writes
 *   `[]`, while the specification omits the member.
 */
export function expectedPrefix(
  fields: PaymentFields,
  logosMember = true,
): string {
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

// What may close `payment`: nothing more, or a browser-bound key.
const PAYMENT_END = /^(?:,"browserBoundPublicKey":"([A-Za-z0-9_-]+)")?\}/;

// Members already compared: a second one could be read instead of the first.
const COMPARED_MEMBERS = new Set([
  "type",
  "challenge",
  "origin",
  "crossOrigin",
  "topOrigin",
  "payment",
]);

/**
 * Finds the end of a JSON value by counting brackets outside strings. It does
 * not validate the value: only where the next member starts matters.
 */
function skipValue(text: string, start: number): number | null {
  let depth = 0;
  let inString = false;
  for (let at = start; at < text.length; at += 1) {
    const char = text[at];
    if (inString) {
      if (char === "\\") at += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{" || char === "[") depth += 1;
    else if (depth === 0 && (char === "," || char === "}")) {
      return at > start ? at : null;
    } else if (char === "}" || char === "]") {
      if (depth === 0) return null;
      depth -= 1;
    }
  }
  return null;
}

/**
 * Reads what follows `payment` up to the end of the text. Returns the names of
 * the added members, or null when the text must be refused. Names with an
 * escape are refused, since `pa\u0079ment` would mean `payment`.
 */
function readExtraMembers(text: string): string[] | null {
  const names: string[] = [];
  let at = 0;
  while (text[at] === ",") {
    const member = /^,"([^"\\]*)":/.exec(text.slice(at));
    const name = member?.[1];
    if (!member || name === undefined || COMPARED_MEMBERS.has(name))
      return null;
    const end = skipValue(text, at + member[0].length);
    if (end === null) return null;
    names.push(name);
    at = end;
  }
  return text.slice(at) === "}" ? names : null;
}

/**
 * Compares signed text with the text rebuilt from what was requested.
 *
 * Everything displayed is inside `payment`, so an unknown member there is
 * refused. Members added after it are accepted, as WebAuthn asks: Chromium adds
 * one to about one signature in five.
 */
export function matchLayout(text: string, fields: PaymentFields): LayoutMatch {
  const withoutLogos = expectedPrefix(fields, false);
  const logosMember = !text.startsWith(withoutLogos);
  const prefix = logosMember ? expectedPrefix(fields) : withoutLogos;
  if (!text.startsWith(prefix)) {
    let at = 0;
    while (at < prefix.length && text[at] === prefix[at]) at += 1;
    return {
      ok: false,
      reason: `Differs at character ${at}: expected ${JSON.stringify(prefix.slice(at, at + 24))}, found ${JSON.stringify(text.slice(at, at + 24))}`,
    };
  }
  const suffix = text.slice(prefix.length);
  const end = PAYMENT_END.exec(suffix);
  const extraMembers = end
    ? readExtraMembers(suffix.slice(end[0].length))
    : null;
  if (!end || !extraMembers) {
    return {
      ok: false,
      reason: `Refused text after the payment details: ${JSON.stringify(suffix.slice(0, 48))}`,
    };
  }
  return {
    ok: true,
    logosMember,
    browserBoundKey: end[1] ?? null,
    extraMembers,
  };
}
