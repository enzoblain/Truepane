/** The fields of a form: their errors, their choices and their draft. */
import { find } from "./dom";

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

/** Runs every check and returns the first field to correct. */
export function firstWrong(
  checks: [HTMLElement, () => boolean][],
): HTMLElement | undefined {
  return (
    checks.map(([field, check]) => (check() ? null : field)).find(Boolean) ??
    undefined
  );
}

/** Clears the errors of fields that the page filled in, and keeps the draft. */
export function afterFilling(
  form: HTMLElement,
  fields: (HTMLInputElement | HTMLSelectElement)[],
): void {
  for (const field of fields) setFieldError(field, null);
  form.dispatchEvent(new Event("input"));
}
