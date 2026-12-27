/** Finds, creates and updates the elements of a page. */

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

/**
 * Selects an option. When it no longer exists, nothing is selected, or the
 * list's own fallback if it has one: never another choice in its place.
 *
 * @returns whether the option exists
 */
export function choose(select: HTMLSelectElement, value: string): boolean {
  const exists = [...select.options].some((option) => option.value === value);
  if (exists) select.value = value;
  else if (select.dataset.fallback) select.value = select.dataset.fallback;
  else select.selectedIndex = -1;
  return exists;
}

/**
 * Keeps what is typed in a form until it is sent, even after a reload. The
 * lists must be filled first, or their saved choices could not be restored.
 *
 * @param onMissing receives each list whose saved choice no longer exists
 * @returns a function that forgets the draft
 */
export function keepDraft(
  form: HTMLFormElement,
  key: string,
  onMissing: (list: HTMLSelectElement) => void = () => {},
): () => void {
  const fields = [...form.elements].filter(
    (element): element is HTMLInputElement | HTMLSelectElement =>
      element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement,
  );
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    for (const field of fields) {
      const value = draft[field.id];
      if (typeof value !== "string") continue;
      if (!(field instanceof HTMLSelectElement)) field.value = value;
      else if (!choose(field, value)) onMissing(field);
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
