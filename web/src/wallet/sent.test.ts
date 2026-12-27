import { expect, it, vi } from "vitest";
import type { Lookup } from "./chain";
import {
  LIFETIME_LEDGERS,
  paymentKey,
  refuseTwin,
  resultOf,
  sameUnknown,
  settle,
} from "./sent";
import { type Activity, addActivity, type SavedWallet } from "./store";

const EXPIRES = 1_000;
const sent = (hash: string, result: Activity["result"] = "unknown") => ({
  label: "Pay 5.00 USD to Karim",
  hash,
  at: "2026-12-25T14:00:00.000Z",
  result,
  expires: EXPIRES,
  payment: "karim usd 50000000",
});
const missing = (latestLedger: number, oldestLedger = 1): Lookup => ({
  status: "NOT_FOUND",
  latestLedger,
  oldestLedger,
});

it.each([
  ["done", { ...missing(990), status: "SUCCESS" as const }],
  ["refused", { ...missing(990), status: "FAILED" as const }],
  ["unknown", missing(EXPIRES)],
  ["expired", missing(EXPIRES + 1)],
  ["expired", missing(EXPIRES + 1, EXPIRES - LIFETIME_LEDGERS)],
  // Testnet may have forgotten it, so its absence proves nothing.
  ["lost", missing(9_000, EXPIRES - LIFETIME_LEDGERS + 1)],
])("gives the result %s to %j", (result, lookup) => {
  expect(resultOf(sent("a"), lookup)).toBe(result);
});

it("never calls a transaction expired without knowing when it expires", () => {
  expect(resultOf({}, missing(9_000))).toBe("unknown");
});

it("looks up only what is unknown, and keeps what it cannot look up", async () => {
  const lookUp = vi.fn(async (hash: string) => {
    if (hash === "offline") throw new Error("No answer");
    return { ...missing(990), status: "SUCCESS" as const };
  });
  const settled = await settle(
    [sent("a"), sent("offline"), sent("b", "done")],
    lookUp,
  );
  expect(settled).toEqual([sent("a", "done")]);
  expect(lookUp.mock.calls).toEqual([["a"], ["offline"]]);
});

it("recognizes the same payment only while its result is unknown", () => {
  const token = { address: "usd", currency: "USD", decimals: 7 };
  const pay = (units: bigint) =>
    paymentKey({ kind: "pay", token, to: "karim", units });
  const activity = [sent("a")];
  expect(sameUnknown(activity, pay(50_000_000n))?.hash).toBe("a");
  expect(sameUnknown(activity, pay(50_000_001n))).toBeUndefined();
  expect(sameUnknown(activity, undefined)).toBeUndefined();
  expect(sameUnknown([sent("a", "expired")], pay(50_000_000n))).toBeUndefined();
});

it("refuses a payment that another tab made since the review started", () => {
  const arrived = [sent("a", "done")];
  const at = Date.parse(sent("a").at);
  const key = sent("a").payment;
  for (const since of [at - 1, at]) {
    expect(() => refuseTwin(arrived, key, since)).toThrow();
  }
  // Made before the review: asked for again on purpose.
  expect(() => refuseTwin(arrived, key, at + 1)).not.toThrow();
  // It may still arrive, whenever it was made.
  expect(() => refuseTwin([sent("a")], key, at + 1)).toThrow();
});

it("updates a transaction in place and never drops an unknown one", () => {
  const saved = { activity: [] as Activity[] } as SavedWallet;
  addActivity(saved, sent("first"));
  for (let index = 0; index < 30; index += 1) {
    addActivity(saved, sent(`later ${index}`, "done"));
  }
  expect(saved.activity).toHaveLength(21);
  expect(saved.activity.at(-1)).toEqual(sent("first"));
  addActivity(saved, sent("later 29", "refused"));
  expect(saved.activity).toHaveLength(21);
  expect(saved.activity[0]).toEqual(sent("later 29", "refused"));
});
