/** Encodes bytes as base64url without padding, the form used by WebAuthn. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/**
 * Decodes base64url, padded or not.
 * @throws DOMException when the text is not valid base64.
 */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** Copies a WebAuthn buffer into a plain byte array. */
export function toBytes(
  source: ArrayBuffer | Uint8Array,
): Uint8Array<ArrayBuffer> {
  return new Uint8Array(source);
}

/** Compares two byte arrays. Not constant time: only public data is compared. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

/** Encodes bytes as lowercase hex, the form of transaction and code hashes. */
export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Decodes hex made of whole bytes. */
export function fromHex(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(text.match(/../g) ?? [], (byte) =>
    Number.parseInt(byte, 16),
  );
}
