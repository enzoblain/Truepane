// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Confirmation } from "../src/spc/browser";
import type { PaymentFields } from "../src/spc/client-data";
import { toBase64Url } from "../src/spc/encoding";
import {
  generateAssertion,
  generateKeys,
  sampleRequest,
} from "../src/spc/test-assertion";
import { $, showPage } from "../src/ui/test-page";
import type { State } from "./samples";

/** The real page; only the browser's prompts are fake. */
const spc = vi.hoisted(() => ({
  checkSupport: vi.fn(),
  iconUrl: () => "https://w.example/instrument.png",
  openDialog: vi.fn(),
  registerCredential: vi.fn(),
}));
vi.mock("../src/spc/browser", () => spc);

/** Waits for the open prompt to end: the page then gives its controls back. */
const promptEnds = () =>
  vi.waitFor(() => expect($("register").disabled).toBe(false), { interval: 1 });

/** Opens the page as a new tab would, or again after a reload. */
async function open(): Promise<void> {
  showPage("spike/index.html");
  await import("./main");
}

async function register(): Promise<void> {
  $("register").click();
  await promptEnds();
}

/** The panel of one payee, and what it holds. */
function panel(index: number) {
  const root = document.querySelectorAll("#cases article")[index];
  const get = <T extends Element = HTMLElement>(selector: string) =>
    root?.querySelector(selector) as T;
  return {
    get,
    field: (name: string) => get(`[data-field=${name}]`).textContent,
    message: () => get(".message").textContent,
    clickOpen: () => get("[data-action=open]").click(),
    async openDialog() {
      get("[data-action=open]").click();
      await promptEnds();
    },
  };
}
const contact = () => panel(0);

/** A person confirms each dialog. `change` alters what the browser signs. */
async function confirmDialogs(
  change: (requested: PaymentFields) => PaymentFields = (same) => same,
): Promise<void> {
  const keys = await generateKeys();
  const { publicKeySpki } = await generateAssertion(sampleRequest, { keys });
  spc.registerCredential.mockResolvedValue({
    id: "AQID",
    publicKeySpki: toBase64Url(publicKeySpki),
    registeredAt: "2026-12-26T00:00:00.000Z",
  });
  spc.openDialog.mockImplementation(
    async (requested: PaymentFields): Promise<Confirmation> => {
      const { assertion } = await generateAssertion(change(requested), {
        keys,
      });
      return { requested, assertion, browserBoundSignature: null };
    },
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  localStorage.clear();
  spc.checkSupport.mockResolvedValue({ ok: true });
  await confirmDialogs();
});
afterEach(() => vi.restoreAllMocks());

it("lists the three payees, and waits for a passkey", async () => {
  await open();
  expect([0, 1, 2].map((index) => panel(index).field("amount"))).toEqual(
    Array(3).fill("USD 5.00"),
  );
  expect(contact().field("payee")).toBe("Karim");
  // The two halves of the split address make the full one.
  expect(`${panel(2).field("payee")}${panel(2).field("details")}`).toBe(
    panel(1).field("payee"),
  );
  expect($("support").dataset.tone).toBe("success");
  expect($("register").disabled).toBe(false);
  expect(contact().get<HTMLButtonElement>("button").disabled).toBe(true);
  expect($("cases-hint").textContent).toContain("Register a passkey");
  expect($("export-actions").hidden).toBe(true);
});

it("keeps every prompt closed in an unsupported browser", async () => {
  spc.checkSupport.mockResolvedValue({ ok: false, message: "No dialog here." });
  await open();
  expect($("support").textContent).toBe("No dialog here.");
  expect($("register").disabled).toBe(true);
  expect(contact().get<HTMLButtonElement>("button").disabled).toBe(true);
  expect($("cases-hint").textContent).toContain("not available");
});

it("records a confirmed dialog, and still has it after a reload", async () => {
  await open();
  await register();
  await contact().openDialog();
  const [requested, credentialId] = spc.openDialog.mock.calls[0] ?? [];
  expect(requested).toMatchObject({
    payeeName: "Karim",
    total: { value: "5.00", currency: "USD" },
  });
  expect(credentialId).toBe("AQID");

  for (const reload of [false, true]) {
    if (reload) await open();
    expect(contact().message()).toContain("Every check passed");
    expect(contact().get("[data-result]").hidden).toBe(false);
    expect(contact().get("pre").textContent).toContain('"payeeName":"Karim"');
    expect($("export-summary").textContent).toContain("1 sample recorded");
    expect(panel(1).get("[data-result]").hidden).toBe(true);
  }
  expect($("register-message").textContent).toContain("Passkey registered");
});

it("keeps a sample whose signed text is not the requested one", async () => {
  await confirmDialogs((asked) => ({ ...asked, payeeName: "Mallory" }));
  await open();
  await register();
  await contact().openDialog();
  expect(contact().message()).toMatch(/[1-9]\d* of \d+ checks failed/);
  expect(contact().get(".checks [data-failed]")).not.toBeNull();
  expect($("export-summary").textContent).toContain("1 sample recorded");
});

