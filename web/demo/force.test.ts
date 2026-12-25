import {
  Account,
  Contract,
  type FeeBumpTransaction,
  Keypair,
  Operation,
  SorobanDataBuilder,
  StrKey,
  type Transaction,
} from "@stellar/stellar-sdk/base";
import { expect, it, vi } from "vitest";
import type { PreparedCall } from "../src/wallet/authorization";
import { sendWithoutSimulation } from "./force";

const server = vi.hoisted(() => ({
  getAccount: vi.fn(),
  getLedgerEntries: vi.fn(),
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
const operation = vi.hoisted(() => ({ signedOperation: vi.fn() }));
vi.mock("../src/wallet/authorization", () => operation);

const wallet = StrKey.encodeContract(new Uint8Array(32).fill(1));

it.each([
  ["missing from", []],
  ["already in", [new Contract(wallet).getFootprint()]],
])(
  "sends without simulating, the wallet being %s the simulation",
  async (_, known) => {
    const payer = Keypair.random();
    server.getLedgerEntries.mockResolvedValue({ entries: [{}] });
    server.getAccount.mockResolvedValue(new Account(payer.publicKey(), "1"));
    server.sendTransaction.mockResolvedValue({ status: "PENDING" });
    server.pollTransaction.mockResolvedValue({
      status: "FAILED",
      resultXdr: { result: { type: "txFailed" } },
    });
    operation.signedOperation.mockReturnValue(
      Operation.invokeContractFunction({
        contract: wallet,
        function: "transfer",
        args: [],
      }),
    );
    const recorded = vi.fn();
    await expect(
      sendWithoutSimulation(
        wallet,
        {
          resources: new SorobanDataBuilder().setReadOnly(known),
        } as PreparedCall,
        {} as never,
        payer,
        recorded,
      ),
    ).rejects.toMatchObject({ failure: { kind: "failed" } });
    expect(server.simulateTransaction).not.toHaveBeenCalled();
    expect(recorded).toHaveBeenCalledTimes(1);
    const sent: Transaction | FeeBumpTransaction =
      server.sendTransaction.mock.calls[0]?.[0];
    const { ext } = sent.toEnvelope().value.tx as never as {
      ext: { value: { resources: { footprint: { readOnly: unknown[] } } } };
    };
    expect(ext.value.resources.footprint.readOnly).toHaveLength(2);
  },
);
