// @vitest-environment happy-dom
import { Keypair } from "@stellar/stellar-sdk/base";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LIFETIME_LEDGERS } from "../../wallet/sent";
import {
  forgetWallet,
  loadWallet,
  saveNewWallet,
  saveWallet,
} from "../../wallet/store";
import { $, contract } from "../test-page";
import {
  authorization,
  chain,
  click,
  DRAFT,
  draft,
  EXPIRES,
  failure,
  KARIM,
  LEA,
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
  wallet,
  xlm,
} from "./test-wallet";

const HASH = "cd".repeat(32);

beforeEach(startAgain);
afterEach(() => vi.useRealTimers());

it("sends a payment once and records it", async () => {
  const sent = network(HASH);
  await open();
  await reviewFiveToKarim();
  expect(review().open).toBe(true);
  await click("review-confirm");
  expect(sent).toHaveLength(1);
  expect(loadWallet()?.activity).toMatchObject([
    { hash: HASH, result: "done" },
  ]);
  expect($("pay-amount").value).toBe("");
});

it("asks to compare an address the wallet does not know yet", async () => {
  const lines = (payeeName: string, details: string) => ({
    payeeName,
    total: { value: "5.00", currency: "USD" },
    instrument: { displayName: "", details },
  });
  const hint = () => $("review-address-hint").textContent;
  await open();
  await reviewFiveToKarim();
  expect(hint()).toBe("");
  await click("review-close");

  const halves = lines(KARIM.slice(0, 28), KARIM.slice(28));
  authorization.prepareCall.mockImplementation(async (_, call) => ({
    call,
    expires: EXPIRES,
    requested: {},
    lines: halves,
  }));
  await reviewFiveToKarim();
  expect(hint()).toContain("outside this page");
  await click("review-close");

  $("contact-name").value = "Nora";
  $("contact-address").value = Keypair.random().publicKey();
  await click("contact-review");
  expect(review().open).toBe(true);
  expect(hint()).toContain("outside this page");
});

/** Another tab removes this wallet, and maybe stores another one. */
function otherTabRemoves(replaced: boolean) {
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  forgetWallet(saved);
  if (!replaced) return null;
  const other = {
    ...saved,
    payerSecret: Keypair.random().secret(),
    activity: [],
  };
  saveNewWallet(other);
  return other;
}

it.each([true, false])(
  "never writes over what another tab did to the wallet (replaced: %s)",
  async (replaced) => {
    const sent = network(HASH);
    await open();
    await reviewFiveToKarim();
    let other: unknown = null;
    // The worst moment: the check before the dialog has passed.
    spc.openDialog.mockImplementation(async () => {
      other = otherTabRemoves(replaced);
      return { assertion: {} };
    });
    await click("review-confirm");
    expect(sent).toEqual([]);
    expect($("review-message").textContent).toContain("Another tab");
    expect(loadWallet()).toEqual(other);
    await click("review-close");
    await click("pay-review");
    expect(review().open).toBe(false);
    expect($("pay-message").textContent).toContain("Another tab");
    // The next read says it, and removing this wallet spares the other.
    await vi.advanceTimersByTimeAsync(32_000);
    expect($("wallet-message").textContent).toContain("Another tab");
    $("forget-confirm").click();
    expect(loadWallet()).toEqual(other);
  },
);

it("opens no dialog once another tab replaced the wallet", async () => {
  await open();
  await reviewFiveToKarim();
  otherTabRemoves(true);
  await click("review-confirm");
  expect(spc.openDialog).not.toHaveBeenCalled();
  expect($("review-message").textContent).toContain("Another tab");
});

it("does not store what it settled over another wallet", async () => {
  await open([toKarim("unknown")]);
  const other = otherTabRemoves(true);
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  await vi.advanceTimersByTimeAsync(32_000);
  expect(loadWallet()).toEqual(other);
});

it.each(["unknown", "done"] as const)(
  "does not open the dialog when another tab sent the same payment: %s",
  async (result) => {
    const sent = network(HASH);
    await open();
    await reviewFiveToKarim();
    otherTabSends(toKarim(result));
    await click("review-confirm");
    expect(spc.openDialog).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect($("review-message").textContent).toContain("Nothing was sent");
    // "Check again" does not go around it.
    await click("review-confirm");
    await click("review-confirm");
    expect(spc.openDialog).not.toHaveBeenCalled();
  },
);

it("does not send when another tab was faster while the dialog was open", async () => {
  const sent = network(HASH);
  await open();
  await reviewFiveToKarim();
  spc.openDialog.mockImplementation(async () => {
    otherTabSends(toKarim("unknown"));
    return { assertion: {} };
  });
  await click("review-confirm");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
  expect(sent).toEqual([]);
  expect(loadWallet()?.activity).toMatchObject([{ hash: "ab".repeat(32) }]);
});

