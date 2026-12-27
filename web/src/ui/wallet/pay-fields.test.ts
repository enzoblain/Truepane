// @vitest-environment happy-dom
import { Keypair } from "@stellar/stellar-sdk/base";
import { beforeEach, expect, it, vi } from "vitest";
import type { WalletState } from "../../wallet/chain";
import { $, contract, showPage } from "../test-page";
import type { PayFields } from "./pay-fields";
import type { WalletSession } from "./session";

const ID = contract(1);
const usd = {
  address: contract(2),
  currency: "USD",
  decimals: 7,
  balance: 50_000_000n,
};
const xlm = { ...usd, address: contract(3), currency: "XLM", decimals: 2 };
const [KARIM, SOON, STRANGER] = Array.from({ length: 3 }, () =>
  Keypair.random().publicKey(),
) as [string, string, string];
const contacts = [
  { name: "Karim", address: KARIM, activeAt: 0 },
  { name: "Nora", address: SOON, activeAt: 30 },
];
const wallet = (changes: Partial<WalletState> = {}) =>
  ({ tokens: [usd, xlm], contacts, ...changes }) as WalletState;

let fields: PayFields;
let state: WalletState;

/** Shows another state of the wallet, as the page does after a read. */
function read(next: WalletState): void {
  state = next;
  fields.render(next);
}

beforeEach(async () => {
  showPage("index.html");
  const { createPayFields } = await import("./pay-fields");
  fields = createPayFields($<HTMLFormElement>("pay-form"), {
    page: { id: ID },
    get state() {
      return state;
    },
    secondsLeft: ({ activeAt }: { activeAt: number }) => activeAt,
  } as unknown as WalletSession);
  read(wallet());
});

const error = (id: string) => $(`${id}-error`).textContent;

/** Types in a field, or chooses in a list, as a person does. */
function enter(id: string, value: string): void {
  $(id).value = value;
  const list = $(id) instanceof HTMLSelectElement;
  $(id).dispatchEvent(new Event(list ? "change" : "input", { bubbles: true }));
}

it("reads a complete payment, to a contact or to an address", () => {
  expect(fields.read()).toBeNull();
  enter("pay-amount", "1.5");
  const payment = { kind: "pay", token: usd, to: KARIM, units: 15_000_000n };
  expect(fields.read()).toEqual(payment);
  expect(fields.check()).toEqual(payment);

  enter("pay-to", "other");
  expect($("pay-address-field").hidden).toBe(false);
  enter("pay-address", ` ${STRANGER.slice(0, 28)} ${STRANGER.slice(28)}`);
  enter("pay-token", xlm.address);
  expect(fields.check()).toEqual({
    kind: "pay",
    token: xlm,
    to: STRANGER,
    units: 150n,
  });
});

it("shows every mistake and moves the focus to the first", () => {
  enter("pay-to", "other");
  expect(fields.check()).toBeNull();
  expect(error("pay-address")).toBe(
    "Enter a Stellar address, starting with G or C.",
  );
  expect(error("pay-amount")).not.toBe("");
  expect(document.activeElement).toBe($("pay-address"));

  enter("pay-to", KARIM);
  enter("pay-amount", "5.01");
  expect(fields.check()).toBeNull();
  expect(error("pay-amount")).toBe(
    "Enter at most 5.00 USD, what the wallet holds.",
  );
  expect(document.activeElement).toBe($("pay-amount"));
});

it("accepts the whole balance, and not one unit more", () => {
  enter("pay-amount", "5");
  expect(fields.check()).toMatchObject({ units: usd.balance });
  expect(error("pay-amount")).toBe("");
  enter("pay-amount", "5.0000001");
  expect(fields.check()).toBeNull();
  expect(error("pay-amount")).toBe(
    "Enter at most 5.00 USD, what the wallet holds.",
  );
});

