import { expect, it } from "vitest";
import examples from "../../../contracts/dialog-examples.json";
import { expectedPrefix, matchLayout } from "./client-data";

// The contract's tests read the same file, so the two sides cannot drift.
it.each(examples.accepted)("builds and accepts: $name", ({ fields, text }) => {
  expect(`${expectedPrefix(fields)}}}`).toBe(text);
  expect(matchLayout(text, fields).ok).toBe(true);
});

it.each(examples.edits)("gives the contract's verdict: $name", (edit) => {
  const base = examples.accepted.find(({ name }) => name === edit.base);
  if (!base) throw new Error(`Unknown example: ${edit.base}`);
  expect(base.text).toContain(edit.find);
  const text = base.text.replace(edit.find, () => edit.replace);
  expect(matchLayout(text, base.fields).ok).toBe(edit.error === null);
});
