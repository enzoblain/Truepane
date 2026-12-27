// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { keepDraft } from "./fields";

it("never keeps a secret key in the draft, even an incomplete one", () => {
  document.body.innerHTML = '<form><input id="address" /></form>';
  const form = document.querySelector("form") as HTMLFormElement;
  const input = document.querySelector("input") as HTMLInputElement;
  keepDraft(form, "draft");
  const kept = (typed: string) => {
    input.value = typed;
    form.dispatchEvent(new Event("input"));
    return JSON.parse(sessionStorage.getItem("draft") ?? "{}").address;
  };
  const key = `S${"A".repeat(55)}`;
  for (const secret of [key, key.toLowerCase(), ` ${key} `, key.slice(0, 21)]) {
    expect(kept(secret)).toBe("");
  }
  // Too short to be told from a word.
  expect(kept(key.slice(0, 20))).toBe(key.slice(0, 20));
  const address = `G${"A".repeat(55)}`;
  expect(kept(address)).toBe(address);
});

it("ignores a draft that cannot be read, and keeps the next one", () => {
  document.body.innerHTML = '<form><input id="name" value="" /></form>';
  const form = document.querySelector("form") as HTMLFormElement;
  const input = document.querySelector("input") as HTMLInputElement;
  sessionStorage.setItem("draft", '{"name":');
  keepDraft(form, "draft");
  expect(input.value).toBe("");
  input.value = "Nora";
  form.dispatchEvent(new Event("input"));
  expect(sessionStorage.getItem("draft")).toBe('{"name":"Nora"}');
});