it("asks for the token first, with the other mistakes still shown", () => {
  $<HTMLSelectElement>("pay-token").selectedIndex = -1;
  enter("pay-to", "other");
  expect(fields.check()).toBeNull();
  expect(error("pay-token")).toBe("Choose a token.");
  expect(error("pay-address")).not.toBe("");
  expect(error("pay-amount")).not.toBe("");
  expect(document.activeElement).toBe($("pay-token"));
  enter("pay-token", usd.address);
  expect(error("pay-token")).toBe("");
});

it("makes a new contact wait, chosen in the list or typed", () => {
  const wait =
    "Nora is a new contact: pay in 30 s, once the wallet knows this name.";
  enter("pay-amount", "1");
  enter("pay-to", SOON);
  expect(fields.check()).toBeNull();
  expect(error("pay-to")).toBe(wait);
  expect(document.activeElement).toBe($("pay-to"));

  enter("pay-to", "other");
  expect(error("pay-to")).toBe("");
  enter("pay-address", SOON);
  expect(fields.check()).toBeNull();
  expect(error("pay-address")).toBe(wait);
  expect(document.activeElement).toBe($("pay-address"));
});

it("checks a field that is left, unless nothing was typed", () => {
  const leave = (id: string) => $(id).dispatchEvent(new Event("blur"));
  leave("pay-address");
  leave("pay-amount");
  expect(error("pay-address")).toBe("");
  expect(error("pay-amount")).toBe("");

  enter("pay-address", ID);
  leave("pay-address");
  expect(error("pay-address")).toBe(
    "Enter another address: this is the wallet itself.",
  );
  enter("pay-address", "G");
  expect(error("pay-address")).toBe("");
});

it("asks to choose again when a choice is gone, until it is replaced", () => {
  enter("pay-token", xlm.address);
  read(wallet({ contacts: [], tokens: [usd] }));
  const gone =
    "The contact chosen before is no longer in your contacts. Choose who to pay again.";
  expect($("pay-to").value).toBe("other");
  expect($("pay-address-field").hidden).toBe(false);
  expect(error("pay-to")).toBe(gone);
  expect(error("pay-token")).toBe(
    "The token chosen before is not in this wallet. Choose one.",
  );

  // Only a valid address replaces the contact.
  enter("pay-address", "GABC");
  expect(error("pay-to")).toBe(gone);
  enter("pay-address", STRANGER);
  expect(error("pay-to")).toBe("");
});

it("leaves the lists alone while their choices are the same", () => {
  const options = [...$("pay-to").children, ...$("pay-token").children];
  expect(options.map(({ textContent }) => textContent)).toEqual([
    "Karim",
    "Nora",
    "Another address",
    "USD",
    "XLM",
  ]);
  enter("pay-to", SOON);
  read(wallet());
  const now = [...$("pay-to").children, ...$("pay-token").children];
  expect(now.every((option, index) => option === options[index])).toBe(true);
  expect($("pay-to").value).toBe(SOON);
});

it("fills the form in, clears its errors and tells the draft once", () => {
  const draft = vi.fn();
  $("pay-form").addEventListener("input", draft);
  enter("pay-to", "other");
  fields.check();
  draft.mockClear();
  fields.fill({ to: STRANGER, amount: "2.00", token: xlm.address });
  expect(draft).toHaveBeenCalledTimes(1);
  expect($("pay-to").value).toBe("other");
  expect($("pay-address").value).toBe(STRANGER);
  expect($("pay-address-field").hidden).toBe(false);
  expect(error("pay-address")).toBe("");
  expect(error("pay-amount")).toBe("");

  fields.fill({ to: KARIM, amount: "5.00", token: usd.address });
  expect($("pay-to").value).toBe(KARIM);
  expect($("pay-address").value).toBe("");
  expect($("pay-address-field").hidden).toBe(true);
  fields.clear();
  expect($("pay-amount").value).toBe("");
  expect($("pay-to").value).toBe(KARIM);
  expect($("pay-token").value).toBe(usd.address);
});
