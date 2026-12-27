// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { say } from "./dom";
import { settled } from "./test-page";

let message: HTMLElement;
const copyButton = () => message.querySelector("button") as HTMLButtonElement;

beforeEach(() => {
  message = document.createElement("p");
  document.body.replaceChildren(message);
});
afterEach(() => vi.restoreAllMocks());

it("leaves the button and its focus alone when nothing changed", () => {
  say(message, "Offline.", "error", "code 1");
  const button = copyButton();
  button.focus();
  say(message, "Offline.", "error", "code 1");
  expect(copyButton()).toBe(button);
  expect(document.activeElement).toBe(button);
});

it.each([
  ["Another text.", "error"],
  ["Offline.", "neutral"],
] as const)("writes again what changed: %s %s", (text, tone) => {
  say(message, "Offline.", "error", "code 1");
  const button = copyButton();
  say(message, text, tone, "code 1");
  expect(copyButton()).not.toBe(button);
  expect(message.textContent).toBe(`${text}Copy error details`);
  expect(message.dataset.tone).toBe(tone);
});

it("drops the button when the same text has no details any more", () => {
  say(message, "Offline.", "error", "code 1");
  say(message, "Offline.", "error");
  expect(message.textContent).toBe("Offline.");
});

it("copies the last details, without taking the focus away", async () => {
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  say(message, "Offline.", "error", "code 1");
  copyButton().focus();
  copyButton().click();
  await settled();
  expect(copyButton().textContent).toBe("Error details copied");
  say(message, "Offline.", "error", "code 2");
  // These were not copied yet.
  expect(copyButton().textContent).toBe("Copy error details");
  expect(document.activeElement).toBe(copyButton());
  copyButton().click();
  await settled();
  expect(copy.mock.calls.map(([text]) => text)).toEqual([
    `code 1\n${navigator.userAgent}`,
    `code 2\n${navigator.userAgent}`,
  ]);
});

it("shows the details when the browser refuses to copy them", async () => {
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
    new DOMException("Refused"),
  );
  say(message, "Offline.", "error", "code 1");
  copyButton().click();
  await settled();
  expect(copyButton()).toBeNull();
  expect(message.textContent).toBe("Offline.code 1");
  say(message, "Offline.", "error", "code 2");
  expect(message.textContent).toBe("Offline.code 2");
});
