import { fromBase64Url } from "../src/spc/encoding";
import { type Check, verifyAssertion } from "../src/spc/verify";
import { CASES, type DialogCase, TOTAL } from "./cases";
import { checkSupport, openDialog, registerCredential } from "./dialog";
import {
  exportJson,
  loadState,
  type Observation,
  saveState,
  toSample,
  type Visibility,
} from "./samples";

type Tone = "success" | "error" | "neutral";

const VISIBILITY: readonly { value: Visibility; label: string }[] = [
  { value: "all", label: "Every character" },
  { value: "part", label: "Only part of it" },
  { value: "none", label: "None of it" },
];

const state = loadState();
let supported = false;
let busy = false;

/** Finds an element the page cannot work without. */
function find<T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

const registerButton = find<HTMLButtonElement>("#register");
const registerMessage = find("#register-message");
const exportMessage = find("#export-message");

/** Shows a message, with technical details to copy rather than to read. */
function say(
  element: HTMLElement,
  text: string,
  tone: Tone = "neutral",
  details?: string,
) {
  element.dataset.tone = tone;
  element.textContent = text;
  if (!details) return;
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "secondary copy-details";
  copy.textContent = "Copy error details";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(`${details}\n${navigator.userAgent}`);
      copy.textContent = "Error details copied";
    } catch {
      // Without clipboard access, showing the text is the only way to pass it on.
      copy.replaceWith(details);
    }
  });
  element.append(copy);
}

/** Saves the page state and reports a refusal next to the export buttons. */
function save() {
  if (!saveState(state)) {
    say(
      exportMessage,
      "The browser refused to save the samples. Download them before closing this page.",
      "error",
    );
  }
}

/** Says what an interrupted prompt means and what to do next. */
function sayFailure(element: HTMLElement, error: unknown, action: string) {
  // The browser reports a cancelled dialog and a missing passkey the same way.
  const retry = state.credential
    ? "Try again, or register a new passkey if the browser found none."
    : "Try again when ready.";
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "AbortError") {
    say(
      element,
      `${action} was cancelled or timed out, so nothing was recorded. ${retry}`,
      "error",
    );
    return;
  }
  const details =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  say(
    element,
    `${action} did not finish, so nothing was recorded. Reload the page and try again.`,
    "error",
    details,
  );
}

/** Updates every control that depends on support, registration or samples. */
function render() {
  const { credential, samples } = state;
  registerButton.disabled = !supported || busy;
  registerButton.textContent = credential
    ? "Register a new passkey"
    : "Register passkey";
  registerButton.classList.toggle("secondary", credential !== null);

  const casesHint = find("#cases-hint");
  casesHint.hidden = supported && credential !== null;
  casesHint.textContent = supported
    ? "Register a passkey to open the dialog."
    : "The dialog is not available in this browser. The reason is at the top of the page.";
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-action=open]",
  )) {
    button.disabled = !supported || !credential || busy;
  }

  const hasNotes = Object.keys(state.observations).length > 0;
  const count = samples.length === 1 ? "1 sample" : `${samples.length} samples`;
  const summary =
    samples.length > 0
      ? `${count} recorded in this browser.`
      : hasNotes
        ? "Only your notes are recorded so far. Confirm a payment dialog to add a sample."
        : "No samples yet. Each payment dialog you confirm adds one here.";
  // Rewriting a live region, even with the same text, can make a screen reader
  // repeat it at every keystroke in the notes.
  const summaryElement = find("#export-summary");
  if (summaryElement.textContent !== summary) {
    summaryElement.textContent = summary;
  }
  find("#export-actions").hidden = samples.length === 0 && !hasNotes;
}

/** Runs one browser prompt at a time and restores the controls afterwards. */
async function withPrompt(
  message: HTMLElement,
  action: string,
  run: () => Promise<void>,
) {
  busy = true;
  render();
  say(message, "Waiting for the browser prompt…");
  try {
    await run();
  } catch (error) {
    sayFailure(message, error, action);
  } finally {
    busy = false;
    render();
  }
}

function showChecks(list: HTMLElement, checks: Check[]) {
  list.replaceChildren(
    ...checks.map((check) => {
      const item = document.createElement("li");
      item.toggleAttribute("data-failed", !check.ok);
      const status = document.createElement("span");
      status.className = "status";
      status.textContent = check.ok ? "Passed" : "Failed";
      const label = document.createElement("span");
      label.textContent = check.label;
      const detail = document.createElement("span");
      detail.className = "detail hint";
      detail.textContent = check.detail;
      item.append(status, label, detail);
      return item;
    }),
  );
}

