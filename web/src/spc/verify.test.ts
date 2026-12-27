import { describe, expect, it } from "vitest";
import type { PaymentFields } from "./client-data";
import { expectedPrefix } from "./client-data";
import { derToRaw, toLowS } from "./signature";
import { generateAssertion, rawToDer, sampleRequest } from "./test-assertion";
import { verifyAssertion } from "./verify";

/** Ids of the checks that fail when `signed` was requested as `requested`. */
async function failures(
  requested: PaymentFields,
  signed: PaymentFields = sampleRequest,
  options: Parameters<typeof generateAssertion>[1] = {},
) {
  const { assertion, publicKeySpki } = await generateAssertion(signed, options);
  const checks = await verifyAssertion(assertion, publicKeySpki, requested);
  return checks.filter((check) => !check.ok).map((check) => check.id);
}

describe("verifyAssertion", () => {
  it("accepts an honest payment, with or without instrument details", async () => {
    expect(await failures(sampleRequest)).toEqual([]);
    const { details: _, ...instrument } = sampleRequest.instrument;
    const bare = { ...sampleRequest, instrument };
    expect(await failures(bare, bare)).toEqual([]);
  });

  it("accepts the low-s form of a signature", async () => {
    const { assertion, publicKeySpki } = await generateAssertion(sampleRequest);
    const signature = rawToDer(toLowS(derToRaw(assertion.signature)));
    const checks = await verifyAssertion(
      { ...assertion, signature },
      publicKeySpki,
      sampleRequest,
    );
    expect(checks.every((check) => check.ok)).toBe(true);
  });

  it.each<[string, Partial<PaymentFields>, string[]]>([
    ["challenge", { challenge: "AAAA" }, ["challenge", "layout"]],
    [
      "origin",
      { origin: "https://evil.example" },
      ["origin", "payment.topOrigin", "layout"],
    ],
    [
      "relying party",
      { rpId: "evil.example" },
      ["rpIdHash", "payment.rpId", "layout"],
    ],
    ["payee", { payeeName: "Mallory" }, ["payment.payeeName", "layout"]],
    [
      "amount",
      { total: { value: "500.00", currency: "USD" } },
      ["payment.total.value", "layout"],
    ],
    [
      "currency",
      { total: { value: "5.00", currency: "EUR" } },
      ["payment.total.currency", "layout"],
    ],
    [
      "instrument",
      {
        instrument: {
          icon: "https://evil.example/i.png",
          displayName: "Other",
          details: "Other",
        },
      },
      [
        "payment.instrument.icon",
        "payment.instrument.displayName",
        "payment.instrument.details",
        "layout",
      ],
    ],
  ])("reports a different %s", async (_, change, expected) => {
    expect(await failures({ ...sampleRequest, ...change })).toEqual(expected);
  });

  it("reports an ordinary passkey signature", async () => {
    const text = expectedPrefix(sampleRequest).replace(
      "payment.get",
      "webauthn.get",
    );
    expect(
      await failures(sampleRequest, sampleRequest, { text: `${text}}}` }),
    ).toEqual(["type", "layout"]);
  });

  it.each([0x00, 0x01, 0x04])("reports flags 0x0%i", async (flags) => {
    expect(await failures(sampleRequest, sampleRequest, { flags })).toEqual([
      "flags",
    ]);
  });

  it("reports text changed after signing, another key and malformed input", async () => {
    const { assertion, publicKeySpki } = await generateAssertion(sampleRequest);
    const other = await generateAssertion(sampleRequest);
    const failed = async (
      changed: Partial<typeof assertion>,
      key = publicKeySpki,
    ) =>
      (await verifyAssertion({ ...assertion, ...changed }, key, sampleRequest))
        .filter((check) => !check.ok)
        .map((check) => check.id);

    const tampered = new TextEncoder().encode(
      new TextDecoder()
        .decode(assertion.clientDataJSON)
        .replace("Karim", "Karin"),
    );
    expect(await failed({ clientDataJSON: tampered })).toEqual([
      "signature",
      "payment.payeeName",
      "layout",
    ]);
    expect(await failed({}, other.publicKeySpki)).toEqual(["signature"]);
    expect(await failed({ signature: new Uint8Array([1, 2]) })).toEqual([
      "signature",
    ]);
    // One byte short, although the hash and the flags are all there.
    const cut = assertion.authenticatorData.slice(0, 36);
    expect(await failed({ authenticatorData: cut })).toEqual([
      "signature",
      "rpIdHash",
      "flags",
    ]);
    expect(
      await failed({ clientDataJSON: new TextEncoder().encode("not json") }),
    ).toContain("type");
  });

  it("reports signed bytes that a lenient decoder would accept", async () => {
    const bom = `\ufeff${expectedPrefix(sampleRequest)}}}`;
    const failed = await failures(sampleRequest, sampleRequest, { text: bom });
    expect(failed).toContain("layout");
    expect(failed).not.toContain("signature");

    const { assertion, publicKeySpki } = await generateAssertion(sampleRequest);
    const clientDataJSON = new Uint8Array([...assertion.clientDataJSON, 0xff]);
    const checks = await verifyAssertion(
      { ...assertion, clientDataJSON },
      publicKeySpki,
      sampleRequest,
    );
    expect(checks.find((check) => check.id === "layout")?.ok).toBe(false);
  });
});
