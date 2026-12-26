// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadWallet, saveWallet } from "../../wallet/store";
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
  toKarim,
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

/** The demo, or another tab of the wallet, looks up what was sent. */
function otherTabFindsItArrived(): void {
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  saveWallet({
    ...saved,
    activity: saved.activity.map((sent) => ({ ...sent, result: "done" })),
  });
}

it("does not offer again a payment that another tab found to have arrived", async () => {
  await open([toKarim("unknown")]);
  await reviewFiveToKarim();
  expect($("pay-message").textContent).toContain("may still arrive");
  otherTabFindsItArrived();
  await click("pay-review");
  expect(review().open).toBe(false);
  expect($("pay-message").textContent).toContain("has arrived");
  expect($("activity").textContent).toContain("Pay 5.00 USD to KarimDone");
});

it("says by itself that a payment arrived when another tab found out", async () => {
  await open([toKarim("unknown")]);
  await reviewFiveToKarim();
  otherTabFindsItArrived();
  await vi.advanceTimersByTimeAsync(32_000);
  expect($("pay-message").textContent).toContain("has arrived");
  expect($("pay-amount").value).toBe("");
  expect($("activity").textContent).toContain("Pay 5.00 USD to KarimDone");
});

it("says so too when it finds out while another payment is reviewed", async () => {
  await open([toKarim("unknown")]);
  await reviewFiveToKarim();
  otherTabFindsItArrived();
  $("pay-amount").value = "6";
  await click("pay-review");
  expect(review().open).toBe(true);
  expect($("review-title").textContent).toBe("Pay 6.00 USD to Karim");
  await click("review-close");
  expect($("pay-message").textContent).toContain('"Pay 5.00 USD to Karim"');
  expect($("pay-message").textContent).toContain("has arrived");
  expect($("pay-amount").value).toBe("6");
});
