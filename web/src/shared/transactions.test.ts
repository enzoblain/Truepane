import {
  Account,
  Contract,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { afterEach, expect, it, vi } from "vitest";
import { forcedResources } from "./forced.mjs";
import { XLM } from "./network.mjs";
import { buildTransaction } from "./transactions.mjs";

afterEach(() => vi.useRealTimers());

it("gives a transaction its fee and the lifetime of the caller", () => {
  vi.useFakeTimers({ now: 1_000_000 });
  const transaction = buildTransaction(
    TransactionBuilder,
    new Account(Keypair.random().publicKey(), "7"),
    [Operation.bumpSequence({ bumpTo: "9" })],
    { networkPassphrase: Networks.TESTNET, lifetime: 42 },
  );
  expect(transaction.fee).toBe("10000");
  expect(transaction.timeBounds?.maxTime).toBe("1042");
});

it("gives a refused call enough to reach the wallet's check", () => {
  const key = new Contract(XLM.address).getFootprint();
  const recorded = new SorobanDataBuilder();
  const forced = forcedResources(SorobanDataBuilder, recorded, [key]);
  expect(forced.resources).toMatchObject({
    instructions: 20_000_000,
    diskReadBytes: 5_000,
    writeBytes: 5_000,
  });
  expect(forced.resourceFee).toBe(5_000_000n);
});
