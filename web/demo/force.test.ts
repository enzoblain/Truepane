import {
  Account,
  Contract,
  type FeeBumpTransaction,
  Keypair,
  Operation,
  SorobanDataBuilder,
  type Transaction,
} from "@stellar/stellar-sdk/base";
import { expect, it, vi } from "vitest";
import type { PreparedCall } from "../src/wallet/authorization";
import { contract } from "../src/wallet/test-address";
import { server } from "../src/wallet/test-rpc";
import { sendWithoutSimulation } from "./force";

vi.mock("@stellar/stellar-sdk/rpc", async () =>
  (await import("../src/wallet/test-rpc")).rpcModule(),
);
const operation = vi.hoisted(() => ({ signedOperation: vi.fn() }));
vi.mock("../src/wallet/authorization", () => operation);

const wallet = contract(1);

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