it("records nothing when the dialog is closed, and can open it again", async () => {
  await open();
  await register();
  spc.openDialog.mockRejectedValueOnce(
    new DOMException("Closed", "NotAllowedError"),
  );
  await contact().openDialog();
  expect(contact().message()).toContain("cancelled or timed out");
  expect(contact().get("[data-result]").hidden).toBe(true);
  expect($("export-summary").textContent).toContain("No samples yet");

  await contact().openDialog();
  expect(contact().message()).toContain("Every check passed");
});

it("opens one prompt at a time", async () => {
  await open();
  await register();
  let close = () => {};
  spc.openDialog.mockReturnValueOnce(
    new Promise((_, reject) => {
      close = () => reject(new DOMException("Closed", "AbortError"));
    }),
  );
  contact().clickOpen();
  contact().clickOpen();
  panel(1).clickOpen();
  expect($("register").disabled).toBe(true);
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
  close();
  await promptEnds();
});

it("exports the samples with what the person could read", async () => {
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await open();
  await register();
  await contact().openDialog();
  contact().get<HTMLInputElement>("input[type=radio]").click();
  const notes = contact().get<HTMLTextAreaElement>("textarea");
  notes.value = "All of it";
  notes.dispatchEvent(new Event("input"));
  $("copy").click();
  await vi.waitFor(() =>
    expect($("export-message").textContent).toBe("Samples copied as JSON."),
  );
  expect(JSON.parse(copy.mock.calls[0]?.[0] ?? "")).toMatchObject({
    format: "truepane-dialog-samples/1",
    observations: { contact: { visibility: "all", notes: "All of it" } },
    samples: [{ case: "contact", credentialId: "AQID" }],
  });
});

const STORED = "truepane.dialog-test.v1";
const stored = (): State =>
  JSON.parse(localStorage.getItem(STORED) ?? "null") ?? {
    credential: null,
    samples: [],
    observations: {},
  };

/** Another tab of this page saves something. */
function otherTab(change: (state: State) => void): void {
  const state = stored();
  change(state);
  localStorage.setItem(STORED, JSON.stringify(state));
}

function type(index: number, text: string): void {
  const notes = panel(index).get<HTMLTextAreaElement>("textarea");
  notes.value = text;
  notes.dispatchEvent(new Event("input"));
}

/** What the file would hold now. */
async function exported() {
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  $("copy").click();
  await vi.waitFor(() => expect(copy).toHaveBeenCalled());
  return JSON.parse(copy.mock.calls[0]?.[0] ?? "");
}

it("keeps the samples and notes that another tab saved", async () => {
  await open();
  await register();
  await contact().openDialog();
  const [mine] = stored().samples;
  if (!mine) throw new Error("No sample");
  const theirs = {
    ...mine,
    capturedAt: "2026-12-26T00:00:00.000Z",
    signatureDer: "theirs",
  };
  otherTab(({ samples, observations }) => {
    samples.push(theirs);
    observations["full-address"] = { visibility: "part", notes: "Theirs" };
  });

  type(0, "Mine");
  expect(stored()).toMatchObject({
    credential: { id: "AQID" },
    samples: [theirs, mine],
    observations: {
      contact: { visibility: null, notes: "Mine" },
      "full-address": { visibility: "part", notes: "Theirs" },
    },
  });
  await panel(1).openDialog();
  expect(stored().samples).toHaveLength(3);
  expect($("export-summary").textContent).toContain("3 samples");
});

it("keeps what another tab answered for the same payee", async () => {
  await open();
  otherTab(({ observations }) => {
    observations.contact = { visibility: "all", notes: "" };
  });
  type(0, "Mine");
  expect(stored().observations.contact).toEqual({
    visibility: "all",
    notes: "Mine",
  });
});

it("exports what another tab saved since this one was opened", async () => {
  await open();
  type(0, "Mine");
  otherTab(({ observations }) => {
    observations["split-address"] = { visibility: "none", notes: "Theirs" };
  });
  expect((await exported()).observations).toEqual({
    contact: { visibility: null, notes: "Mine" },
    "split-address": { visibility: "none", notes: "Theirs" },
  });
});

it("still exports what the browser refused to save", async () => {
  await open();
  await register();
  type(0, "Before");
  const refusal = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  await contact().openDialog();
  type(0, "After");
  expect($("export-message").textContent).toContain("refused to save");
  expect(await exported()).toMatchObject({
    observations: { contact: { notes: "After" } },
    samples: [{ case: "contact" }],
  });
  refusal.mockRestore();
  type(1, "Later");
  expect(stored()).toMatchObject({
    observations: { contact: { notes: "After" } },
    samples: [{ case: "contact" }],
  });
});

it("does not call an unexpected error a cancellation", async () => {
  await open();
  await register();
  spc.openDialog.mockRejectedValueOnce(new TypeError("Broken"));
  await contact().openDialog();
  expect(contact().message()).toContain("did not finish");
  expect(contact().message()).not.toContain("cancelled");
  expect(contact().get(".message").querySelector("button")).not.toBeNull();
  expect($("export-summary").textContent).toContain("No samples yet");
});

it("does not say that a refused copy worked", async () => {
  await open();
  type(0, "Mine");
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
    new DOMException("Refused", "NotAllowedError"),
  );
  $("copy").click();
  await vi.waitFor(() => expect($("export-message").textContent).not.toBe(""));
  expect($("export-message").textContent).toContain("refused to copy");
  expect($("export-message").dataset.tone).toBe("error");
});
