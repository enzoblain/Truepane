import { matchLayout, type PaymentFields } from "./client-data";
import { sameBytes } from "./encoding";
import { derToRaw } from "./signature";

/** The signed parts of a payment assertion. */
export interface Assertion {
  clientDataJSON: Uint8Array<ArrayBuffer>;
  authenticatorData: Uint8Array<ArrayBuffer>;
  /** DER, as returned by the authenticator. */
  signature: Uint8Array<ArrayBuffer>;
}

/** One verification step, ready to be shown to a person. */
export interface Check {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
/** rpIdHash (32), flags (1) and signature counter (4). */
const AUTHENTICATOR_DATA_MIN_BYTES = 37;

/** Reads a nested member of parsed JSON without trusting its shape. */
function read(value: unknown, ...path: string[]): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Decodes the signed bytes without hiding anything: a byte order mark is kept
 * and invalid UTF-8 gives an empty text, so both fail the checks.
 */
function decode(bytes: Uint8Array<ArrayBuffer>): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return "";
  }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function sha256(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

async function signatureIsValid(
  assertion: Assertion,
  publicKeySpki: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  try {
    const algorithm = { name: "ECDSA", namedCurve: "P-256" };
    const key = await crypto.subtle.importKey(
      "spki",
      publicKeySpki,
      algorithm,
      false,
      ["verify"],
    );
    const clientDataHash = await sha256(assertion.clientDataJSON);
    const signed = new Uint8Array(
      assertion.authenticatorData.length + clientDataHash.length,
    );
    signed.set(assertion.authenticatorData);
    signed.set(clientDataHash, assertion.authenticatorData.length);
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      derToRaw(assertion.signature),
      signed,
    );
  } catch {
    // A malformed key or signature is an invalid signature, not a page error.
    return false;
  }
}

/**
 * Checks a payment assertion against what the page requested. Every check
 * runs, even after a failure, so that a surprising browser result can be read
 * in full.
 *
 * @param assertion what the browser returned
 * @param publicKeySpki the P-256 key saved at registration
 * @param requested the values passed to the dialog
 */
export async function verifyAssertion(
  assertion: Assertion,
  publicKeySpki: Uint8Array<ArrayBuffer>,
  requested: PaymentFields,
): Promise<Check[]> {
  const text = decode(assertion.clientDataJSON);
  const data = parse(text);
  const checks: Check[] = [];

  const equal = (
    id: string,
    label: string,
    found: unknown,
    expected: unknown,
  ) => {
    const ok = found === expected;
    checks.push({
      id,
      label,
      ok,
      detail: ok
        ? String(expected ?? "Absent, as requested")
        : `Expected ${JSON.stringify(expected) ?? "nothing"}, found ${JSON.stringify(found) ?? "nothing"}`,
    });
  };

  const signed = await signatureIsValid(assertion, publicKeySpki);
  checks.push({
    id: "signature",
    label: "Signature",
    ok: signed,
    detail: signed
      ? "Valid for the registered P-256 key"
      : "Not valid for the registered P-256 key",
  });

  equal("type", "Type", read(data, "type"), "payment.get");
  equal("challenge", "Challenge", read(data, "challenge"), requested.challenge);
  equal("origin", "Origin", read(data, "origin"), requested.origin);
  equal("crossOrigin", "Cross-origin", read(data, "crossOrigin"), false);

  const rpIdHash = await sha256(new TextEncoder().encode(requested.rpId));
  const wholeData =
    assertion.authenticatorData.length >= AUTHENTICATOR_DATA_MIN_BYTES;
  const rpIdMatches =
    wholeData &&
    sameBytes(assertion.authenticatorData.subarray(0, 32), rpIdHash);
  checks.push({
    id: "rpIdHash",
    label: "Relying party hash",
    ok: rpIdMatches,
    detail: rpIdMatches
      ? `SHA-256 of ${requested.rpId}`
      : `Not the SHA-256 of ${requested.rpId}`,
  });

  const flags = wholeData ? (assertion.authenticatorData[32] ?? 0) : 0;
  const present = (flags & USER_PRESENT) !== 0;
  const verified = (flags & USER_VERIFIED) !== 0;
  checks.push({
    id: "flags",
    label: "User present and verified",
    ok: present && verified,
    detail: `Flags 0x${flags.toString(16).padStart(2, "0")}: ${present ? "present" : "not present"}, ${verified ? "verified" : "not verified"}`,
  });

  const { instrument, total } = requested;
  const payment = read(data, "payment");
  equal(
    "payment.rpId",
    "Payment relying party",
    read(payment, "rpId"),
    requested.rpId,
  );
  equal(
    "payment.topOrigin",
    "Top origin",
    read(payment, "topOrigin"),
    requested.origin,
  );
  equal(
    "payment.payeeName",
    "Payee name",
    read(payment, "payeeName"),
    requested.payeeName,
  );
  equal(
    "payment.payeeOrigin",
    "Payee origin",
    read(payment, "payeeOrigin"),
    undefined,
  );
  equal(
    "payment.total.value",
    "Amount",
    read(payment, "total", "value"),
    total.value,
  );
  equal(
    "payment.total.currency",
    "Currency",
    read(payment, "total", "currency"),
    total.currency,
  );
  equal(
    "payment.instrument.icon",
    "Instrument icon",
    read(payment, "instrument", "icon"),
    instrument.icon,
  );
  equal(
    "payment.instrument.displayName",
    "Instrument name",
    read(payment, "instrument", "displayName"),
    instrument.displayName,
  );
  equal(
    "payment.instrument.details",
    "Instrument details",
    read(payment, "instrument", "details"),
    instrument.details,
  );

  const layout = matchLayout(text, requested);
  checks.push({
    id: "layout",
    label: "Exact text layout",
    ok: layout.ok,
    detail: layout.ok
      ? `Matches byte for byte. Empty logo list: ${layout.logosMember ? "written" : "omitted"}. Browser-bound key: ${layout.browserBoundKey ? "present" : "absent"}. Extra Chromium member: ${layout.extraMember ? "present" : "absent"}.`
      : layout.reason,
  });
  return checks;
}
