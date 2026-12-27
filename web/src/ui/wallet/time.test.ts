import { afterEach, expect, it, vi } from "vitest";
import { duration, waitText } from "./time";

afterEach(() => vi.useRealTimers());

it.each([
  [59, "59 seconds"],
  [60, "1 minute"],
  [61, "61 seconds"],
  [3_600, "1 hour"],
  [86_400, "1 day"],
  [172_800, "2 days"],
])("writes %i seconds in the largest exact unit", (seconds, text) => {
  expect(duration(seconds)).toBe(text);
});

it("counts in seconds, then in minutes, then gives the date", () => {
  vi.useFakeTimers();
  expect(waitText(119)).toBe("in 119 s");
  expect(waitText(120)).toBe("in 2 min");
  expect(waitText(121)).toBe("in 3 min");
  expect(waitText(7_199)).toBe("in 120 min");
  const date = new Date(Date.now() + 7_200_000).toLocaleString();
  expect(waitText(7_200)).toBe(`on ${date}`);
});
