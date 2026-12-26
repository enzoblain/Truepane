import { expect, it } from "vitest";
import { isTooNew } from "./payee";

it.each([
  [0, false],
  [1, true],
  [299, true],
  [300, false],
])("a contact active in %i s is too new to pay: %s", (left, tooNew) => {
  expect(isTooNew(left)).toBe(tooNew);
});
