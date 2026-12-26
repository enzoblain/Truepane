import { readFileSync } from "node:fs";
import { createServer } from "vite";
import { expect, it } from "vitest";
import { withIncludes } from "./html-includes";

const PART = "src/ui/review.html";

it("puts the parts in the page, with the settings of the build", async () => {
  const vite = await createServer({
    root: import.meta.dirname,
    configFile: `${import.meta.dirname}/vite.config.ts`,
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  try {
    const html = readFileSync(`${import.meta.dirname}/index.html`, "utf8");
    const page = await vite.transformIndexHtml("/index.html", html);
    for (const id of ["start", "wallet", "review", "forget-dialog"]) {
      expect(page).toContain(`id="${id}"`);
    }
  } finally {
    await vite.close();
  }
});

it.each([
  `<!--include ${PART}-->`,
  `<!-- inclde ${PART} -->`,
  `<!-- include ${PART} --> `,
  `\t<!-- include ${PART} -->`,
  `<!-- include ${PART} --><!-- include ${PART} -->`,
  "<!-- include -->",
])("refuses an include it cannot read: %j", (line) => {
  expect(() => withIncludes(line)).toThrow("Not a valid include");
});

it("refuses an include whose file is missing", () => {
  expect(() => withIncludes("<!-- include missing.html -->")).toThrow("ENOENT");
});
