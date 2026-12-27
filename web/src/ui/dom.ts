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

/** Hands a text file to the browser's downloads. */
export function download(name: string, text: string, type: string): void {
  const href = URL.createObjectURL(new Blob([text], { type }));
  create("a", { href, download: name }).click();
  // The browser reads the file after the click.
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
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

/** Whether the action of a button is still running. */
export const isBusy = (button: HTMLButtonElement): boolean =>
  button.getAttribute("aria-busy") === "true";

/**
 * Runs an action once at a time. The button keeps the focus and says what is
 * going on; a disabled one would lose both.
 */
export async function whileBusy(
  button: HTMLButtonElement,
  label: string,
  run: () => Promise<void>,
): Promise<void> {
  if (isBusy(button)) return;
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
