import { afterEach, expect, it, vi } from "vitest";
import { checkSupport } from "./browser";

afterEach(() => vi.unstubAllGlobals());

const browserSaying = (availability: string) =>
  vi.stubGlobal("window", {
    isSecureContext: true,
    PublicKeyCredential: {},
    PaymentRequest: {
      securePaymentConfirmationAvailability: async () => availability,
    },
  });

it("accepts a browser that has the dialog", async () => {
  browserSaying("available");
  expect(await checkSupport()).toEqual({ ok: true });
});

it("gives details to report only for an unexpected answer", async () => {
  browserSaying("unavailable-feature-not-enabled");
  expect(await checkSupport()).not.toHaveProperty("details");
  browserSaying("unavailable-unknown-reason");
  expect(await checkSupport()).toMatchObject({
    ok: false,
    details: "unavailable-unknown-reason",
  });
});
