// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadWallet, saveWallet } from "../../wallet/store";
import { installLocks } from "../../wallet/test-locks";
import { $ } from "../test-page";
import {
  chain,
  click,
  ID,
  KARIM,
  network,
  open,
  otherTabSends,
  reload,
  review,
  reviewFiveToKarim,
  STRANGER,
  spc,
  startAgain,
  toKarim,
  usd,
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
function otherTabFindsArrived(...hashes: string[]): void {
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  saveWallet({
    ...saved,
    activity: saved.activity.map((sent) =>
      hashes.includes(sent.hash) ? { ...sent, result: "done" } : sent,
    ),
  });
}

const five = toKarim("unknown");
const six = {
  ...five,
  label: "Pay 6.00 USD to Karim",
  hash: "66".repeat(32),
  payment: five.payment?.replace("50000000", "60000000") ?? "",
};
const said = () => $("pay-message").textContent ?? "";
async function reviewToKarim(amount: string): Promise<void> {
  $("pay-to").value = KARIM;
  $("pay-token").value = usd.address;
  $("pay-amount").value = amount;
  await click("pay-review");
}

it("does not offer again a payment that another tab found to have arrived", async () => {
  await open([five]);
  await reviewToKarim("5");
  expect(said()).toContain("may still arrive");
  otherTabFindsArrived(five.hash);
  await click("pay-review");
  expect(review().open).toBe(false);
  expect(said()).toContain("has arrived");
  expect($("pay-amount").value).toBe("");
  expect($("activity").textContent).toContain("Pay 5.00 USD to KarimDone");
  // Told once: asking for it again is now a choice.
  await reviewToKarim("5");
  expect(review().open).toBe(true);
});

it("says by itself, once, that a payment arrived when another tab found out", async () => {
  await open([five]);
  await reviewToKarim("5");
  otherTabFindsArrived(five.hash);
  await vi.advanceTimersByTimeAsync(32_000);
  expect(said()).toContain('"Pay 5.00 USD to Karim"');
  expect(said()).toContain("has arrived");
  expect($("pay-amount").value).toBe("");
  $("pay-amount").value = "5";
  await vi.advanceTimersByTimeAsync(95_000);
  expect($("pay-amount").value).toBe("5");
});

it("keeps an arrival to announce when it speaks of another payment first", async () => {
  await open([six, five]);
  otherTabFindsArrived(five.hash);
  await reviewToKarim("6");
  expect(said()).toContain("may still arrive");
  await reviewToKarim("5");
  expect(review().open).toBe(false);
  expect(said()).toContain("has arrived");
});

it("keeps it too when its own lookup finds it while asked for another", async () => {
  await open([six, five]);
  chain.lookUp.mockImplementation(async (hash) => ({
    status: hash === five.hash ? "SUCCESS" : "NOT_FOUND",
    latestLedger: 1,
    oldestLedger: 1,
  }));
  await reviewToKarim("6");
  expect(said()).toContain("may still arrive");
  await reviewToKarim("5");
  expect(review().open).toBe(false);
  expect(said()).toContain("has arrived");
});

it("names every payment that arrived in one message", async () => {
  await open([six, five]);
  $("pay-amount").value = "7";
  otherTabFindsArrived(five.hash, six.hash);
  await vi.advanceTimersByTimeAsync(32_000);
  expect(said()).toContain("These payments have arrived");
  expect(said()).toContain(five.label);
  expect(said()).toContain(six.label);
  expect($("pay-amount").value).toBe("7");
});

it("announces after a reload what the demo found meanwhile", async () => {
  await open([five]);
  await reviewToKarim("5");
  $("pay-form").dispatchEvent(new Event("input"));
  // The demo opens in this tab, settles the payment, and the person comes back.
  otherTabFindsArrived(five.hash);
  await reload();
  expect(said()).toContain("has arrived");
  expect($("pay-amount").value).toBe("");
  await reload();
  expect(said()).toBe("");
});

it("does not announce the payment that its own review just confirmed", async () => {
  network(HASH);
  await open();
  await reviewToKarim("5");
  await click("review-confirm");
  await vi.advanceTimersByTimeAsync(32_000);
  expect(said()).toBe("");
});

it("keeps what another tab sends while it looks up a result", async () => {
  await open([five]);
  chain.lookUp.mockImplementation(async () => {
    otherTabSends(six);
    return { status: "SUCCESS", latestLedger: 1, oldestLedger: 1 };
  });
  await vi.advanceTimersByTimeAsync(32_000);
  expect(loadWallet()?.activity).toMatchObject([
    { hash: six.hash, result: "unknown" },
    { hash: five.hash, result: "done" },
  ]);
});

it("refuses what another tab sent and this one just found to have arrived", async () => {
  await open();
  otherTabSends(five);
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  await reviewToKarim("5");
  expect(review().open).toBe(false);
  expect(said()).toContain("has arrived");
});

it("announces an arrival older than the 20 transactions it keeps", async () => {
  const newer = Array.from({ length: 20 }, (_, index) => ({
    ...six,
    hash: String(index).padStart(64, "0"),
    result: "done" as const,
  }));
  await open([...newer, five]);
  await reviewToKarim("5");
  expect(said()).toContain("may still arrive");
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  await click("pay-review");
  expect(review().open).toBe(false);
  expect(said()).toContain("has arrived");
});

it("keeps another amount typed while it checks the payment", async () => {
  await open([five]);
  chain.lookUp.mockImplementation(async () => {
    $("pay-amount").value = "9";
    return { status: "SUCCESS", latestLedger: 1, oldestLedger: 1 };
  });
  await reviewToKarim("5");
  expect(said()).toContain("has arrived");
  expect($("pay-amount").value).toBe("9");
});

it("announces an arrival when the tab's storage cannot be used", async () => {
  const refuse = () => {
    throw new DOMException("", "QuotaExceededError");
  };
  vi.stubGlobal("sessionStorage", {
    getItem: refuse,
    setItem: refuse,
    removeItem: () => {},
  });
  await open([five]);
  otherTabFindsArrived(five.hash);
  await vi.advanceTimersByTimeAsync(32_000);
  expect(said()).toContain("has arrived");
});

it("announces an arrival when what the tab stored is unreadable", async () => {
  sessionStorage.setItem(`truepane.awaited.${ID}`, "{");
  await open([five]);
  otherTabFindsArrived(five.hash);
  await vi.advanceTimersByTimeAsync(32_000);
  expect(said()).toContain("has arrived");
});

it("waits for the wallet to be read before it announces an arrival", async () => {
  await open([five]);
  await reviewToKarim("5");
  $("pay-form").dispatchEvent(new Event("input"));
  otherTabFindsArrived(five.hash);
  chain.readWallet.mockRejectedValueOnce(new Error("offline"));
  await reload();
  expect(said()).toBe("");
  await click("retry");
  expect(said()).toContain("has arrived");
  expect($("pay-amount").value).toBe("");
});
