// @vitest-environment happy-dom
import { Keypair } from "@stellar/stellar-sdk/base";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadWallet, saveWallet } from "../../wallet/store";
import { $ } from "../test-page";
import {
  authorization,
  chain,
  click,
  failure,
  KARIM,
  LEA,
  network,
  open,
  reload,
  review,
  startAgain,
  wallet,
} from "./test-wallet";

const HASH = "cd".repeat(32);
const NORA = Keypair.random().publicKey();
const asked = () => authorization.prepareCall.mock.calls.at(-1)?.[1];
const states = () =>
  [...document.querySelectorAll(".contact-state")].map(
    ({ textContent }) => textContent,
  );

/** Types in the form as a person does, which also keeps the draft. */
function type(name: string, address: string): void {
  $("contact-name").value = name;
  $("contact-address").value = address;
  $("contact-form").dispatchEvent(new Event("input"));
}

beforeEach(() => {
  startAgain();
  chain.readWallet.mockResolvedValue(
    wallet(undefined, undefined, { revision: 7n }),
  );
});
afterEach(() => vi.useRealTimers());

it("adds a contact once, then empties the form", async () => {
  const sent = network(HASH);
  await open();
  type("Nora", NORA);
  $("contact-review").click();
  await click("contact-review");
  expect(asked()).toEqual({
    kind: "add-contact",
    name: "Nora",
    address: NORA,
    revision: 7n,
  });
  $("review-confirm").click();
  await click("review-confirm");
  expect(sent).toHaveLength(1);
  expect($("review-message").textContent).toContain(
    "Nora is added and can be paid by name in 1 minute.",
  );
  expect($("contact-name").value).toBe("");
  expect(loadWallet()?.activity).toMatchObject([
    { label: "Add contact Nora", result: "done" },
  ]);
  await reload();
  expect($("contact-name").value).toBe("");
});

it("counts down to the time when a new contact is active", async () => {
  const contacts = [{ name: "Nora", address: NORA, activeAt: 1_060 }];
  chain.readWallet.mockResolvedValue(wallet([], undefined, { contacts }));
  await open();
  expect(states()).toEqual(["Pending: active in 60 s"]);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(states()).toEqual(["Pending: active in 50 s"]);
  chain.readWallet.mockResolvedValue(
    wallet([], undefined, { contacts, ledgerTime: 1_061 }),
  );
  await vi.advanceTimersByTimeAsync(55_000);
  expect(states()).toEqual(["Active"]);
});

it("calls a contact active from the ledger that says so, not before", async () => {
  chain.readWallet.mockResolvedValue(
    wallet([], undefined, {
      contacts: [
        { name: "Nora", address: NORA, activeAt: 1_001 },
        { name: "Lea", address: LEA, activeAt: 1_000 },
      ],
    }),
  );
  await open();
  expect(states()).toEqual(["Pending: active in 1 s", "Active"]);
});

it("shows what to correct before anything is prepared", async () => {
  await open();
  type("Karim", LEA);
  await click("contact-review");
  expect($("contact-name-error").textContent).not.toBe("");
  expect($("contact-address-error").textContent).toBe(
    "This address is already your contact Lea.",
  );
  expect(document.activeElement).toBe($("contact-name"));
  expect(authorization.prepareCall).not.toHaveBeenCalled();
});

it("says next to the form why the contract would refuse", async () => {
  authorization.prepareCall.mockImplementation(async () => {
    throw await failure({
      kind: "refused",
      error: { code: 111, name: "LookalikeName" },
    });
  });
  await open();
  type("Nora", NORA);
  await click("contact-review");
  expect(review().open).toBe(false);
  expect($("contact-message").textContent).toContain("LookalikeName, 111");
  expect($("contact-message").dataset.tone).toBe("error");
});

it("keeps what was typed when the page is reloaded during the review", async () => {
  await open();
  type("Nora", NORA);
  await click("contact-review");
  expect(review().open).toBe(true);
  await reload();
  expect(review().open).toBe(false);
  expect($("contact-name").value).toBe("Nora");
  expect($("contact-address").value).toBe(NORA);
});

it("removes a contact", async () => {
  network(HASH);
  await open();
  const remove = document.querySelector<HTMLButtonElement>(
    '[aria-label="Remove contact Karim"]',
  );
  remove?.click();
  await vi.advanceTimersByTimeAsync(10);
  expect(asked()).toEqual({
    kind: "remove-contact",
    name: "Karim",
    address: KARIM,
    revision: 7n,
  });
  chain.readWallet.mockResolvedValue(wallet([]));
  await click("review-confirm");
  expect($("contacts-empty").hidden).toBe(false);
  expect($("contacts").hidden).toBe(true);
  await click("review-close");
  // The button that opened the review is gone.
  expect(document.activeElement).toBe($("contacts-title"));
});

it("leaves the focus on the button when a removal is given up", async () => {
  await open();
  const remove = document.querySelector<HTMLButtonElement>(
    '[aria-label="Remove contact Karim"]',
  );
  remove?.focus();
  remove?.click();
  await vi.advanceTimersByTimeAsync(10);
  await click("review-close");
  expect(document.activeElement).not.toBe($("contacts-title"));
});

it("fills in the test address, ready to review", async () => {
  await open();
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  saveWallet({ ...saved, karim: NORA });
  chain.readWallet.mockResolvedValue(wallet([]));
  await reload();
  await click("contact-review");
  expect($("contact-name-error").textContent).not.toBe("");
  await click("contact-example");
  expect($("contact-name").value).toBe("Karim");
  expect($("contact-address").value).toBe(NORA);
  expect($("contact-name-error").textContent).toBe("");
  expect($("contact-address-error").textContent).toBe("");
  expect(document.activeElement).toBe($("contact-review"));
  // Kept like what is typed.
  await reload();
  expect($("contact-address").value).toBe(NORA);
});
