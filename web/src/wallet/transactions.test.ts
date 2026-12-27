import {
  Account,
  Asset,
  Keypair,
  Operation,
  SorobanDataBuilder,
} from "@stellar/stellar-sdk/base";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WalletError } from "./errors";
import { server } from "./test-rpc";
import { submitClassic, submitContractCall } from "./transactions";

vi.mock("@stellar/stellar-sdk/rpc", async () =>
  (await import("./test-rpc")).rpcModule(),
);

const payer = Keypair.random();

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

it("signs a transaction that the network may include for a minute", async () => {
  server.sendTransaction.mockResolvedValue({ status: "PENDING" });
  server.pollTransaction.mockResolvedValue({ status: "SUCCESS" });
  const now = Math.floor(Date.now() / 1000);
  expect(await failureOf(submit())).toBeNull();
  const [sent] = server.sendTransaction.mock.calls[0] ?? [];
  expect(Number(sent.timeBounds.maxTime)).toBe(now + 60);
  expect(sent.signatures).toHaveLength(1);
  expect(payer.verify(sent.hash(), sent.signatures[0].signature)).toBe(true);
  // Looked up until it can no longer be included, and a little after.
  expect(server.pollTransaction.mock.calls[0]?.[1]).toMatchObject({
    attempts: 75,
  });
});

it("stops waiting for a result after two and a half minutes", async () => {
  server.sendTransaction.mockResolvedValue({ status: "PENDING" });
  server.pollTransaction.mockReturnValue(new Promise(() => {}));
  const failed = vi.fn();
  submit().catch(failed);
  await vi.advanceTimersByTimeAsync(149_999);
  expect(failed).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(failed.mock.calls[0]?.[0].failure).toMatchObject({
    kind: "unknown-outcome",
  });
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
  server.sendTransaction.mockClear();
  server.sendTransaction.mockResolvedValue({ status: "TRY_AGAIN_LATER" });
  expect(await failureOf(submit())).toEqual({ kind: "network" });
  expect(server.sendTransaction).toHaveBeenCalledTimes(6);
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
