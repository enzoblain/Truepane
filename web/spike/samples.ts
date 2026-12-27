/** The dialogs confirmed on the test page: how they are kept and exported. */
import type { Confirmation, StoredCredential } from "../src/spc/browser";
import type { PaymentFields } from "../src/spc/client-data";
import { fromBase64Url, toBase64Url } from "../src/spc/encoding";
import { derToRaw, toLowS } from "../src/spc/signature";
import type { Check } from "../src/spc/verify";
import type { CaseId } from "./cases";

const STORAGE_KEY = "truepane.dialog-test.v1";
/** An uncompressed P-256 point ends every SPKI encoding of the key. */
const PUBLIC_KEY_BYTES = 65;

export type Visibility = "all" | "part" | "none";

/** What the person saw in the dialog for one case. */
export interface Observation {
  visibility: Visibility | null;
  notes: string;
}

/** One confirmed dialog, as exported. Binary values are base64url. */
export interface Sample {
  case: CaseId;
  capturedAt: string;
  requested: PaymentFields;
  credentialId: string;
  /** 65 bytes: 0x04, x, y. */
  publicKey: string;
  clientDataText: string;
  clientDataJSON: string;
  authenticatorData: string;
  signatureDer: string;
  /** 64 bytes, `r || s` with a low `s`; null when the DER is malformed. */
  signatureLowS: string | null;
  browserBoundSignature: string | null;
  checks: Check[];
}

/** Everything the page remembers between visits. */
export interface State {
  credential: StoredCredential | null;
  samples: Sample[];
  observations: Partial<Record<CaseId, Observation>>;
}

/** Reads the saved state, or an empty one if nothing usable is saved. */
function loadState(): State {
  const empty: State = { credential: null, samples: [], observations: {} };
  try {
    return {
      ...empty,
      ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"),
    };
  } catch {
    return empty;
  }
}

/** Keeps every sample of both, oldest first. */
function mergeSamples(stored: Sample[], known: Sample[]): Sample[] {
  const key = (sample: Sample) => `${sample.capturedAt} ${sample.signatureDer}`;
  const seen = new Set(stored.map(key));
  return [...stored, ...known.filter((sample) => !seen.has(key(sample)))].sort(
    (a, b) => a.capturedAt.localeCompare(b.capturedAt),
  );
}

/** The state of the page, which other tabs of this browser also write. */
export class SavedState {
  #state = loadState();
  /** Answers that the browser refused to store, to store with the next one. */
  #unsaved: ((state: State) => void)[] = [];

  /** The state as this tab last read it. */
  get state(): Readonly<State> {
    return this.#state;
  }

  /** Takes in what other tabs saved. What this tab could not save stays. */
  sync(): void {
    const stored = loadState();
    this.#state = {
      credential: stored.credential ?? this.#state.credential,
      samples: mergeSamples(stored.samples, this.#state.samples),
      observations: { ...this.#state.observations, ...stored.observations },
    };
    for (const change of this.#unsaved) change(this.#state);
  }

  /** Saves a new passkey. Returns false when the browser refuses. */
  register(credential: StoredCredential): boolean {
    return this.#save((state) => {
      state.credential = credential;
    });
  }

  /** Saves a new sample. Returns false when the browser refuses. */
  addSample(sample: Sample): boolean {
    return this.#save((state) => {
      state.samples = mergeSamples(state.samples, [sample]);
    });
  }

  /** Saves an answer about one case. Returns false when the browser refuses. */
  observe(id: CaseId, change: Partial<Observation>): boolean {
    return this.#save(({ observations }) => {
      const current = observations[id] ?? { visibility: null, notes: "" };
      observations[id] = { ...current, ...change };
    });
  }

  #save(change: (state: State) => void): boolean {
    this.#unsaved.push(change);
    this.sync();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.#state));
    } catch {
      return false;
    }
    this.#unsaved = [];
    return true;
  }
}

function lowSignature(der: Uint8Array): string | null {
  try {
    return toBase64Url(toLowS(derToRaw(der)));
  } catch {
    return null;
  }
}

/** Turns a confirmed dialog and its verification into an exportable sample. */
export function toSample(
  caseId: CaseId,
  credential: StoredCredential,
  { assertion, requested, browserBoundSignature }: Confirmation,
  checks: Check[],
): Sample {
  return {
    case: caseId,
    capturedAt: new Date().toISOString(),
    requested,
    credentialId: credential.id,
    publicKey: toBase64Url(
      fromBase64Url(credential.publicKeySpki).slice(-PUBLIC_KEY_BYTES),
    ),
    clientDataText: new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      assertion.clientDataJSON,
    ),
    clientDataJSON: toBase64Url(assertion.clientDataJSON),
    authenticatorData: toBase64Url(assertion.authenticatorData),
    signatureDer: toBase64Url(assertion.signature),
    signatureLowS: lowSignature(assertion.signature),
    browserBoundSignature,
    checks,
  };
}

interface UserAgentData {
  getHighEntropyValues(hints: string[]): Promise<Record<string, unknown>>;
}

/** Serialises samples and notes, with the exact browser version. */
export async function exportJson(state: Readonly<State>): Promise<string> {
  const { userAgentData } = navigator as Navigator & {
    userAgentData?: UserAgentData;
  };
  const browser = await userAgentData
    ?.getHighEntropyValues(["fullVersionList", "platformVersion"])
    .catch(() => null);
  const content = {
    format: "truepane-dialog-samples/1",
    exportedAt: new Date().toISOString(),
    browser: browser ?? navigator.userAgent,
    observations: state.observations,
    samples: state.samples,
  };
  return `${JSON.stringify(content, null, 2)}\n`;
}
