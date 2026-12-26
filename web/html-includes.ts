/**
 * Puts the parts of a page together. HTML has no include, and a page kept in one
 * file is too long to read. The build, the dev server and the tests all get the
 * same page from here.
 */
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

/** Alone on its line. The path starts from the folder of the web app. */
const INCLUDE = /^( *)<!-- include (\S+) -->$/gm;

/** Any other comment that holds `include` or `.html`, in either case. */
const LEFT_OUT = /<!--[^>]*(?:include|\.html)[^>]*-->/i;

/**
 * Replaces each include by the file it names, with the same indentation.
 *
 * Any HTML comment left after that, in the page or in a part, is refused if it
 * contains `include` or `.html`, in upper or lower case: a misspelled include, or
 * one inside a part, would otherwise lose a piece of the page without a word. So
 * an ordinary comment cannot use these words either. A comment that contains `>`
 * before its end is not checked.
 *
 * @throws Error when a file is missing, or when such a comment is left.
 */
export function withIncludes(html: string): string {
  const page = html.replace(INCLUDE, (_, indent: string, path: string) =>
    readFileSync(`${import.meta.dirname}/${path}`, "utf8")
      .trimEnd()
      .replace(/^(?=.)/gm, indent),
  );
  const leftOut = LEFT_OUT.exec(page);
  if (leftOut) throw new Error(`Not a valid include: ${leftOut[0]}`);
  return page;
}

/** Serves and builds the pages with their parts. */
export const htmlIncludes = (): Plugin => ({
  name: "truepane-html-includes",
  // Before Vite looks for what the page links to.
  transformIndexHtml: { order: "pre", handler: withIncludes },
  // A part belongs to a page with another address, so Vite would reload nothing.
  handleHotUpdate({ file, server }) {
    if (file.endsWith(".html")) server.ws.send({ type: "full-reload" });
  },
});