it("still sends another payment, or the same one paid before the review", async () => {
  const sent = network(HASH);
  await open([toKarim("done", new Date(Date.now() - 60_000))]);
  await reviewFiveToKarim();
  otherTabSends({ ...toKarim("unknown"), hash: "ef", payment: "other" });
  await click("review-confirm");
  expect(sent).toHaveLength(1);
});

it("refuses a payment whose result is still unknown", async () => {
  await open([toKarim("unknown")]);
  await reviewFiveToKarim();
  expect(review().open).toBe(false);
  expect($("pay-message").textContent).toContain("may still arrive");
});

it("warns once about a payment too old to look up", async () => {
  chain.lookUp.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: 900_000,
    oldestLedger: EXPIRES - LIFETIME_LEDGERS + 1,
  });
  draft(KARIM, usd.address, "5");
  await open([toKarim("unknown")]);
  // The load already looked it up, which used to hide the warning.
  expect(loadWallet()?.activity[0]?.result).toBe("lost");
  await click("pay-review");
  expect(review().open).toBe(false);
  expect($("pay-message").textContent).toContain("it may have arrived");
  await click("pay-review");
  expect(review().open).toBe(true);
});

it("restores a draft unchanged when the first read fails", async () => {
  chain.readWallet.mockRejectedValueOnce(new Error("offline"));
  draft("other", xlm.address, "7", STRANGER);
  await open();
  expect(sessionStorage.getItem(DRAFT)).toContain(STRANGER);
  await vi.advanceTimersByTimeAsync(7_000);
  expect($("pay-to").value).toBe("other");
  expect($("pay-address").value).toBe(STRANGER);
  expect($("pay-address-field").hidden).toBe(false);
  expect($("pay-token").value).toBe(xlm.address);
  expect($("pay-amount").value).toBe("7");
});

it("removes a payment that arrived from a draft restored late", async () => {
  chain.readWallet.mockRejectedValueOnce(new Error("offline"));
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  draft(KARIM, usd.address, "5");
  await open([toKarim("unknown")]);
  await vi.advanceTimersByTimeAsync(7_000);
  expect($("pay-amount").value).toBe("");
  expect($("pay-message").textContent).toContain("has arrived");
});

it("says so when the contact or the token of a draft is gone", async () => {
  chain.readWallet.mockResolvedValue(wallet([LEA], [usd]));
  draft(KARIM, xlm.address, "7");
  await open();
  expect($("pay-to").value).toBe("other");
  expect($("pay-to-error").textContent).toContain("no longer in your contacts");
  expect($("pay-token").value).toBe("");
  expect($("pay-token-error").textContent).toContain("not in this wallet");
  $("pay-address").value = STRANGER;
  await click("pay-review");
  expect(review().open).toBe(false);
  expect(document.activeElement).toBe($("pay-token"));
});

it("does not pick another contact when the chosen one is removed", async () => {
  await open();
  $("pay-to").value = KARIM;
  chain.readWallet.mockResolvedValue(wallet([LEA]));
  await vi.advanceTimersByTimeAsync(32_000);
  expect($("pay-to").value).toBe("other");
  expect($("pay-to-error").textContent).toContain("Choose who to pay again");
});

it.each(["typed", "kept"])(
  "stops asking who to pay once a valid address is %s",
  async (how) => {
    const gone = contract(4);
    draft(gone, usd.address, "5", how === "kept" ? STRANGER : "");
    await open();
    expect($("pay-to-error").textContent).toContain("Choose who to pay again");
    if (how === "typed") {
      $("pay-address").value = STRANGER;
      $("pay-address").dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      await click("pay-review");
    }
    expect($("pay-to-error").textContent).toBe("");
    expect($("pay-to").getAttribute("aria-invalid")).toBeNull();
  },
);

it("keeps the focus in the review after an unknown result", async () => {
  network(HASH, async () => {
    throw await failure({ kind: "unknown-outcome", hash: HASH });
  });
  await open();
  await reviewFiveToKarim();
  $("review-confirm").focus();
  await click("review-confirm");
  expect($("review-confirm").hidden).toBe(true);
  expect(document.activeElement).toBe($("review-close"));
  expect(loadWallet()?.activity).toMatchObject([
    { hash: HASH, result: "unknown" },
  ]);
});

it("sends once when both buttons are clicked twice", async () => {
  const sent = network(HASH);
  await open();
  $("pay-to").value = KARIM;
  $("pay-token").value = usd.address;
  $("pay-amount").value = "5";
  $("pay-review").click();
  await click("pay-review");
  expect(authorization.prepareCall).toHaveBeenCalledTimes(1);
  $("review-confirm").click();
  await click("review-confirm");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
  expect(sent).toHaveLength(1);
});

