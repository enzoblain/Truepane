import { expect, it } from "vitest";
import { nextRead } from "./refresh";

it("waits longer after each failure, then stops", () => {
  expect([1, 2, 3, 4, 5].map((failures) => nextRead(failures, true))).toEqual([
    5_000,
    10_000,
    20_000,
    null,
    null,
  ]);
});

it("reads every 30 seconds, sooner when a contact becomes active", () => {
  expect(nextRead(0, false)).toBe(30_000);
  expect(nextRead(0, true)).toBe(3_000);
});
