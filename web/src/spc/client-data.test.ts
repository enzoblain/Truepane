import { describe, expect, it } from "vitest";
import { chromiumJsonString, expectedPrefix, matchLayout } from "./client-data";
import { sampleRequest } from "./test-assertion";

const KEY = ',"browserBoundPublicKey":"pQECAyYgASFYIA"';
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
        browserBoundKey,
        extraMember,
      });
    },
  );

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
    ["trailing text", `${prefix}}} `],
    ["a cut text", prefix],
  ])("refuses %s", (_, text) => {
    expect(matchLayout(text, sampleRequest).ok).toBe(false);
  });
});
