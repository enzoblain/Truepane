import { readFileSync } from "node:fs";
import { createServer } from "vite";
import { expect, it } from "vitest";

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
