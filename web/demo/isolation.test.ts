import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { expect, it } from "vitest";
import { withIncludes } from "../html-includes";

const web = resolve(import.meta.dirname, "..");
const IMPORT = /(?:\bfrom|\bimport|\bimport\()\s*"(\.[^"]+)"/g;

/** Every file a page loads, followed from import to import. */
function filesOf(page: string): string[] {
  const html = withIncludes(readFileSync(resolve(web, page), "utf8"));
  const script = /<script type="module" src="([^"]+)"/.exec(html)?.[1] ?? "";
  const entry = script.startsWith("/")
    ? resolve(web, `.${script}`)
    : resolve(web, dirname(page), script);
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, path = ""] of readFileSync(file, "utf8").matchAll(IMPORT)) {
      const target = resolve(dirname(file), path);
      visit(existsSync(target) ? target : `${target}.ts`);
    }
  };
  visit(entry);
  return [...seen].map((file) => relative(web, file));
}

it("keeps the attack out of every file the wallet loads", () => {
  const files = filesOf("index.html");
  // Proves that the walk sees the payment path.
  expect(files).toContain("src/ui/review.ts");
  expect(files).toContain("src/wallet/authorization.ts");
  expect(files.filter((file) => !file.startsWith("src/"))).toEqual([]);
  // Shared with the replay script, which is not part of the wallet either.
  expect(files).not.toContain("src/shared/forced.mjs");
});

it("finds the attack in the demo page, by the same walk", () => {
  const files = filesOf("demo/index.html");
  expect(files).toContain("demo/attack.ts");
  expect(files).toContain("demo/force.ts");
  expect(files).toContain("src/shared/forced.mjs");
});
