/** The dialog test page: opens each case, checks it and exports the samples. */
import {
  checkSupport,
  openDialog,
  registerCredential,
} from "../src/spc/browser";
import { fromBase64Url } from "../src/spc/encoding";
import { type Check, verifyAssertion } from "../src/spc/verify";
import { create, download, find, say } from "../src/ui/dom";
import { wasCancelled } from "../src/ui/messages";
import { CASES, type DialogCase, requestFor, TOTAL } from "./cases";
import {
  exportJson,
  type Observation,
  SavedState,
  toSample,
  type Visibility,
} from "./samples";

const VISIBILITY: readonly { value: Visibility; label: string }[] = [
  { value: "all", label: "Every character" },
  { value: "part", label: "Only part of it" },
  { value: "none", label: "None of it" },
];

const saved = new SavedState();
let supported = false;
let busy = false;

const registerButton = find<HTMLButtonElement>("#register");
const registerMessage = find("#register-message");
const exportMessage = find("#export-message");

/** Reports next to the export buttons that something was not saved. */
function checkSaved(done: boolean) {
  if (!done) {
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
  const retry = saved.state.credential
    ? "Try again, or register a new passkey if the browser found none."
    : "Try again when ready.";
  if (wasCancelled(error)) {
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
  const { credential, samples, observations } = saved.state;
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

  const hasNotes = Object.keys(observations).length > 0;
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
      const status = check.ok ? "Passed" : "Failed";
      const item = create(
        "li",
        {},
        create("span", { className: "status" }, status),
        create("span", {}, check.label),
        create("span", { className: "detail hint" }, check.detail),
      );
      item.toggleAttribute("data-failed", !check.ok);
      return item;
    }),
  );
}

function observe(dialogCase: DialogCase, change: Partial<Observation>) {
  checkSaved(saved.observe(dialogCase.id, change));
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
    const sample = saved.state.samples.findLast(
      (candidate) => candidate.case === id,
    );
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
      const { credential } = saved.state;
      if (!credential) return;
      const confirmation = await openDialog(
        requestFor(dialogCase),
        credential.id,
      );
      const checks = await verifyAssertion(
        confirmation.assertion,
        fromBase64Url(credential.publicKeySpki),
        confirmation.requested,
      );
      const sample = toSample(id, credential, confirmation, checks);
      checkSaved(saved.addSample(sample));
      showLatest();
    }),
  );

  const observation = saved.state.observations[id];
  find("[data-choices]", panel).append(
    ...VISIBILITY.map(({ value, label }) => {
      const input = create("input", {
        type: "radio",
        name: `visibility-${id}`,
        checked: observation?.visibility === value,
      });
      input.addEventListener("change", () =>
        observe(dialogCase, { visibility: value }),
      );
      return create("label", { className: "choice" }, input, label);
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
    checkSaved(saved.register(await registerCredential("Dialog test")));
    say(
      registerMessage,
      "Passkey registered. Open the dialog for each payee below.",
      "success",
    );
  }),
);

/** The file, with what other tabs saved. */
function exportAll(): Promise<string> {
  saved.sync();
  render();
  return exportJson(saved.state);
}

find("#download").addEventListener("click", async () => {
  download("dialog-samples.json", await exportAll(), "application/json");
  say(
    exportMessage,
    "Samples sent to your downloads as dialog-samples.json.",
    "success",
  );
});

find("#copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(await exportAll());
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
const { credential } = saved.state;
if (credential) {
  const date = new Date(credential.registeredAt).toLocaleString();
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
