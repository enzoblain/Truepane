/** Reads the signature that an authenticator returns. */
import { COORDINATE_BYTES } from "../shared/signature.mjs";

export { toLowS } from "../shared/signature.mjs";

/**
 * Converts the DER signature returned by an authenticator to the 64-byte
 * `r || s` form used by WebCrypto and Soroban.
 * @throws Error when the input is not a DER P-256 signature.
 */
export function derToRaw(der: Uint8Array): Uint8Array<ArrayBuffer> {
  if (der[0] !== 0x30 || der[1] !== der.length - 2) {
    throw new Error("The signature is not a DER sequence");
  }
  const raw = new Uint8Array(COORDINATE_BYTES * 2);
  let offset = 2;
  for (const end of [COORDINATE_BYTES, COORDINATE_BYTES * 2]) {
    const length = der[offset + 1];
    if (der[offset] !== 0x02 || !length) {
      throw new Error("The signature holds an unexpected DER value");
    }
    let value = der.subarray(offset + 2, offset + 2 + length);
    if (value.length !== length) {
      throw new Error("The signature is cut short");
    }
    while (value.length > 1 && value[0] === 0) value = value.subarray(1);
    if (value.length > COORDINATE_BYTES) {
      throw new Error("The signature is too long for P-256");
    }
    raw.set(value, end - value.length);
    offset += 2 + length;
  }
  if (offset !== der.length) {
    throw new Error("The signature has trailing bytes");
  }
  return raw;
}
