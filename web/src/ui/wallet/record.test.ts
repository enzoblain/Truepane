// @vitest-environment happy-dom
/** What the browser stores of a payment, and what happens when it cannot. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadWallet } from "../../wallet/store";
import { $ } from "../test-page";
import {
  click,
  network,
  open,
  otherTabSends,
  reviewFiveToKarim,
  spc,
  startAgain,
  toKarim,
} from "./test-wallet";

const HASH = "cd".repeat(32);

beforeEach(startAgain);
afterEach(() => vi.useRealTimers());

it("sends nothing that the browser cannot remember", async () => {
  const sent = network(HASH);
  await open();
  await reviewFiveToKarim();
  const refuse = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new DOMException("", "QuotaExceededError");
  });
  await click("review-confirm");
  refuse.mockRestore();
  expect(sent).toEqual([]);
  expect($("review-message").dataset.tone).toBe("error");
});

it.each([
  ["written", ["setItem"]],
  ["read or written", ["getItem", "setItem"]],
] as const)(
  "keeps no trace of a payment not sent when the storage cannot be %s",
  async (_, broken) => {
    const sent = network(HASH);
    await open();
    await reviewFiveToKarim();
    let spies: { mockRestore: () => void }[] = [];
    // The storage breaks while the dialog is open.
    spc.openDialog.mockImplementationOnce(async () => {
      spies = broken.map((method) =>
        vi.spyOn(localStorage, method).mockImplementation(() => {
          throw new DOMException("", "SecurityError");
        }),
      );
      return { assertion: {} };
    });
    await click("review-confirm");
    expect(sent).toEqual([]);
    expect($("activity").textContent).not.toContain("result unknown");
    // "Check again" does not take it for a payment that was sent.
    await click("review-confirm");
    expect($("review-message").textContent).toContain("Checked again");
    for (const spy of spies) spy.mockRestore();
    await click("review-confirm");
    expect(sent).toEqual([HASH]);
  },
);

it("keeps what another tab records while a payment is on its way", async () => {
  const other = { ...toKarim("done"), label: "Add contact Nora", payment: "" };
  network(HASH, () => otherTabSends(other));
  await open();
  await reviewFiveToKarim();
  await click("review-confirm");
  expect(loadWallet()?.activity).toMatchObject([
    { hash: other.hash, result: "done" },
    { hash: HASH, result: "done" },
  ]);
});
