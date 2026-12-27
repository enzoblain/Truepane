import { expect, it } from "vitest";
import { addResult, type Demo, type Result } from "./store";

it("keeps the last 20 results, newest first", () => {
  const demo: Demo = { wallet: "", results: [] };
  const result = (index: number): Result => ({
    account: "plain",
    label: "",
    hash: `${index}`,
    at: "",
    result: "done",
  });
  for (let index = 1; index <= 20; index += 1) addResult(demo, result(index));
  expect(demo.results).toHaveLength(20);
  addResult(demo, result(21));
  expect(demo.results.map(({ hash }) => hash)).toEqual(
    Array.from({ length: 20 }, (_, index) => `${21 - index}`),
  );
});
