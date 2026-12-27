/** The public key of a passkey, in the form that a contract reads. */

/** An uncompressed P-256 point: 0x04, x, y. It ends every SPKI encoding. */
const POINT_BYTES = 65;

/**
 * Takes the public point out of the encoding that browsers and Node.js give.
 *
 * @param {Uint8Array} spki the key as `SubjectPublicKeyInfo`, in DER
 * @returns {Uint8Array<ArrayBuffer>} 65 bytes
 */
export const publicPoint = (spki) =>
  new Uint8Array(spki.subarray(-POINT_BYTES));
