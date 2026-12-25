import { afterEach, expect, it, vi } from "vitest";
import { checkSupport } from "./browser";

afterEach(() => vi.unstubAllGlobals());

const browserSaying = (availability: string | Error) =>
  vi.stubGlobal("window", {
    isSecureContext: true,
    PublicKeyCredential: {},
    PaymentRequest: {
      securePaymentConfirmationAvailability: async () => {
        if (availability instanceof Error) throw availability;
        return availability;
      },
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

it("reports an exception, except the one that means unsupported", async () => {
  browserSaying(new DOMException("No dialog", "NotSupportedError"));
  const unsupported = await checkSupport();
  expect(unsupported.ok).toBe(false);
  expect(unsupported).not.toHaveProperty("details");
  browserSaying(new Error("Unexpected"));
  expect(await checkSupport()).toMatchObject({
    ok: false,
    details: "unavailable-unknown-reason",
  });
});
