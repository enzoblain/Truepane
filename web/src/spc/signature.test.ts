import { describe, expect, it } from "vitest";
import { fromHex } from "./encoding";
import { derToRaw, toLowS } from "./signature";
import { rawToDer } from "./test-assertion";
import wycheproof from "./wycheproof-p256.json";

const ORDER =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const bytes = (value: bigint) =>
  Uint8Array.from(
    value.toString(16).padStart(64, "0").match(/../g) ?? [],
    (h) => Number.parseInt(h, 16),
  );
const signature = (r: bigint, s: bigint) =>
  new Uint8Array([...bytes(r), ...bytes(s)]);

describe("derToRaw", () => {
  it.each([
    ["short values", signature(1n, 0x7fn)],
    ["values that need a sign byte", signature(1n << 255n, ORDER - 1n)],
  ])("round-trips %s", (_, raw) => {
    expect(derToRaw(rawToDer(raw))).toEqual(raw);
  });

  it.each([
    ["an empty input", new Uint8Array()],
    ["a cut signature", rawToDer(signature(5n, 9n)).slice(0, -1)],
    ["trailing bytes", new Uint8Array([0x30, 7, 2, 1, 1, 2, 1, 1, 0])],
  ])("refuses %s", (_, der) => {
    expect(() => derToRaw(der)).toThrow();
  });
});

describe("toLowS", () => {
  it("negates a high s and leaves a low one alone", () => {
    expect(toLowS(signature(3n, ORDER - 5n))).toEqual(signature(3n, 5n));
    expect(toLowS(signature(3n, 5n))).toEqual(signature(3n, 5n));
  });
});

/**
 * A few vectors of Project Wycheproof; the file names its source and licence.
 * `derToRaw` is more tolerant than DER on one point: it accepts an integer with
 * a sign byte missing or in excess, which is still the same number.
 */
describe("Wycheproof vectors", () => {
  const named = (result: string) =>
    wycheproof.tests.filter((vector) => vector.result === result);

  it.each(named("valid"))(
    "converts a signature that stays valid: $tcId, $comment",
    async ({ publicKey, msg, sig }) => {
      const key = await crypto.subtle.importKey(
        "raw",
        fromHex(publicKey),
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"],
      );
      const lowered = toLowS(derToRaw(fromHex(sig)));
      const s = BigInt(
        `0x${Buffer.from(lowered.subarray(32)).toString("hex")}`,
      );
      expect(s <= ORDER / 2n).toBe(true);
      const verified = await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        lowered,
        fromHex(msg),
      );
      expect(verified).toBe(true);
    },
  );

  it.each(named("invalid"))(
    "refuses a malformed one: $tcId, $comment",
    ({ sig }) => {
      expect(() => derToRaw(fromHex(sig))).toThrow();
    },
  );
});
