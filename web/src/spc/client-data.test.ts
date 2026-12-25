import { describe, expect, it } from "vitest";
import { chromiumJsonString, expectedPrefix, matchLayout } from "./client-data";
import { sampleRequest } from "./test-assertion";

const KEY = ',"browserBoundPublicKey":"pQECAyYgASFYIA"';
// Chromium's current wording.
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
    ["nothing", "", "", null, []],
    ["a browser-bound key", KEY, "", "pQECAyYgASFYIA", []],
    ["Chromium's member", "", EXTRA, null, ["other_keys_can_be_added_here"]],
    ["both", KEY, EXTRA, "pQECAyYgASFYIA", ["other_keys_can_be_added_here"]],
    ["an unknown member", "", ',"later":"new wording"', null, ["later"]],
    [
      "several members of any type",
      "",
      ',"a":"\\"},\\\\","b":{"payment":[1,{"c":"]"}]},"d":true',
      null,
      ["a", "b", "d"],
    ],
  ])(
    "accepts %s after the payment details",
    (_, key, extra, browserBoundKey, extraMembers) => {
      expect(matchLayout(`${prefix}${key}}${extra}}`, sampleRequest)).toEqual({
        ok: true,
        logosMember: true,
        browserBoundKey,
        extraMembers,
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
    ["a second payment", `${prefix}},"payment":{"payeeName":"Mallory"}}`],
    ["a second payment, later", `${prefix}}${EXTRA},"payment":{}}`],
    ["an escaped payment name", `${prefix}},"pa\\u0079ment":{}}`],
    ["an outer top origin", `${prefix}},"topOrigin":"https://a.example"}`],
    ["a member without a value", `${prefix}},"later":}`],
    ["a member without a name", `${prefix}},}`],
    ["an unclosed string", `${prefix}},"later":"x}`],
    ["an unclosed object", `${prefix}},"later":{"x":1}`],
    ["a stray bracket", `${prefix}},"later":1]}`],
    ["text after the last brace", `${prefix}}${EXTRA}}{}`],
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

  it.each([
    "type",
    "challenge",
    "origin",
    "crossOrigin",
    "topOrigin",
    "payment",
  ])("refuses a second %s after payment", (name) => {
    expect(matchLayout(`${prefix}},"${name}":"x"}`, sampleRequest).ok).toBe(
      false,
    );
  });
});
