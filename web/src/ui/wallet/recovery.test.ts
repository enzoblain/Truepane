// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadWallet } from "../../wallet/store";
import { $ } from "../test-page";
import {
  authorization,
  chain,
  click,
  failure,
  network,
  open,
  reload,
  STRANGER,
  spc,
  startAgain,
  wallet,
} from "./test-wallet";

const HASH = "cd".repeat(32);
const recovery = { to: STRANGER, readyAt: 90_000n };

beforeEach(() => {
  startAgain();
  chain.readWallet.mockResolvedValue(
    wallet(undefined, undefined, { recovery }),
  );
});
afterEach(() => vi.useRealTimers());

it("warns about a recovery and cancels the one that was read", async () => {
  const sent = network(HASH);
  await open();
  expect($("recovery-alert").hidden).toBe(false);
  // The contract has no deadline for the owner.
  expect($("recovery-text").textContent).toContain("even after the delay");
  expect($("recovery-alert-text").textContent).toContain(
    `can move all the funds to ${STRANGER} from`,
  );
  await click("cancel-recovery");
  expect(authorization.prepareCall.mock.calls[0]?.[1]).toEqual({
    kind: "cancel-recovery",
    ...recovery,
  });
  chain.readWallet.mockResolvedValue(wallet());
  await click("review-confirm");
  expect(sent).toHaveLength(1);
  expect($("recovery-alert").hidden).toBe(true);
  expect($("recovery-state").textContent).toBe("None in progress");
  await click("review-close");
  // The alert is gone, with the button that opened the review.
  expect(document.activeElement).toBe($("recovery-title"));
});

it("says when the funds can already move", async () => {
  chain.readWallet.mockResolvedValue(
    wallet(undefined, undefined, { recovery: { ...recovery, readyAt: 999n } }),
  );
  await open();
  expect($("recovery-alert-text").textContent).toContain("at any moment");
});

it("still warns after a reload and a cancellation that failed", async () => {
  network(HASH, async () => {
    throw await failure({ kind: "failed", hash: HASH });
  });
  await open();
  await click("cancel-recovery");
  await click("review-confirm");
  expect($("review-message").dataset.tone).toBe("error");
  expect(loadWallet()?.activity).toMatchObject([{ result: "refused" }]);
  await reload();
  expect($("recovery-alert").hidden).toBe(false);
  expect($("activity").textContent).toContain("Refused by the contract");
});

it("cancels once when both buttons are clicked twice", async () => {
  const sent = network(HASH);
  await open();
  $("cancel-recovery").click();
  await click("cancel-recovery");
  expect(authorization.prepareCall).toHaveBeenCalledTimes(1);
  $("review-confirm").click();
  await click("review-confirm");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
  expect(sent).toHaveLength(1);
});

it("finds a cancellation again after a reload while it was sent", async () => {
  const sent = network(HASH, () => new Promise(() => {}));
  await open();
  await click("cancel-recovery");
  await click("review-confirm");
  await reload();
  expect(loadWallet()?.activity).toMatchObject([
    { hash: HASH, result: "unknown" },
  ]);
  // Not known to be cancelled yet, so the page keeps warning.
  expect($("recovery-alert").hidden).toBe(false);

  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  chain.readWallet.mockResolvedValue(wallet());
  await vi.advanceTimersByTimeAsync(32_000);
  expect(loadWallet()?.activity).toMatchObject([
    { hash: HASH, result: "done" },
  ]);
  expect($("recovery-alert").hidden).toBe(true);
  // The reload sent nothing by itself.
  expect(sent).toHaveLength(1);
});
