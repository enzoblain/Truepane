import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkSupport,
  createPasskey,
  iconUrl,
  openDialog,
  registerCredential,
} from "./browser";
import { sampleRequest } from "./test-assertion";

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

it("refuses an address that is not secure, whatever the browser offers", async () => {
  browserSaying("available");
  vi.stubGlobal("window", { ...window, isSecureContext: false });
  expect(await checkSupport()).toMatchObject({
    ok: false,
    message: expect.stringContaining("needs a secure address"),
  });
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

it("gives every wallet the address of an icon that the site serves", () => {
  vi.stubGlobal("location", { origin: "https://w.example" });
  // A wallet keeps this address for life and its contract compares it: renaming
  // the file would leave the wallets already created without their icon.
  expect(iconUrl()).toBe("https://w.example/instrument.png");
  const file = readFileSync(
    `${import.meta.dirname}/../../public${new URL(iconUrl()).pathname}`,
  );
  expect(file.subarray(1, 4).toString()).toBe("PNG");
});

/** The options of a new passkey that must change each time, and its timeout. */
interface AskedPasskey {
  challenge: Uint8Array;
  user: { id: Uint8Array };
  timeout: number;
}

describe("the prompts", () => {
  const bytes = (...values: number[]) => new Uint8Array(values).buffer;

  beforeEach(() =>
    vi.stubGlobal("location", {
      hostname: "w.example",
      origin: "https://w.example",
    }),
  );

  /** A browser whose passkey prompt returns `credential`. */
  function authenticatorReturning(credential: unknown) {
    const prompt = vi.fn(async (_options: unknown) => credential);
    vi.stubGlobal("navigator", { credentials: { create: prompt } });
    return prompt;
  }
  const passkey = (algorithm = -7, publicKey: unknown = bytes(4, 5)) => ({
    rawId: bytes(1, 2, 3),
    response: {
      getPublicKey: () => publicKey,
      getPublicKeyAlgorithm: () => algorithm,
    },
  });

  it("registers a verified P-256 passkey that may open the dialog", async () => {
    const prompt = authenticatorReturning(passkey());
    expect(await registerCredential("Test wallet")).toEqual({
      id: "AQID",
      publicKeySpki: "BAU",
      registeredAt: expect.any(String),
    });
    expect(prompt).toHaveBeenCalledExactlyOnceWith({
      publicKey: expect.objectContaining({
        rp: { id: "w.example", name: "Truepane" },
        user: expect.objectContaining({ name: "Test wallet" }),
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          residentKey: "required",
          userVerification: "required",
        },
        extensions: { payment: { isPayment: true } },
      }),
    });
  });

  it("gives each passkey its own random challenge and user", async () => {
    const prompt = authenticatorReturning(passkey());
    await createPasskey("First");
    await createPasskey("Second");
    const asked = prompt.mock.calls.map(
      ([options]) => (options as { publicKey: AskedPasskey }).publicKey,
    );
    for (const { challenge, user, timeout } of asked) {
      expect(challenge).toHaveLength(32);
      expect(user.id).toHaveLength(16);
      expect(timeout).toBe(180_000);
    }
    const distinct = (values: Uint8Array[]) => new Set(values.map(String)).size;
    expect(distinct(asked.map(({ challenge }) => challenge))).toBe(2);
    expect(distinct(asked.map(({ user }) => user.id))).toBe(2);
  });

  it("makes an ordinary passkey without the payment extension", async () => {
    const prompt = authenticatorReturning(passkey());
    await createPasskey("Ordinary account");
    expect(prompt).toHaveBeenCalledExactlyOnceWith({
      publicKey: expect.objectContaining({ extensions: {} }),
    });
  });

  it.each([
    ["an RSA key", passkey(-257)],
    ["a key it cannot export", passkey(-7, null)],
    ["nothing", null],
  ])("refuses an authenticator that returns %s", async (_, credential) => {
    authenticatorReturning(credential);
    await expect(registerCredential("Test wallet")).rejects.toThrow(
      "did not return a P-256 key",
    );
  });

  /** A browser whose payment dialog is confirmed, or fails with `refusal`. */
  function dialogReturning(extensions: unknown, refusal?: DOMException) {
    const asked = vi.fn();
    const complete = vi.fn();
    const details = {
      response: {
        clientDataJSON: bytes(1),
        authenticatorData: bytes(2),
        signature: bytes(3),
      },
      getClientExtensionResults: () => extensions,
    };
    vi.stubGlobal(
      "PaymentRequest",
      class {
        constructor(methods: unknown, total: unknown) {
          asked(methods, total);
        }
        async show() {
          if (refusal) throw refusal;
          return { details, complete };
        }
      },
    );
    return { asked, complete };
  }

  it("asks the dialog to show exactly the requested payment", async () => {
    const { asked, complete } = dialogReturning({});
    const confirmation = await openDialog(sampleRequest, "AQID");
    expect(asked).toHaveBeenCalledExactlyOnceWith(
      [
        {
          supportedMethods: "secure-payment-confirmation",
          data: {
            challenge: new Uint8Array(32).fill(7),
            credentialIds: [new Uint8Array([1, 2, 3])],
            rpId: sampleRequest.rpId,
            payeeName: "Karim",
            instrument: sampleRequest.instrument,
            timeout: 180_000,
          },
        },
      ],
      {
        total: { label: "Total", amount: { value: "5.00", currency: "USD" } },
      },
    );
    expect(complete).toHaveBeenCalledExactlyOnceWith("success");
    expect(confirmation).toEqual({
      requested: sampleRequest,
      assertion: {
        clientDataJSON: new Uint8Array([1]),
        authenticatorData: new Uint8Array([2]),
        signature: new Uint8Array([3]),
      },
      browserBoundSignature: null,
    });
  });

  it("keeps the browser's own signature when there is one", async () => {
    dialogReturning({
      payment: { browserBoundSignature: { signature: bytes(1, 2, 3) } },
    });
    expect(await openDialog(sampleRequest, "AQID")).toMatchObject({
      browserBoundSignature: "AQID",
    });
  });

  it("passes on that the dialog was closed", async () => {
    const closed = new DOMException("Closed", "NotAllowedError");
    const { complete } = dialogReturning({}, closed);
    await expect(openDialog(sampleRequest, "AQID")).rejects.toBe(closed);
    expect(complete).not.toHaveBeenCalled();
  });
});
