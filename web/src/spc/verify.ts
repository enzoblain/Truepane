/** Checks what a payment dialog returned, one step at a time. */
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
 * Compares members of the signed text with what was requested.
 *
 * @param data the parsed text
 * @param rows path of the member, which is also the id of its check, then its
 *   label and the only value it may hold
 */
function memberChecks(
  data: unknown,
  rows: [path: string, label: string, expected: unknown][],
): Check[] {
  return rows.map(([path, label, expected]) => {
    const found = read(data, ...path.split("."));
    const ok = found === expected;
    return {
      id: path,
      label,
      ok,
      detail: ok
        ? String(expected ?? "Absent, as requested")
        : `Expected ${JSON.stringify(expected) ?? "nothing"}, found ${JSON.stringify(found) ?? "nothing"}`,
    };
  });
}

async function signatureCheck(
  assertion: Assertion,
  publicKeySpki: Uint8Array<ArrayBuffer>,
): Promise<Check> {
  const ok = await signatureIsValid(assertion, publicKeySpki);
  return {
    id: "signature",
    label: "Signature",
    ok,
    detail: `${ok ? "Valid" : "Not valid"} for the registered P-256 key`,
  };
}

/** Checks the site and the flags that the authenticator signed. */
async function authenticatorChecks(
  data: Uint8Array<ArrayBuffer>,
  rpId: string,
): Promise<Check[]> {
  const rpIdHash = await sha256(new TextEncoder().encode(rpId));
  const whole = data.length >= AUTHENTICATOR_DATA_MIN_BYTES;
  const matches = whole && sameBytes(data.subarray(0, 32), rpIdHash);
  const flags = whole ? (data[32] ?? 0) : 0;
  const present = (flags & USER_PRESENT) !== 0;
  const verified = (flags & USER_VERIFIED) !== 0;
  return [
    {
      id: "rpIdHash",
      label: "Relying party hash",
      ok: matches,
      detail: `${matches ? "" : "Not the "}SHA-256 of ${rpId}`,
    },
    {
      id: "flags",
      label: "User present and verified",
      ok: present && verified,
      detail: `Flags 0x${flags.toString(16).padStart(2, "0")}: ${present ? "present" : "not present"}, ${verified ? "verified" : "not verified"}`,
    },
  ];
}

function layoutCheck(text: string, requested: PaymentFields): Check {
  const layout = matchLayout(text, requested);
  return {
    id: "layout",
    label: "Exact text layout",
    ok: layout.ok,
    detail: layout.ok
      ? `Matches byte for byte. Empty logo list: ${layout.logosMember ? "written" : "omitted"}. Browser-bound key: ${layout.browserBoundKey ? "present" : "absent"}. Extra members: ${layout.extraMembers.join(", ") || "none"}.`
      : layout.reason,
  };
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
  const { challenge, origin, rpId, payeeName, total, instrument } = requested;
  return [
    await signatureCheck(assertion, publicKeySpki),
    ...memberChecks(data, [
      ["type", "Type", "payment.get"],
      ["challenge", "Challenge", challenge],
      ["origin", "Origin", origin],
      ["crossOrigin", "Cross-origin", false],
    ]),
    ...(await authenticatorChecks(assertion.authenticatorData, rpId)),
    ...memberChecks(data, [
      ["payment.rpId", "Payment relying party", rpId],
      ["payment.topOrigin", "Top origin", origin],
      ["payment.payeeName", "Payee name", payeeName],
      ["payment.payeeOrigin", "Payee origin", undefined],
      ["payment.total.value", "Amount", total.value],
      ["payment.total.currency", "Currency", total.currency],
      ["payment.instrument.icon", "Instrument icon", instrument.icon],
      [
        "payment.instrument.displayName",
        "Instrument name",
        instrument.displayName,
      ],
      ["payment.instrument.details", "Instrument details", instrument.details],
    ]),
    layoutCheck(text, requested),
  ];
}
