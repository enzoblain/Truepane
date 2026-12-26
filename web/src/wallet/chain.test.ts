import {
  Address,
  Keypair,
  nativeToScVal,
  type Operation,
  StrKey,
  type Transaction,
} from "@stellar/stellar-sdk/base";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fromHex } from "../spc/encoding";
import { lookUp, readWallet } from "./chain";
import { WALLET_CODE_HASH } from "./network";

const server = vi.hoisted(() => ({
  getLatestLedger: vi.fn(),
  getLedgerEntries: vi.fn(),
  getTransaction: vi.fn(),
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

const contract = (byte: number) =>
  StrKey.encodeContract(new Uint8Array(32).fill(byte));
const ID = contract(1);
const TOKEN = contract(2);
const KARIM = Keypair.random().publicKey();
const OWNER = new Uint8Array(65).fill(4);
const address = (value: string) => Address.fromString(value);

/** What each function of the wallet and of its token answers. */
let answers: Record<string, unknown>;

/** The ledger entry of a contract that runs this code. */
const instanceOf = (codeHash: string) => ({
  entries: [
    {
      val: {
        type: "contractData",
        value: {
          val: {
            type: "scvContractInstance",
            value: {
              executable: {
                type: "contractExecutableWasm",
                wasmHash: { toXdr: () => fromHex(codeHash) },
              },
            },
          },
        },
      },
    },
  ],
});

function functionOf(transaction: Transaction): string {
  const { func } = transaction.operations[0] as Operation.InvokeHostFunction;
  if (func.type !== "hostFunctionTypeInvokeContract")
    throw new Error(func.type);
  return String(func.value.functionName);
}

beforeEach(() => {
  answers = {
    config: {
      contact_delay: 60n,
      owner: OWNER,
      recovery: address(KARIM),
      recovery_delay: 86_400n,
      site: { icon: "i", origin: "https://w.example", rp_id: "w.example" },
      tokens: [
        {
          address: address(TOKEN),
          currency: "USD",
          decimals: nativeToScVal(7, { type: "u32" }),
        },
      ],
    },
    contacts: [{ active_at: 90n, address: address(KARIM), name: "Karim" }],
    contacts_revision: 3n,
    recovery: null,
    balance: 5n,
  };
  server.getLedgerEntries.mockResolvedValue(instanceOf(WALLET_CODE_HASH));
  server.getLatestLedger.mockResolvedValue({ sequence: 7, closeTime: "70" });
  server.simulateTransaction.mockImplementation(async (transaction) => ({
    _parsed: true,
    events: [],
    result: { retval: nativeToScVal(answers[functionOf(transaction)]) },
  }));
});
afterEach(() => vi.resetAllMocks());

it("reads a wallet in the terms of the page", async () => {
  await expect(readWallet(ID)).resolves.toMatchObject({
    id: ID,
    ledgerTime: 70,
    site: { origin: "https://w.example", rpId: "w.example", icon: "i" },
    tokens: [{ address: TOKEN, currency: "USD", decimals: 7, balance: 5n }],
    contacts: [{ name: "Karim", address: KARIM, activeAt: 90 }],
    revision: 3n,
    contactDelay: 60,
    recoveryAddress: KARIM,
    recoveryDelay: 86_400,
    recovery: null,
  });
  answers.recovery = { ready_at: 99n, to: address(KARIM) };
  const { owner, recovery } = await readWallet(ID);
  expect(recovery).toEqual({ to: KARIM, readyAt: 99n });
  expect([...owner]).toEqual([...OWNER]);
});

it.each([
  ["wallet-missing", { entries: [] }],
  ["not-a-wallet", instanceOf("ab".repeat(32))],
])("asks nothing more of what is not a wallet: %s", async (kind, entries) => {
  server.getLedgerEntries.mockResolvedValue(entries);
  await expect(readWallet(ID)).rejects.toMatchObject({ failure: { kind } });
  expect(server.simulateTransaction).not.toHaveBeenCalled();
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
