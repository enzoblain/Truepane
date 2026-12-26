/** The form of a P-256 signature that Soroban accepts. */

export const COORDINATE_BYTES = 32;
const CURVE_ORDER =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/**
 * Returns the equivalent signature with `s` in the lower half of the curve
 * order. Authenticators may return either form; Soroban accepts only this one.
 *
 * @param {Uint8Array} raw 64 bytes, `r || s`
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function toLowS(raw) {
  const result = new Uint8Array(raw);
  let s = 0n;
  for (const byte of raw.subarray(COORDINATE_BYTES)) {
    s = (s << 8n) | BigInt(byte);
  }
  if (s > CURVE_ORDER / 2n) {
    s = CURVE_ORDER - s;
    for (let i = result.length - 1; i >= COORDINATE_BYTES; i -= 1) {
      result[i] = Number(s & 0xffn);
      s >>= 8n;
    }
  }
  return result;
}
