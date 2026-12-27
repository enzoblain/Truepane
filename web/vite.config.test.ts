import { expect, it } from "vitest";
import config from "./vite.config";

it("builds the three pages, not only the one that Vite finds alone", () => {
  const built = Object.values(config.build?.rollupOptions?.input ?? {});
  expect(built.toSorted()).toEqual(
    ["demo/index.html", "index.html", "spike/index.html"].map(
      (page) => `${import.meta.dirname}/${page}`,
    ),
  );
});
