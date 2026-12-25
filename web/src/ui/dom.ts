export type Tone = "success" | "error" | "neutral";

/** Finds an element the page cannot work without. */
export function find<T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

/** Creates an element with its text or children. */
export function create<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

/** Link to another site, in a new tab so that the wallet stays open. */
export function externalLink(href: string, text: string): HTMLAnchorElement {
  return create("a", { href, target: "_blank", rel: "noreferrer" }, text);
}

/** Shows a message, with technical details to copy rather than to read. */
export function say(
  element: HTMLElement,
  text: string,
  tone: Tone = "neutral",
  details?: string,
): void {
  const said = `${tone} ${text}`;
  // Writing the same thing again would take the focus away from its button.
  if (details && element.dataset.said === said) return;
  element.dataset.said = said;
  element.dataset.tone = tone;
  element.textContent = text;
  if (!details) return;
  const copy = create(
    "button",
    { type: "button", className: "secondary copy-details" },
    "Copy error details",
  );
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

/**
 * Runs an action once at a time. The button keeps the focus and says what is
 * going on; a disabled one would lose both.
 */
export async function whileBusy(
  button: HTMLButtonElement,
  label: string,
  run: () => Promise<void>,
): Promise<void> {
  if (button.getAttribute("aria-busy") === "true") return;
  const before = button.textContent;
  button.setAttribute("aria-busy", "true");
  button.textContent = label;
  try {
    await run();
  } finally {
    button.removeAttribute("aria-busy");
    // The action may have renamed its own button.
    if (button.textContent === label) button.textContent = before;
  }
}

/** Shows or clears the error of a field, in place of its hint. */
export function setFieldError(
  field: HTMLInputElement | HTMLSelectElement,
  message: string | null,
): void {
  const error = find(`#${field.id}-error`);
  error.textContent = message ?? "";
  const hint = document.getElementById(`${field.id}-hint`);
  if (hint) hint.hidden = message !== null;
  if (message) field.setAttribute("aria-invalid", "true");
  else field.removeAttribute("aria-invalid");
}

/**
 * Checks a field when the person leaves it, and clears its error as soon as
 * they correct it.
 *
 * @returns a function that checks it now and tells whether it is right
 */
export function checkField(
  field: HTMLInputElement,
  problem: () => string | null,
): () => boolean {
  const check = () => {
    const message = problem();
    setFieldError(field, message);
    return message === null;
  };
  field.addEventListener("blur", () => {
    // Leaving an untouched field is not a mistake.
    if (field.value.trim() !== "") check();
  });
  // Not on focus: a failed submit moves the focus here to show the error.
  field.addEventListener("input", () => setFieldError(field, null));
  return check;
}

/** A secret key pasted by mistake, which must not be stored anywhere. */
const SECRET_KEY = /^\s*S[A-Z2-7\s]{20,}$/i;

/** Selects an option, or the fallback of the list when it no longer exists. */
export function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  if (select.selectedIndex === -1) {
    select.value = select.dataset.fallback ?? select.options[0]?.value ?? "";
  }
}

/** Keeps what is typed in a form until it is sent, even after a reload. */
export function keepDraft(form: HTMLFormElement, key: string): () => void {
  const fields = [...form.elements].filter(
    (element): element is HTMLInputElement | HTMLSelectElement =>
      element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement,
  );
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    for (const field of fields) {
      const value = draft[field.id] ?? field.value;
      if (field instanceof HTMLSelectElement) choose(field, value);
      else field.value = value;
    }
  } catch {
    // An unreadable draft is only a draft.
  }
  form.addEventListener("input", () => {
    const draft = fields.map(({ id, value }) => [
      id,
      SECRET_KEY.test(value) ? "" : value,
    ]);
    try {
      sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(draft)));
    } catch {
      // Without storage, the form works but does not survive a reload.
    }
  });
  return () => sessionStorage.removeItem(key);
}
