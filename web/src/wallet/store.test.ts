// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import {
  forgetWallet,
  loadWallet,
  type SavedWallet,
  saveNewWallet,
  saveWallet,
} from "./store";

const wallet = (change: Partial<SavedWallet> = {}): SavedWallet => ({
  credential: { id: "id", publicKeySpki: "", registeredAt: "" },
  payerSecret: "payer",
  salt: "salt",
  activity: [],
  ...change,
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

it("removes only its own wallet", () => {
  saveNewWallet(wallet());
  forgetWallet(wallet({ payerSecret: "other" }));
  expect(loadWallet()).toEqual(wallet());
  forgetWallet(wallet());
  expect(loadWallet()).toBeNull();
});
