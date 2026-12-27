import { Keypair } from "@stellar/stellar-sdk/base";
import { expect, it } from "vitest";
import type { PreparedCall } from "../src/wallet/authorization";
import { contract } from "../src/wallet/test-address";
import { lie, planPayment, shownLines } from "./attack";

const KARIM = Keypair.random().publicKey();
const STRANGER = Keypair.random().publicKey();
const usd = {
  address: contract(2),
  currency: "USD",
  decimals: 7,
};
const wallet = {
  ledgerTime: 100,
  contacts: [{ name: "Karim", address: KARIM, activeAt: 50 }],
};
const linesIn = (mode: Parameters<typeof planPayment>[0]) =>
  shownLines(planPayment(mode, usd, KARIM, STRANGER), wallet);

it("pays what it says when healthy", () => {
  const { paid, shown } = planPayment("healthy", usd, KARIM, STRANGER);
  expect(paid).toEqual(shown);
  expect(paid).toMatchObject({ to: KARIM, units: 50_000_000n });
  expect(linesIn("healthy")).toMatchObject({
    payeeName: "Karim",
    total: { value: "5.00", currency: "USD" },
  });
});

it("asks for the same theft in both attacks, and hides it in one", () => {
  for (const mode of ["honest-dialog", "lying-dialog"] as const) {
    const { paid } = planPayment(mode, usd, KARIM, STRANGER);
    expect(paid).toMatchObject({ to: STRANGER, units: 5_000_000_000n });
  }
  expect(linesIn("honest-dialog")).toMatchObject({
    payeeName: STRANGER.slice(0, 28),
    total: { value: "500.00" },
    instrument: { details: STRANGER.slice(28) },
  });
  expect(linesIn("lying-dialog")).toEqual(linesIn("healthy"));
});

it("lies about the lines only, with the challenge of the real call", () => {
  const { paid } = planPayment("lying-dialog", usd, KARIM, STRANGER);
  const prepared = {
    call: paid,
    expires: 60,
    requested: { challenge: "real" },
  } as PreparedCall;
  const site = { origin: "https://w.example", rpId: "w.example", icon: "i" };
  const lying = lie(prepared, linesIn("lying-dialog"), site);
  expect(lying).toMatchObject({ call: paid, expires: 60 });
  expect(lying.requested).toMatchObject({
    challenge: "real",
    payeeName: "Karim",
    total: { value: "5.00" },
  });
});
