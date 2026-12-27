// @vitest-environment happy-dom
/** The review stays open while an approval is under way. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { $ } from "./test-page";
import {
  click,
  open,
  review,
  reviewFiveToKarim,
  spc,
  startAgain,
} from "./wallet/test-wallet";

beforeEach(startAgain);
afterEach(() => vi.useRealTimers());

const press = (key: string) =>
  new KeyboardEvent("keydown", { key, cancelable: true });

/** What the page keeps the browser from doing when Escape is pressed. */
const stopped = () =>
  [press("Escape"), new Event("cancel", { cancelable: true })]
    .filter((event) => !review().dispatchEvent(event))
    .map(({ type }) => type);

it("cannot be closed before the approval ends", async () => {
  await open();
  await reviewFiveToKarim();
  expect(stopped()).toEqual([]);

  let close = () => {};
  spc.openDialog.mockReturnValueOnce(
    new Promise((_, reject) => {
      close = () => reject(new DOMException("Closed", "AbortError"));
    }),
  );
  await click("review-confirm");
  expect(stopped()).toEqual(["keydown", "cancel"]);
  await click("review-close");
  expect(review().open).toBe(true);
  // Only Escape is stopped: the rest of the keyboard still works.
  expect(review().dispatchEvent(press("Tab"))).toBe(true);

  close();
  await vi.advanceTimersByTimeAsync(10);
  expect($("review-message").textContent).toContain("Nothing was sent");
  expect(stopped()).toEqual([]);
  await click("review-close");
  expect(review().open).toBe(false);
});
