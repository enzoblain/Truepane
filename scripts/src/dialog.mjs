/**
 * The texts that a browser signs, and a GENERATED signature over them. What the
 * dialog is asked to show is shared with the web app.
 */
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { expectedPrefix, paymentFields } from "../../web/src/shared/dialog.mjs";
import { publicPoint } from "../../web/src/shared/public-key.mjs";
import { toLowS } from "../../web/src/shared/signature.mjs";

export {
  addressLines,
  amountText,
  contactLines,
  messageLines,
} from "../../web/src/shared/dialog.mjs";

/** Flags of the authenticator data: user present and verified. */
const PRESENT_AND_VERIFIED = 0x05;

const sha256 = (data) => createHash("sha256").update(data).digest();

/**
 * The `clientDataJSON` of a payment dialog.
 *
 * @param {import("../../web/src/shared/dialog.mjs").DialogLines} lines
 * @param {import("../../web/src/shared/dialog.mjs").Site} site
 * @param {string} challenge base64url, no padding
 */
export const paymentText = (lines, site, challenge) =>
  `${expectedPrefix(paymentFields(lines, site, challenge))}}}`;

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
  const spki = publicKey.export({ format: "der", type: "spki" });
  const point = Buffer.from(publicPoint(spki));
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
  return {
    authenticatorData,
    clientDataJSON,
    signature: Buffer.from(toLowS(signature)),
  };
}
