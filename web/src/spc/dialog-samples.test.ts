import { describe, expect, it } from "vitest";
import dialog from "../../../contracts/dialog-samples.json";
import { matchLayout } from "./client-data";
import { fromBase64Url, toBase64Url } from "./encoding";
import { derToRaw, toLowS } from "./signature";
import { verifyAssertion } from "./verify";

// Exported by the test page after a person confirmed Chrome's real dialog.
// The uncompressed key becomes the SPKI form that a browser gives.
const P256_SPKI_PREFIX = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE";

const spki = (publicKey: string) => {
  const prefix = fromBase64Url(P256_SPKI_PREFIX).slice(0, 26);
  const key = fromBase64Url(publicKey);
  const bytes = new Uint8Array(prefix.length + key.length);
  bytes.set(prefix);
  bytes.set(key, prefix.length);
  return bytes;
};

describe("samples from Chrome's real dialog", () => {
  it("cover each kind of payee", () => {
    expect(new Set(dialog.samples.map((sample) => sample.case))).toEqual(
      new Set(["contact", "full-address", "split-address"]),
    );
  });

  it.each(dialog.samples)("$case, $capturedAt: is accepted", async (sample) => {
    const assertion = {
      clientDataJSON: fromBase64Url(sample.clientDataJSON),
      authenticatorData: fromBase64Url(sample.authenticatorData),
      signature: fromBase64Url(sample.signatureDer),
    };
    const failures = async (requested: typeof sample.requested) =>
      (await verifyAssertion(assertion, spki(sample.publicKey), requested))
        .filter((check) => !check.ok)
        .map((check) => check.id);

    expect(await failures(sample.requested)).toEqual([]);
    expect(matchLayout(sample.clientDataText, sample.requested).ok).toBe(true);
    expect(toBase64Url(toLowS(derToRaw(assertion.signature)))).toBe(
      sample.signatureLowS,
    );
    const total = { value: "500.00", currency: "USD" };
    expect(await failures({ ...sample.requested, total })).toEqual([
      "payment.total.value",
      "layout",
    ]);
  });
});
