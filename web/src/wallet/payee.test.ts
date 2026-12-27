import { expect, it } from "vitest";
import { checkPayee, isTooNew } from "./payee";

it.each([
  [0, false],
  [1, true],
  [299, true],
  [300, false],
])("a contact active in %i s is too new to pay: %s", (left, tooNew) => {
  expect(isTooNew(left)).toBe(tooNew);
});

it("refuses a new contact until the very second it is active", () => {
  const contacts = [{ name: "Nora", address: "nora", activeAt: 1_000 }];
  for (const ledgerTime of [701, 999]) {
    expect(() => checkPayee("nora", { contacts, ledgerTime })).toThrow();
    expect(() => checkPayee("another", { contacts, ledgerTime })).not.toThrow();
  }
  for (const ledgerTime of [700, 1_000]) {
    expect(() => checkPayee("nora", { contacts, ledgerTime })).not.toThrow();
  }
});