function observe(dialogCase: DialogCase, change: Partial<Observation>) {
  const current = state.observations[dialogCase.id] ?? {
    visibility: null,
    notes: "",
  };
  state.observations[dialogCase.id] = { ...current, ...change };
  save();
  render();
}

/** Builds the panel of one case and connects its controls. */
function createCase(dialogCase: DialogCase): Element {
  const template = find<HTMLTemplateElement>("#case-template");
  const panel = find(
    "article",
    template.content.cloneNode(true) as DocumentFragment,
  );
  const { id, instrument } = dialogCase;
  find("h3", panel).textContent = dialogCase.title;
  find("[data-field=payee]", panel).textContent = dialogCase.payeeName;
  find("[data-field=instrument]", panel).textContent = instrument.displayName;
  find("[data-field=details]", panel).textContent = instrument.details;
  find("[data-field=amount]", panel).textContent =
    `${TOTAL.currency} ${TOTAL.value}`;

  const message = find(".message", panel);
  const button = find<HTMLButtonElement>("[data-action=open]", panel);
  button.textContent = dialogCase.action;

  const showLatest = () => {
    const sample = state.samples.findLast((candidate) => candidate.case === id);
    find("[data-result]", panel).hidden = !sample;
    if (!sample) return;
    showChecks(find(".checks", panel), sample.checks);
    find("pre", panel).textContent = sample.clientDataText;
    const failed = sample.checks.filter((check) => !check.ok).length;
    const time = new Date(sample.capturedAt).toLocaleString();
    if (failed === 0) {
      say(message, `Sample recorded ${time}. Every check passed.`, "success");
    } else {
      say(
        message,
        `Sample recorded ${time}. ${failed} of ${sample.checks.length} checks failed: open them below, and keep the sample.`,
        "error",
      );
    }
  };

  button.addEventListener("click", () =>
    withPrompt(message, "The payment dialog", async () => {
      const { credential } = state;
      if (!credential) return;
      const confirmation = await openDialog(dialogCase, credential);
      const checks = await verifyAssertion(
        confirmation.assertion,
        fromBase64Url(credential.publicKeySpki),
        confirmation.requested,
      );
      state.samples.push(toSample(id, credential, confirmation, checks));
      save();
      showLatest();
    }),
  );

  const observation = state.observations[id];
  find("[data-choices]", panel).append(
    ...VISIBILITY.map(({ value, label }) => {
      const choice = document.createElement("label");
      choice.className = "choice";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `visibility-${id}`;
      input.checked = observation?.visibility === value;
      input.addEventListener("change", () =>
        observe(dialogCase, { visibility: value }),
      );
      choice.append(input, label);
      return choice;
    }),
  );
  const notes = find<HTMLTextAreaElement>("textarea", panel);
  const hint = find(".field .hint", panel);
  hint.id = `notes-hint-${id}`;
  notes.setAttribute("aria-describedby", hint.id);
  notes.value = observation?.notes ?? "";
  notes.addEventListener("input", () =>
    observe(dialogCase, { notes: notes.value }),
  );

  showLatest();
  return panel;
}

registerButton.addEventListener("click", () =>
  withPrompt(registerMessage, "Registration", async () => {
    state.credential = await registerCredential();
    save();
    say(
      registerMessage,
      "Passkey registered. Open the dialog for each payee below.",
      "success",
    );
  }),
);

find("#download").addEventListener("click", async () => {
  const url = URL.createObjectURL(
    new Blob([await exportJson(state)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "dialog-samples.json";
  link.click();
  URL.revokeObjectURL(url);
  say(
    exportMessage,
    "Samples sent to your downloads as dialog-samples.json.",
    "success",
  );
});

find("#copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(await exportJson(state));
    say(exportMessage, "Samples copied as JSON.", "success");
  } catch {
    say(
      exportMessage,
      "The browser refused to copy the samples. Download them instead.",
      "error",
    );
  }
});

find("#cases").append(...CASES.map(createCase));
if (state.credential) {
  const date = new Date(state.credential.registeredAt).toLocaleString();
  say(registerMessage, `Passkey registered ${date}.`, "success");
}
render();

const support = await checkSupport();
supported = support.ok;
say(
  find("#support"),
  support.ok ? "This browser can open the payment dialog." : support.message,
  support.ok ? "success" : "error",
  support.ok ? undefined : support.details,
);
render();
