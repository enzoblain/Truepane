import { describe, expect, it } from "vitest";
import examples from "../../../contracts/dialog-examples.json";
import { amountText, parseAmount } from "./amount";
import type { OwnerCall, Token } from "./calls";
import { type Contact, dialogLines, paymentFields } from "./display";

const USD: Token = { address: "", currency: "USD", decimals: 7 };
const NOW = 1_798_000_000;
const karim: Contact = {
  name: examples.contact.name,
  address: examples.contact.address,
  activeAt: NOW,
};

/** Reads a call of the shared file, whose large numbers are strings. */
function toCall(call: (typeof examples.accepted)[number]["call"]): OwnerCall {
  const { to = "", address = "", name = karim.name } = call;
  const revision = BigInt(call.revision ?? 0);
  switch (call.function) {
    case "transfer":
      return { kind: "pay", token: USD, to, units: BigInt(call.amount ?? 0) };
    case "add_contact":
      return { kind: "add-contact", name, address, revision };
    case "remove_contact":
      return { kind: "remove-contact", name, address, revision };
    case "cancel_recovery":
      return {
        kind: "cancel-recovery",
        to,
        readyAt: BigInt(call.readyAt ?? 0),
      };
    default:
      throw new Error(`Unknown call: ${call.function}`);
  }
}

// The contract's tests read the same file, so the two sides cannot drift.
it.each(examples.accepted)("expects the lines of: $name", (example) => {
  const lines = dialogLines(toCall(example.call), [karim], NOW);
  const { challenge, origin, rpId, instrument } = example.fields;
  expect(
    paymentFields(lines, { origin, rpId, icon: instrument.icon }, challenge),
  ).toEqual(example.fields);
});

it("shows a contact by address until its delay has passed", () => {
  const call: OwnerCall = {
    kind: "pay",
    token: USD,
    to: karim.address,
    units: 1n,
  };
  expect(dialogLines(call, [karim], NOW - 1)).toMatchObject({
    payeeName: karim.address.slice(0, 28),
    instrument: { details: karim.address.slice(28) },
  });
  expect(dialogLines(call, [karim], NOW).payeeName).toBe("Karim");
});

describe("amounts", () => {
  it.each([
    [0n, 7, "0.00"],
    [5n, 0, "5.00"],
    [15n, 1, "1.50"],
    [10_000_000_000n, 7, "1000.00"],
  ])("writes %s units with %s decimals", (units, decimals, text) => {
    expect(amountText(units, decimals)).toBe(text);
  });

  it.each([
    ["5", 50_000_000n],
    ["5.00", 50_000_000n],
    [" 1 000.5 ", 10_005_000_000n],
    [".5", 5_000_000n],
    ["0.0000001", 1n],
  ])("reads %j", (text, units) => {
    expect(parseAmount(text, 7)).toEqual({ ok: true, units });
  });

  it.each(["", ".", "0", "0.00", "-5", "5,00", "1e3", "0x5", "0.00000001"])(
    "refuses %j",
    (text) => {
      expect(parseAmount(text, 7).ok).toBe(false);
    },
  );
});
