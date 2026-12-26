/** The browser's clipboard for component tests. */
import { vi } from "vitest";

/**
 * Replaces the clipboard. Undo with `vi.unstubAllGlobals()`.
 *
 * @param answer what the browser does with a text: copy it, wait or refuse
 * @returns every text that the page asked to copy
 */
export function stubClipboard(answer: () => Promise<void>): string[] {
  const texts: string[] = [];
  const writeText = (text: string) => {
    texts.push(text);
    return answer();
  };
  vi.stubGlobal(
    "navigator",
    Object.create(navigator, { clipboard: { value: { writeText } } }),
  );
  return texts;
}
