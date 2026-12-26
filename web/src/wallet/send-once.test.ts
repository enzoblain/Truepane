import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WalletError } from "./errors";
import { type SendSteps, sendOnce } from "./send-once";
import { installLocks } from "./test-locks";

const HASH = "cd".repeat(32);
const token = { address: "token", currency: "USD", decimals: 7 };
const prepared = {
  call: { kind: "pay", token, to: "karim", units: 1n } as const,
  expires: 160,
};

let locks: ReturnType<typeof installLocks>;
/** Each step, in the order it ran, and whether the lock was held. */
let ran: string[];

beforeEach(() => {
  locks = installLocks();
  ran = [];
});
afterEach(() => vi.unstubAllGlobals());

/** Pays with steps that only note that they ran, except the given ones. */
function pay(changes: Partial<SendSteps<string>> = {}) {
  const note = (step: string) => {
    ran.push(locks.held.size ? `${step}, locked` : step);
  };
  return sendOnce("Pay", prepared, {
    payingFrom: "wallet",
    refuseReplaced: () => note("refuse replaced"),
    refuseTwin: () => note("refuse twin"),
    sign: async () => {
      note("sign");
      return "signed";
    },
    send: async (_, beforeSend) => {
      beforeSend(HASH);
      note("send");
      return HASH;
    },
    record: ({ result }) => note(`record ${result}`),
    conclude: ({ result }) => note(`conclude ${result}`),
    forget: () => note("forget"),
    ...changes,
  });
}

/** Sends, then fails as testnet can. */
const failing = (error: unknown): Partial<SendSteps<string>> => ({
  send: async (_, beforeSend) => {
    beforeSend(HASH);
    throw error;
  },
});

const BEFORE_DIALOG = ["refuse replaced, locked", "refuse twin, locked"];
const BEFORE_RESULT = [
  ...BEFORE_DIALOG,
  "sign, locked",
  "refuse twin, locked",
  "record unknown, locked",
];

it("checks, signs, checks again, records, then sends, under one lock", async () => {
  expect(await pay()).toEqual({ outcome: "done", hash: HASH });
  expect(ran).toEqual([...BEFORE_RESULT, "send, locked", "conclude done"]);
});

it("takes no lock for a call that is no payment", async () => {
  locks.otherTabPays("wallet");
  expect(await pay({ payingFrom: null })).toMatchObject({ outcome: "done" });
  expect(await pay()).toMatchObject({ outcome: "unsent" });
});

it("sends nothing that could not be recorded", async () => {
  const error = new WalletError({ kind: "storage" });
  const record = () => {
    throw error;
  };
  expect(await pay({ record })).toEqual({ outcome: "unsent", error });
  expect(ran).not.toContain("send, locked");
});

it.each([
  [{ kind: "network" }, "unsent", ["forget"]],
  [{ kind: "failed", hash: HASH }, "refused", ["conclude refused"]],
  [{ kind: "unknown-outcome", hash: HASH }, "unknown", []],
] as const)("stores what %j proves", async (failure, outcome, after) => {
  const error = new WalletError(failure);
  expect(await pay(failing(error))).toMatchObject({ outcome, error });
  expect(ran).toEqual([...BEFORE_RESULT, ...after]);
});

it("proves nothing from an unexpected error after sending", async () => {
  const error = new TypeError("bug");
  const ending = await pay(failing(error));
  expect(ending).toEqual({ outcome: "unknown", hash: HASH, error });
  expect(ran).toEqual(BEFORE_RESULT);
});

it("reports a payment that was sent even if its result is not stored", async () => {
  const conclude = () => {
    throw new WalletError({ kind: "storage" });
  };
  expect(await pay({ conclude })).toEqual({ outcome: "done", hash: HASH });
});
