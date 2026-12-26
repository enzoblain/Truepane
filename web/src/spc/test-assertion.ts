/** Generated assertions for the tests, signed with a throwaway key. */
import { expectedPrefix, type PaymentFields } from "./client-data";
import { toBase64Url } from "./encoding";
import type { Assertion } from "./verify";

/** Makes a throwaway P-256 key, as an authenticator would. */
export function generateKeys(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
}

/**
 * GENERATED test data: builds an assertion with a throwaway key, following the
 * layout read in Chromium's source. Nothing here was captured from a browser.
 */
export async function generateAssertion(
  requested: PaymentFields,
  options: {
    suffix?: string;
    flags?: number;
    text?: string;
    /** A key to use again, instead of a new one. */
    keys?: CryptoKeyPair;
  } = {},
): Promise<{ assertion: Assertion; publicKeySpki: Uint8Array<ArrayBuffer> }> {
  const { publicKey, privateKey } = options.keys ?? (await generateKeys());
  const encoder = new TextEncoder();
  const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

  const text =
    options.text ?? `${expectedPrefix(requested)}${options.suffix ?? "}}"}`;
  const clientDataJSON = encoder.encode(text);
  const authenticatorData = new Uint8Array([
    ...(await hash(encoder.encode(requested.rpId))),
    options.flags ?? 0x05,
    ...[0, 0, 0, 0],
  ]);
  const signed = new Uint8Array([
    ...authenticatorData,
    ...(await hash(clientDataJSON)),
  ]);
  const raw = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      signed,
    ),
  );
  return {
    assertion: { clientDataJSON, authenticatorData, signature: rawToDer(raw) },
    publicKeySpki: new Uint8Array(
      await crypto.subtle.exportKey("spki", publicKey),
    ),
  };
}

/** Encodes `r || s` as DER, the form authenticators return. */
export function rawToDer(raw: Uint8Array): Uint8Array<ArrayBuffer> {
  const integer = (bytes: Uint8Array) => {
    let value = [...bytes];
    while (value.length > 1 && value[0] === 0) value = value.slice(1);
    if ((value[0] ?? 0) >= 0x80) value.unshift(0);
    return [0x02, value.length, ...value];
  };
  const body = [...integer(raw.subarray(0, 32)), ...integer(raw.subarray(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

/** A request with every optional field in use. */
export const sampleRequest: PaymentFields = {
  challenge: toBase64Url(new Uint8Array(32).fill(7)),
  origin: "http://localhost:5173",
  rpId: "localhost",
  payeeName: "Karim",
  total: { value: "5.00", currency: "USD" },
  instrument: {
    icon: "http://localhost:5173/instrument.png",
    displayName: "Truepane wallet",
    details: "Stellar testnet",
  },
};