it("prepares one approval at a time, whatever the form", async () => {
  let answer = () => {};
  await open();
  chain.readWallet.mockReturnValue(
    new Promise((resolve) => {
      answer = () => resolve(wallet());
    }),
  );
  await reviewFiveToKarim();
  $("contact-name").value = "Nora";
  $("contact-address").value = STRANGER;
  await click("contact-review");
  expect($("contact-message").textContent).toContain(
    "Another check is running",
  );
  answer();
  await vi.advanceTimersByTimeAsync(10);
  expect(authorization.prepareCall).toHaveBeenCalledTimes(1);
  expect($("review-title").textContent).toBe("Pay 5.00 USD to Karim");
});

it("offers again a payment that can no longer arrive", async () => {
  network(HASH, () => new Promise(() => {}));
  await open();
  await reviewFiveToKarim();
  await click("review-confirm");
  chain.lookUp.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: EXPIRES + 1,
    oldestLedger: 1,
  });
  await reload();
  expect(loadWallet()?.activity).toMatchObject([
    { hash: HASH, result: "expired" },
  ]);
  await reviewFiveToKarim();
  expect(review().open).toBe(true);
});

it("never sends again a payment whose result a reload left unknown", async () => {
  const sent = network(HASH, () => new Promise(() => {}));
  await open();
  await reviewFiveToKarim();
  $("pay-form").dispatchEvent(new Event("input"));
  await click("review-confirm");
  await reload();
  // The draft is back, so the same payment is one click away.
  expect($("pay-amount").value).toBe("5");
  await click("pay-review");
  expect(review().open).toBe(false);
  expect($("pay-message").textContent).toContain("may still arrive");
  expect(sent).toHaveLength(1);

  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  await reload();
  expect($("pay-message").textContent).toContain("has arrived");
  expect($("pay-amount").value).toBe("");
  expect(loadWallet()?.activity).toMatchObject([
    { hash: HASH, result: "done" },
  ]);
});

it("says why the contract refused, and lets the person check again", async () => {
  network(HASH, async () => {
    throw await failure({
      kind: "refused",
      error: { code: 147, name: "WrongPayee" },
      hash: HASH,
    });
  });
  await open();
  await reviewFiveToKarim();
  await click("review-confirm");
  expect($("review-message").textContent).toContain("WrongPayee, 147");
  expect($("review-message").querySelector("a")?.href).toContain(HASH);
  expect($("review-confirm").textContent).toBe("Check again");
  expect($("activity").textContent).toContain("Refused by the contract");
  expect($("pay-amount").value).toBe("5");
});

it("forgets a payment that the network did not take", async () => {
  network(HASH, async () => {
    throw await failure({ kind: "network" });
  });
  await open();
  await reviewFiveToKarim();
  await click("review-confirm");
  expect(loadWallet()?.activity).toEqual([]);
  expect($("review-confirm").hidden).toBe(false);
});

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

it("shows what to correct before anything is prepared", async () => {
  await open();
  $("pay-to").value = "other";
  $("pay-address").value = "GABC";
  $("pay-amount").value = "1000.01";
  await click("pay-review");
  expect($("pay-address").getAttribute("aria-invalid")).toBe("true");
  expect($("pay-amount-error").textContent).toBe(
    "Enter at most 1000.00 USD, what the wallet holds.",
  );
  expect(document.activeElement).toBe($("pay-address"));
  expect(authorization.prepareCall).not.toHaveBeenCalled();
  $("pay-amount").dispatchEvent(new Event("input"));
  expect($("pay-amount-error").textContent).toBe("");
});

it("waits for a contact about to be shown by name", async () => {
  const soon = { name: "Karim", address: KARIM, activeAt: 1_030 };
  chain.readWallet.mockResolvedValue(
    wallet([], undefined, { contacts: [soon] }),
  );
  await open();
  await reviewFiveToKarim();
  expect($("pay-to-error").textContent).toContain("Karim is a new contact");
  expect(authorization.prepareCall).not.toHaveBeenCalled();
});

it("fills in the example payment", async () => {
  await open();
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  saveWallet({ ...saved, karim: KARIM });
  await reload();
  await click("pay-example");
  expect($("pay-to").value).toBe(KARIM);
  expect($("pay-amount").value).toBe("5.00");
  expect($("pay-token").value).toBe(usd.address);
  expect(document.activeElement).toBe($("pay-review"));
  await reload();
  expect($("pay-amount").value).toBe("5.00");
});
