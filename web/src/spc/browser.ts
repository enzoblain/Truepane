/** The browser's side: registering a payment passkey and opening the dialog. */
import type { PaymentFields } from "./client-data";
import { fromBase64Url, toBase64Url, toBytes } from "./encoding";
import type { Assertion } from "./verify";

const METHOD = "secure-payment-confirmation";
/**
 * How long a browser prompt waits for the person. Shorter than the five minutes
 * an authorization lives.
 */
export const PROMPT_TIMEOUT_MS = 3 * 60 * 1000;
const ES256 = -7;

// Secure Payment Confirmation is missing from TypeScript's DOM types.
interface PaymentExtension {
  payment?: { isPayment: boolean };
}
interface PaymentExtensionResult {
  payment?: { browserBoundSignature?: { signature: ArrayBuffer } };
}
interface SpcPaymentRequest {
  securePaymentConfirmationAvailability?: () => Promise<string>;
}

/** The public half of a registered passkey. Safe to store and export. */
export interface StoredCredential {
  id: string;
  publicKeySpki: string;
  registeredAt: string;
}

/** What one confirmed dialog returned, before verification. */
export interface Confirmation {
  requested: PaymentFields;
  assertion: Assertion;
  browserBoundSignature: string | null;
}

export type Support =
  { ok: true } | { ok: false; message: string; details?: string };

/** Says whether this browser can open the dialog, and what to do if not. */
export async function checkSupport(): Promise<Support> {
  if (!window.isSecureContext) {
    return {
      ok: false,
      message:
        "The dialog needs a secure address. Open this page on http://localhost or over HTTPS.",
    };
  }
  const api = window.PaymentRequest as unknown as SpcPaymentRequest | undefined;
  if (
    !api?.securePaymentConfirmationAvailability ||
    !window.PublicKeyCredential
  ) {
    return {
      ok: false,
      message:
        "This browser cannot open the payment dialog. Open this page in an up-to-date Chrome or Edge on macOS, Windows or Android.",
    };
  }
  let availability: string;
  try {
    availability = await api.securePaymentConfirmationAvailability();
  } catch (error) {
    // Some browsers have the function without the dialog, and say so this way.
    availability =
      error instanceof Error && error.name === "NotSupportedError"
        ? "unavailable-feature-not-enabled"
        : "unavailable-unknown-reason";
  }
  if (availability === "available") return { ok: true };
  if (availability === "unavailable-no-user-verifying-platform-authenticator") {
    return {
      ok: false,
      message:
        "The browser found no fingerprint reader or screen lock it can use. Leave the guest window if this is one, or set up Touch ID, Windows Hello or a screen lock, then reload the page.",
    };
  }
  return {
    ok: false,
    message:
      "This browser does not offer the payment dialog. Open this page in Chrome or Edge on macOS, Windows or Android, outside a guest window.",
    // An unsupported browser is not an error to report.
    ...(availability === "unavailable-feature-not-enabled"
      ? {}
      : { details: availability }),
  };
}

/** Address of the icon the dialog is asked to show, wherever the site is published. */
export function iconUrl(): string {
  return new URL(`${import.meta.env.BASE_URL}instrument.png`, location.origin)
    .href;
}

/**
 * Creates a passkey that may be used in the payment dialog. Must be called from
 * a click.
 *
 * @param name how the browser and the system list the passkey
 * @throws DOMException when the prompt is cancelled or refused.
 * @throws Error when the authenticator does not return a P-256 key.
 */
export async function registerCredential(
  name: string,
): Promise<StoredCredential> {
  const extensions: AuthenticationExtensionsClientInputs & PaymentExtension = {
    payment: { isPayment: true },
  };
  return createPasskey(name, extensions);
}

/**
 * Creates a passkey for this site. Must be called from a click.
 *
 * @throws DOMException when the prompt is cancelled or refused.
 * @throws Error when the authenticator does not return a P-256 key.
 */
export async function createPasskey(
  name: string,
  extensions: AuthenticationExtensionsClientInputs = {},
): Promise<StoredCredential> {
  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: { id: location.hostname, name: "Truepane" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name,
        displayName: name,
      },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      // Only P-256: it is the one passkey curve a Stellar contract can verify.
      pubKeyCredParams: [{ type: "public-key", alg: ES256 }],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "required",
        userVerification: "required",
      },
      timeout: PROMPT_TIMEOUT_MS,
      extensions,
    },
  })) as PublicKeyCredential | null;

  const response = credential?.response as
    | AuthenticatorAttestationResponse
    | undefined;
  const publicKey = response?.getPublicKey();
  if (
    !credential ||
    !publicKey ||
    response?.getPublicKeyAlgorithm() !== ES256
  ) {
    throw new Error("The authenticator did not return a P-256 key");
  }
  return {
    id: toBase64Url(toBytes(credential.rawId)),
    publicKeySpki: toBase64Url(toBytes(publicKey)),
    registeredAt: new Date().toISOString(),
  };
}

/**
 * Opens the payment dialog. Must be called from a click, with nothing to wait
 * for in between: the browser refuses to open it otherwise.
 *
 * @throws DOMException when the dialog is cancelled or cannot open.
 */
export async function openDialog(
  requested: PaymentFields,
  credentialId: string,
): Promise<Confirmation> {
  const request = new PaymentRequest(
    [
      {
        supportedMethods: METHOD,
        data: {
          challenge: fromBase64Url(requested.challenge),
          credentialIds: [fromBase64Url(credentialId)],
          rpId: requested.rpId,
          payeeName: requested.payeeName,
          instrument: requested.instrument,
          timeout: PROMPT_TIMEOUT_MS,
        },
      },
    ],
    { total: { label: "Total", amount: requested.total } },
  );
  const payment = await request.show();
  await payment.complete("success");

  const result = payment.details as PublicKeyCredential;
  const response = result.response as AuthenticatorAssertionResponse;
  const extensions =
    result.getClientExtensionResults() as PaymentExtensionResult;
  const boundSignature = extensions.payment?.browserBoundSignature?.signature;
  return {
    requested,
    assertion: {
      clientDataJSON: toBytes(response.clientDataJSON),
      authenticatorData: toBytes(response.authenticatorData),
      signature: toBytes(response.signature),
    },
    browserBoundSignature: boundSignature
      ? toBase64Url(toBytes(boundSignature))
      : null,
  };
}
