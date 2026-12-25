import {
  Account,
  Asset,
  Keypair,
  Operation,
  SorobanDataBuilder,
} from "@stellar/stellar-sdk/base";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  latestLedger,
  lookUp,
  submitClassic,
  submitContractCall,
} from "./chain";
import type { WalletError } from "./errors";

const server = vi.hoisted(() => ({
  getAccount: vi.fn(),
  getLatestLedger: vi.fn(),
  getLedgerEntries: vi.fn(),
  getTransaction: vi.fn(),
  pollTransaction: vi.fn(),
  sendTransaction: vi.fn(),
  simulateTransaction: vi.fn(),
}));
vi.mock("@stellar/stellar-sdk/rpc", async (original) => ({
  ...(await original<typeof import("@stellar/stellar-sdk/rpc")>()),
  Server: class {
    constructor() {
      Object.assign(this, server);
    }
  },
}));

const payer = Keypair.random();
const LEDGER = { sequence: 7, closeTime: "70" };

beforeEach(() => {
  vi.useFakeTimers();
  server.getLedgerEntries.mockResolvedValue({ entries: [{}] });
  server.getAccount.mockResolvedValue(new Account(payer.publicKey(), "1"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

const submit = () =>
  submitClassic(payer, [
    Operation.payment({
      destination: payer.publicKey(),
      asset: Asset.native(),
      amount: "1",
    }),
  ]);

/** Runs a call to its end, waits included, and returns why it failed. */
async function failureOf(run: Promise<unknown>) {
  const failure = run.then(
    () => null,
    (error) => (error as WalletError).failure,
  );
  await vi.runAllTimersAsync();
  return failure;
}

it("returns the hash of a transaction that succeeded", async () => {
  server.sendTransaction.mockResolvedValue({ status: "PENDING" });
  server.pollTransaction.mockResolvedValue({ status: "SUCCESS" });
  const run = submit();
  await vi.runAllTimersAsync();
  await expect(run).resolves.toMatch(/^[0-9a-f]{64}$/);
});

it.each([
  ["the answer to the sending is lost", null, null],
  ["the result cannot be read", { status: "PENDING" }, null],
  ["it is still missing", { status: "PENDING" }, { status: "NOT_FOUND" }],
])("calls the outcome unknown when %s", async (_, sent, polled) => {
  for (const [mock, value] of [
    [server.sendTransaction, sent],
    [server.pollTransaction, polled],
  ] as const) {
    if (value) mock.mockResolvedValue(value);
    else mock.mockRejectedValue(new Error("offline"));
  }
  expect(await failureOf(submit())).toEqual({
    kind: "unknown-outcome",
    hash: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
});

it("gives the hash before sending, and sends nothing if it cannot be kept", async () => {
  server.simulateTransaction.mockResolvedValue({
    _parsed: true,
    id: "1",
    latestLedger: 1,
    events: [],
    minResourceFee: "1",
    transactionData: new SorobanDataBuilder(),
    result: { auth: [] },
  });
  server.sendTransaction.mockResolvedValue({ status: "PENDING" });
  server.pollTransaction.mockResolvedValue({ status: "SUCCESS" });
  const call = Operation.createStellarAssetContract({ asset: Asset.native() });

  await expect(
    submitContractCall(payer, call, () => {
      throw new Error("storage");
    }),
  ).rejects.toThrow("storage");
  expect(server.sendTransaction).not.toHaveBeenCalled();

  const record = vi.fn(() =>
    expect(server.sendTransaction).not.toHaveBeenCalled(),
  );
  const hash = await submitContractCall(payer, call, record);
  expect(record).toHaveBeenCalledWith(hash);
  expect(server.sendTransaction).toHaveBeenCalledTimes(1);
});

it("sends nothing when the simulation refuses the call", async () => {
  server.simulateTransaction.mockResolvedValue({
    _parsed: true,
    id: "1",
    latestLedger: 1,
    events: [],
    error: "HostError: Error(Contract, #147)",
  });
  const record = vi.fn();
  const call = Operation.createStellarAssetContract({ asset: Asset.native() });
  expect(
    await failureOf(submitContractCall(payer, call, record)),
  ).toMatchObject({ kind: "refused", error: { name: "WrongPayee" } });
  expect(record).not.toHaveBeenCalled();
  expect(server.sendTransaction).not.toHaveBeenCalled();
});

it("gives no hash for a transaction the network did not take", async () => {
  server.sendTransaction.mockResolvedValue({ status: "ERROR" });
  expect(await failureOf(submit())).toEqual({ kind: "failed" });
  server.sendTransaction.mockResolvedValue({ status: "TRY_AGAIN_LATER" });
  expect(await failureOf(submit())).toEqual({ kind: "network" });
});

it("names a transaction that failed on the network", async () => {
  server.sendTransaction.mockResolvedValue({ status: "PENDING" });
  server.pollTransaction.mockResolvedValue({
    status: "FAILED",
    resultXdr: { result: { type: "txFailed" } },
  });
  expect(await failureOf(submit())).toMatchObject({
    kind: "failed",
    hash: expect.any(String),
  });
});

it("asks a slow question again, alone, and takes the first answer", async () => {
  server.getLatestLedger
    .mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValueOnce(LEDGER);
  const read = latestLedger();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(server.getLatestLedger).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3_000);
  await expect(read).resolves.toEqual({ sequence: 7, time: 70 });
  expect(server.getLatestLedger).toHaveBeenCalledTimes(2);
});

it("gives up after the second failure", async () => {
  server.getLatestLedger.mockRejectedValue(new Error("429"));
  expect(await failureOf(latestLedger())).toEqual({ kind: "network" });
  expect(server.getLatestLedger).toHaveBeenCalledTimes(2);
});

it("looks up a transaction with the ledgers testnet remembers", async () => {
  server.getTransaction.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: 9,
    oldestLedger: 2,
    txHash: "a",
  });
  await expect(lookUp("a")).resolves.toEqual({
    status: "NOT_FOUND",
    latestLedger: 9,
    oldestLedger: 2,
  });
});
