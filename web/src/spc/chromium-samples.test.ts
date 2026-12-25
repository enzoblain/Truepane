import { describe, expect, it } from "vitest";
import chromium from "../../../contracts/chromium-samples.json";
import { matchLayout, type PaymentFields } from "./client-data";
import { fromBase64Url, toBase64Url } from "./encoding";
import { derToRaw, toLowS } from "./signature";
import { type Assertion, verifyAssertion } from "./verify";

// Signed by real Chromium code, approved automatically. The contract's tests
// read the same file.
const publicKeySpki = fromBase64Url(chromium.publicKeySpki);

/** Joins the three parts of the captured `authenticatorData`. */
function authenticatorBytes(
  parts: (typeof chromium.samples)[number]["authenticator"],
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(37);
  bytes.set(fromBase64Url(parts.rpIdHash));
  bytes[32] = parts.flags;
  new DataView(bytes.buffer).setUint32(33, parts.signCount);
  return bytes;
}

describe.each(chromium.samples)("Chromium sample: $name", (sample) => {
  const assertion: Assertion = {
    clientDataJSON: new TextEncoder().encode(sample.text),
    authenticatorData: authenticatorBytes(sample.authenticator),
    signature: fromBase64Url(sample.signatureDer),
  };

  /** Ids of the checks that fail once the sample or the request is changed. */
  async function failures(
    changed: Partial<Assertion> = {},
    requested: Partial<PaymentFields> = {},
  ) {
    const checks = await verifyAssertion(
      { ...assertion, ...changed },
      publicKeySpki,
      { ...sample.requested, ...requested },
    );
    return checks.filter((check) => !check.ok).map((check) => check.id);
  }

  const rewritten = (find: string, replace: string) => {
    expect(sample.text).toContain(find);
    const text = sample.text.replace(find, () => replace);
    return { clientDataJSON: new TextEncoder().encode(text) };
  };

  it("is accepted", async () => {
    expect(await failures()).toEqual([]);
    expect(matchLayout(sample.text, sample.requested)).toMatchObject({
      ok: true,
      extraMembers: sample.extraMember ? ["other_keys_can_be_added_here"] : [],
    });
  });

  it("gives the signature the contract receives", () => {
    const signature = toLowS(derToRaw(assertion.signature));
    expect(toBase64Url(signature)).toBe(sample.signatureLowS);
  });

  it("is refused for another amount or payee", async () => {
    const total = { value: "500.00", currency: "USD" };
    expect(await failures({}, { total })).toEqual([
      "payment.total.value",
      "layout",
    ]);
    expect(await failures({}, { payeeName: "Mallory" })).toEqual([
      "payment.payeeName",
      "layout",
    ]);
  });

  it("is refused once altered", async () => {
    expect(
      await failures(rewritten('"value":"5.00"', '"value":"500.00"')),
    ).toEqual(["signature", "payment.total.value", "layout"]);
    expect(
      await failures(rewritten(sample.requested.payeeName, "Mallory")),
    ).toEqual(["signature", "payment.payeeName", "layout"]);
    // The layout accepts added members, so only the signature reveals this one.
    const added = `${sample.text.slice(0, -1)},"later":1}`;
    expect(
      await failures({ clientDataJSON: new TextEncoder().encode(added) }),
    ).toEqual(["signature"]);
    const authenticatorData = authenticatorBytes({
      ...sample.authenticator,
      flags: 0x01,
    });
    expect(await failures({ authenticatorData })).toEqual([
      "signature",
      "flags",
    ]);
  });
});
