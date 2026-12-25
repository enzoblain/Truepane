import { describe, expect, it } from "vitest";
import { chromiumJsonString, expectedPrefix, matchLayout } from "./client-data";
import { sampleRequest } from "./test-assertion";

const KEY = ',"browserBoundPublicKey":"pQECAyYgASFYIA"';
// Written out rather than imported, so that a change to the code is noticed.
const EXTRA =
  ',"other_keys_can_be_added_here":"do not compare clientDataJSON against a template. See https://goo.gl/yabPex"';
describe("chromiumJsonString", () => {
  it("escapes only quotes, backslashes and control characters", () => {
    expect(chromiumJsonString('a"b\\c\n\u001f/é😀')).toBe(
      '"a\\"b\\\\c\\u000a\\u001f/é😀"',
    );
  });
});

describe("matchLayout", () => {
  const prefix = expectedPrefix(sampleRequest);

  it("writes the members in Chromium's order", () => {
    expect(`${prefix}}}`).toBe(
      '{"type":"payment.get","challenge":"BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc","origin":"http://localhost:5173","crossOrigin":false,"payment":{"rpId":"localhost","topOrigin":"http://localhost:5173","payeeName":"Karim","paymentEntitiesLogos":[],"total":{"value":"5.00","currency":"USD"},"instrument":{"icon":"http://localhost:5173/instrument.png","displayName":"Truepane wallet","details":"Stellar testnet"}}}',
    );
  });

  it.each([
    ["nothing", "", "", null, false],
    ["a browser-bound key", KEY, "", "pQECAyYgASFYIA", false],
    ["the extra member", "", EXTRA, null, true],
    ["both", KEY, EXTRA, "pQECAyYgASFYIA", true],
  ])(
    "accepts %s after the payment details",
    (_, key, extra, browserBoundKey, extraMember) => {
      expect(matchLayout(`${prefix}${key}}${extra}}`, sampleRequest)).toEqual({
        ok: true,
        logosMember: true,
        browserBoundKey,
        extraMember,
      });
    },
  );

  it("accepts an omitted logo list, as the specification writes it", () => {
    const text = `${expectedPrefix(sampleRequest, false)}}}`;
    expect(text).not.toContain("paymentEntitiesLogos");
    expect(matchLayout(text, sampleRequest)).toMatchObject({
      ok: true,
      logosMember: false,
    });
  });

  it.each([
    ["another payee", `${prefix}}}`.replace("Karim", "Karin")],
    ["another amount", `${prefix}}}`.replace("5.00", "500")],
    [
      "a payee origin",
      `${prefix}}}`.replace(
        ',"paymentE',
        ',"payeeOrigin":"https://a.example","paymentE',
      ),
    ],
    ["an unknown member", `${prefix},"payeeName":"Mallory"}}`],
    ["a new displayed field", `${prefix},"payeeNote":"Refund to you"}}`],
    ["a new field after the key", `${prefix}${KEY},"payeeNote":"Refund"}}`],
    ["a new outer field", `${prefix}},"note":"Refund to you"}`],
    ["a field after the extra member", `${prefix}}${EXTRA},"note":"x"}`],
    [
      "another extra member text",
      `${prefix}}${EXTRA.replace("do not", "do")}}`,
    ],
    ["a key with an escape", `${prefix},"browserBoundPublicKey":"a\\"b"}}`],
    [
      "a non-empty logo list",
      `${prefix}}}`.replace("[]", '[{"url":"","label":"x"}]'),
    ],
    ["trailing text", `${prefix}}} `],
    ["a cut text", prefix],
  ])("refuses %s", (_, text) => {
    expect(matchLayout(text, sampleRequest).ok).toBe(false);
  });
});
