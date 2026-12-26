// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installLocks } from "../../wallet/test-locks";
import { $ } from "../test-page";
import {
  click,
  ID,
  network,
  open,
  review,
  reviewFiveToKarim,
  STRANGER,
  spc,
  startAgain,
} from "./test-wallet";

const HASH = "cd".repeat(32);
let locks: ReturnType<typeof installLocks>;

beforeEach(() => {
  startAgain();
  locks = installLocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("opens no dialog while another tab pays, then pays", async () => {
  const sent = network(HASH);
  await open();
  await reviewFiveToKarim();
  locks.otherTabPays(ID);
  await click("review-confirm");
  expect(spc.openDialog).not.toHaveBeenCalled();
  expect($("review-message").textContent).toContain(
    "already open in another tab",
  );
  expect($("review-confirm").textContent).toBe("Check again");
  // The other tab is closed.
  locks.held.clear();
  await click("review-confirm");
  await click("review-confirm");
  expect(sent).toHaveLength(1);
});

it("holds the lock from the dialog until the payment is sent", async () => {
  const during: number[] = [];
  spc.openDialog.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    during.push(locks.held.size);
    return { assertion: {} };
  });
  network(HASH, () => during.push(locks.held.size));
  await open();
  await reviewFiveToKarim();
  await click("review-confirm");
  expect(during).toEqual([1, 1]);
  expect(locks.held.size).toBe(0);
});

it("frees the lock when the dialog is closed", async () => {
  spc.openDialog.mockRejectedValue(new DOMException("", "NotAllowedError"));
  await open();
  await reviewFiveToKarim();
  await click("review-confirm");
  expect($("review-message").textContent).toContain("Nothing was sent");
  expect(locks.held.size).toBe(0);
});

it("still approves something else while another tab pays", async () => {
  network(HASH);
  await open();
  locks.otherTabPays(ID);
  $("contact-name").value = "Nora";
  $("contact-address").value = STRANGER;
  await click("contact-review");
  expect(review().open).toBe(true);
  await click("review-confirm");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
});
