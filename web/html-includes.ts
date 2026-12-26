/**
 * Puts the parts of a page together. HTML has no include, and a page kept in one
 * file is too long to read. The build, the dev server and the tests all get the
 * same page from here.
 */
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

/** Alone on its line. The path starts from the folder of the web app. */
const INCLUDE = /^( *)<!-- include (\S+) -->$/gm;

/** Replaces each include by the file it names, with the same indentation. */
export function withIncludes(html: string): string {
  return html.replace(INCLUDE, (_, indent: string, path: string) =>
    readFileSync(`${import.meta.dirname}/${path}`, "utf8")
      .trimEnd()
      .replace(/^(?=.)/gm, indent),
  );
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
