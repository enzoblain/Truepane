/**
 * Compares the text a browser signed with the one it was asked to sign. The
 * text itself is rebuilt in `shared/dialog.mjs`.
 */
import { expectedPrefix, type PaymentFields } from "../shared/dialog.mjs";

export {
  chromiumJsonString,
  expectedPrefix,
  type PaymentFields,
} from "../shared/dialog.mjs";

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
 * Everything the dialog may show is inside `payment`, so an unknown member
 * there is refused. Members added after it are accepted, as WebAuthn asks:
 * Chromium adds one to about one signature in five.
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
