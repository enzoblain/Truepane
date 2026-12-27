// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import {
  type Activity,
  forgetActivity,
  forgetWallet,
  loadWallet,
  type SavedWallet,
  saveNewWallet,
  saveWallet,
  syncActivity,
} from "./store";

const wallet = (change: Partial<SavedWallet> = {}): SavedWallet => ({
  credential: { id: "id", publicKeySpki: "", registeredAt: "" },
  payerSecret: "payer",
  salt: "salt",
  activity: [],
  ...change,
});

const sent = (hash: string, result: Activity["result"] = "done"): Activity => ({
  label: "",
  hash,
  at: "",
  result,
});

beforeEach(() => localStorage.clear());

it("stores a first wallet, but never over another", () => {
  expect(saveNewWallet(wallet())).toBeNull();
  expect(saveNewWallet(wallet({ payerSecret: "other" }))).toBe(
    "wallet-replaced",
  );
  expect(loadWallet()).toEqual(wallet());
});

it("does not bring back a wallet that was removed", () => {
  expect(saveWallet(wallet())).toBe("wallet-replaced");
  expect(loadWallet()).toBeNull();
});

it("changes the salt only until the recovery is confirmed", () => {
  saveNewWallet(wallet());
  const confirmed = wallet({ salt: "new", savedRecovery: "G" });
  expect(saveWallet(confirmed)).toBeNull();
  // Another tab of the same creation confirmed another recovery key.
  const late = wallet({ salt: "late", savedRecovery: "G2" });
  expect(saveWallet(late)).toBe("wallet-replaced");
  expect(loadWallet()).toEqual(confirmed);
});

it.each<[string, Partial<SavedWallet>, Partial<SavedWallet>]>([
  ["finished", { savedRecovery: "G", wallet: "C" }, { savedRecovery: "G" }],
  ["finished, before recoveries were kept", { wallet: "C" }, {}],
  ["at its recovery key", { savedRecovery: "G" }, {}],
  ["at its own recovery", { ownRecovery: "G" }, { ownRecovery: "G2" }],
  ["at another kind", { ownRecovery: "G" }, { savedRecovery: "G" }],
  ["after a step", { activity: [sent("a")] }, { activity: [sent("b")] }],
])(
  "does not write over a creation that another tab left %s",
  (_, theirs, ours) => {
    saveNewWallet(wallet());
    expect(saveWallet(wallet(theirs))).toBeNull();
    expect(saveWallet(wallet(ours))).toBe("wallet-replaced");
    expect(loadWallet()).toEqual(wallet(theirs));
  },
);

it("takes in, adds to and forgets what another tab sent", () => {
  const stored = wallet({ wallet: "C", activity: [sent("a", "unknown")] });
  saveNewWallet(stored);
  const old = wallet({ wallet: "C" });
  syncActivity(old);
  expect(old).toEqual(stored);
  forgetActivity(wallet({ wallet: "C" }), "a");
  expect(loadWallet()?.activity).toEqual([]);
});

it("lets a full list drop its oldest known result, but no unknown one", () => {
  const known = Array.from({ length: 20 }, (_, index) => sent(`${index}`));
  saveNewWallet(wallet({ activity: known }));
  const next = [sent("new", "unknown"), ...known.slice(0, 19)];
  expect(saveWallet(wallet({ activity: next }))).toBeNull();
  expect(saveWallet(wallet({ activity: known }))).toBe("wallet-replaced");
});

it("removes only its own wallet", () => {
  saveNewWallet(wallet());
  forgetWallet(wallet({ payerSecret: "other" }));
  expect(loadWallet()).toEqual(wallet());
  forgetWallet(wallet());
  expect(loadWallet()).toBeNull();
});
