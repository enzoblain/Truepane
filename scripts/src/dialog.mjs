/**
 * What the payment dialog shows for a call, the text the browser signs, and a
 * GENERATED signature over it. The layout is described in docs/dialog-spike.md
 * and tested on contracts/dialog-examples.json, like the contract.
 */
import { createHash, generateKeyPairSync, sign } from "node:crypto";

const HALF_ADDRESS = 28;
const COORDINATE_BYTES = 32;
const CURVE_ORDER =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
/** Flags of the authenticator data: user present and verified. */
const PRESENT_AND_VERIFIED = 0x05;

/**
 * The lines of the dialog that depend on the call.
 * @typedef {object} DialogLines
 * @property {string} payeeName
 * @property {{ value: string, currency: string }} total
 * @property {{ displayName: string, details: string }} instrument
 */

/**
 * The page a wallet belongs to, as the browser writes it.
 * @typedef {{ origin: string, rpId: string, icon: string }} Site
 */

const sha256 = (data) => createHash("sha256").update(data).digest();

/**
 * Writes an amount as the contract does: in full, with at least two decimals
 * and without the zeros that follow the second one.
 *
 * @param {bigint} units amount in the token's smallest unit
 * @param {number} decimals
 */
export function amountText(units, decimals) {
  const digits = units.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

/**
 * Lines for a payment to an active contact.
 * @returns {DialogLines}
 */
export function contactLines(name, value, currency) {
  return {
    payeeName: name,
    total: { value, currency },
    instrument: {
      displayName: "Truepane wallet",
      details: "Stellar testnet",
    },
  };
}

/**
 * Lines for a payment to any other address, shown in two halves.
 * @returns {DialogLines}
 */
export function addressLines(address, value, currency) {
  return {
    payeeName: address.slice(0, HALF_ADDRESS),
    total: { value, currency },
    instrument: {
      displayName: "Payee address, second half",
      details: address.slice(HALF_ADDRESS),
    },
  };
}

/**
 * Lines for a message that pays nothing, such as `Add contact Karim`.
 * @returns {DialogLines}
 */
export function messageLines(message, address) {
  return {
    payeeName: message,
    total: { value: "0.00", currency: "XXX" },
    instrument: {
      displayName: address.slice(0, HALF_ADDRESS),
      details: address.slice(HALF_ADDRESS),
    },
  };
}

/**
 * The `clientDataJSON` of a payment dialog. JSON.stringify gives Chromium's
 * text here because no value holds a control character.
 *
 * @param {DialogLines} lines
 * @param {Site} site
 * @param {string} challenge base64url, no padding
 */
export function paymentText(lines, site, challenge) {
  return JSON.stringify({
    type: "payment.get",
    challenge,
    origin: site.origin,
    crossOrigin: false,
    payment: {
      rpId: site.rpId,
      topOrigin: site.origin,
      payeeName: lines.payeeName,
      paymentEntitiesLogos: [],
      total: { value: lines.total.value, currency: lines.total.currency },
      instrument: {
        icon: site.icon,
        displayName: lines.instrument.displayName,
        details: lines.instrument.details,
      },
    },
  });
}

/** The `clientDataJSON` of an ordinary passkey prompt, which shows no payment. */
export function passkeyText(site, challenge) {
  return JSON.stringify({
    type: "webauthn.get",
    challenge,
    origin: site.origin,
    crossOrigin: false,
  });
}

/** Makes a throwaway P-256 key, which stays in memory. */
export function generateOwner() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  // An uncompressed point ends every SPKI encoding of the key.
  const point = publicKey.export({ format: "der", type: "spki" }).subarray(-65);
  return { point, privateKey };
}

/**
 * Signs a text as an authenticator would. No browser and no person is involved.
 *
 * @param {import("node:crypto").KeyObject} privateKey
 * @param {string} rpId
 * @param {string} text the `clientDataJSON`
 */
export function generateAssertion(privateKey, rpId, text) {
  const clientDataJSON = Buffer.from(text);
  const authenticatorData = Buffer.concat([
    sha256(rpId),
    Buffer.from([PRESENT_AND_VERIFIED, 0, 0, 0, 0]),
  ]);
  const signature = sign(
    "sha256",
    Buffer.concat([authenticatorData, sha256(clientDataJSON)]),
    { key: privateKey, dsaEncoding: "ieee-p1363" },
  );
  return { authenticatorData, clientDataJSON, signature: toLowS(signature) };
}

/** Soroban accepts only the form of a signature with the lower `s`. */
export function toLowS(signature) {
  const s = BigInt(`0x${signature.subarray(COORDINATE_BYTES).toString("hex")}`);
  if (s <= CURVE_ORDER / 2n) return signature;
  const low = (CURVE_ORDER - s)
    .toString(16)
    .padStart(2 * COORDINATE_BYTES, "0");
  return Buffer.concat([
    signature.subarray(0, COORDINATE_BYTES),
    Buffer.from(low, "hex"),
  ]);
}
