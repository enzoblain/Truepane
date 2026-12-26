/** What the forms of the wallet page do with several fields at once. */
import { setFieldError } from "../dom";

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
