import {
  Asset,
  AuthImmutableFlag,
  Keypair,
  Networks,
  Operation,
} from "@stellar/stellar-sdk/base";
import { beforeEach, expect, it, vi } from "vitest";
import { WALLET_CODE_HASH, XLM } from "../shared/network.mjs";
import { WalletError } from "./errors";
import { recoveryFile } from "./recovery-file";
import { createWallet, newWallet, offerRecovery, walletAddress } from "./setup";
import type { SavedWallet } from "./store";
import { readOperation } from "./test-operations";

const chain = vi.hoisted(() => ({
  accountExists: vi.fn(),
  accountFlags: vi.fn(),
  balance: vi.fn(),
  contractExists: vi.fn(),
  fund: vi.fn(),
  submitClassic: vi.fn(),
  submitContractCall: vi.fn(),
  codeExists: vi.fn(),
}));
vi.mock("./chain", () => chain);
vi.mock("./ledger", () => chain);
vi.mock("./transactions", () => chain);

const SITE = { origin: "https://w.example", rpId: "w.example", icon: "i" };
/** The point is not checked before testnet. */
const CREDENTIAL = {
  id: "id",
  publicKeySpki: Buffer.alloc(91, 4).toString("base64url"),
  registeredAt: "",
};

/** The 1,000 test USD of a new wallet. */
const FULL = 10_000_000_000n;

/** What the fake testnet holds. */
let accounts: Set<string>;
let contracts: Set<string>;
let balances: Map<string, bigint>;
let steps: string[];
let recoveries: string[];

beforeEach(() => {
  vi.resetAllMocks();
  accounts = new Set();
  contracts = new Set();
  balances = new Map();
  steps = [];
  recoveries = [];
  chain.codeExists.mockResolvedValue(true);
  chain.accountExists.mockImplementation(async (id) => accounts.has(id));
  chain.accountFlags.mockResolvedValue(0);
  chain.contractExists.mockImplementation(async (id) => contracts.has(id));
  chain.balance.mockImplementation(
    async (token, id) => balances.get(`${token} ${id}`) ?? 0n,
  );
  chain.fund.mockImplementation(async (id) => {
    accounts.add(id);
  });
  // The other signer is the account that the transaction opens.
  chain.submitClassic.mockImplementation(async (_payer, _operations, keys) => {
    for (const key of keys) accounts.add(key.publicKey());
    return "payee";
  });
  chain.submitContractCall.mockResolvedValue("call");
});

/** A new wallet whose recovery key was confirmed. */
function confirmedWallet() {
  const saved = newWallet(CREDENTIAL);
  const { key, wallet } = offerRecovery(saved);
  saved.savedRecovery = key.publicKey();
  const payer = Keypair.fromSecret(saved.payerSecret).publicKey();
  const usd = new Asset("USD", payer);
  return { saved, wallet, recovery: key.publicKey(), payer, usd };
}

/** The operations of the transaction that opens Karim's account. */
const accountOperations = () =>
  chain.submitClassic.mock.calls[0]?.[1].map(Operation.fromXdrObject);

const run = (saved: SavedWallet, save = () => {}) =>
  createWallet(saved, SITE, (step) => steps.push(step), save);

it("locks the issuer before the USD exists, so that it can never be frozen", async () => {
  const { saved, payer, usd } = confirmedWallet();
  chain.accountFlags.mockImplementation(async (id) => (id === payer ? 0 : 4));
  await run(saved);
  const [signer, , keys] = chain.submitClassic.mock.calls[0] ?? [];
  expect(signer.publicKey()).toBe(payer);
  expect(accountOperations()).toMatchObject([
    { type: "setOptions", setFlags: AuthImmutableFlag },
    {
      type: "createAccount",
      destination: saved.karim,
      startingBalance: "10.0000000",
    },
    { type: "changeTrust", source: saved.karim, line: usd },
  ]);
  // No other source: the lock is set on the issuer, which pays.
  expect(accountOperations()[0]).not.toHaveProperty("source");
  expect(keys.map((key: Keypair) => key.publicKey())).toEqual([saved.karim]);
  // The lock comes first: the token is created and issued afterwards.
  expect(chain.submitClassic.mock.invocationCallOrder[0]).toBeLessThan(
    chain.submitContractCall.mock.invocationCallOrder[0] ?? 0,
  );
});

it("does not lock an issuer twice, which testnet would refuse", async () => {
  const { saved, payer } = confirmedWallet();
  chain.accountFlags.mockImplementation(async (id) =>
    id === payer ? AuthImmutableFlag : 0,
  );
  await run(saved);
  expect(accountOperations()).toMatchObject([
    { type: "createAccount" },
    { type: "changeTrust" },
  ]);
});

it("creates the USD, then the wallet with every setting, then funds it", async () => {
  const { saved, wallet, recovery, payer, usd } = confirmedWallet();
  await run(saved);
  const token = usd.contractId(Networks.TESTNET);
  const calls = chain.submitContractCall.mock.calls;
  expect(calls.map(([signer]) => signer.publicKey())).toEqual(
    Array(3).fill(payer),
  );
  expect(calls.map(([, operation]) => readOperation(operation))).toEqual([
    { kind: "create-token", asset: usd.toString() },
    {
      kind: "create",
      address: wallet,
      code: WALLET_CODE_HASH,
      args: [
        new Uint8Array(65).fill(4),
        { origin: SITE.origin, rp_id: SITE.rpId, icon: SITE.icon },
        [
          { address: token, currency: "USD" },
          { address: XLM.address, currency: "XLM" },
        ],
        recovery,
        60n,
        86_400n,
      ],
    },
    { kind: "call", contract: token, name: "mint", args: [wallet, FULL] },
  ]);
  expect(chain.fund.mock.calls).toEqual([[payer], [wallet]]);
});

it("gives nothing more to a wallet that already holds something", async () => {
  const { saved, wallet, usd } = confirmedWallet();
  balances.set(`${usd.contractId(Networks.TESTNET)} ${wallet}`, 1n);
  balances.set(`${XLM.address} ${wallet}`, 1n);
  await run(saved);
  // The token and the wallet, without a mint.
  expect(chain.submitContractCall).toHaveBeenCalledTimes(2);
  expect(chain.fund).toHaveBeenCalledTimes(1);
});

it("waits for the USD in flight before it says what failed", async () => {
  const { saved } = confirmedWallet();
  const refusal = new WalletError({ kind: "friendbot" });
  chain.fund.mockImplementation(async (id) => {
    if (id === walletAddress(saved)) throw refusal;
    accounts.add(id);
  });
  let issue = (_hash: string) => {};
  chain.submitContractCall.mockImplementation((_, operation) =>
    readOperation(operation).kind === "call"
      ? new Promise((resolve) => {
          issue = resolve;
        })
      : Promise.resolve("call"),
  );
  const failed = vi.fn();
  const creation = run(saved).catch(failed);
  await vi.waitFor(() => expect(chain.fund).toHaveBeenCalledTimes(2));
  await new Promise((resolve) => setTimeout(resolve, 5));
  // Resumed now, the creation would find no USD and issue it again.
  expect(failed).not.toHaveBeenCalled();
  issue("mint");
  await creation;
  expect(failed).toHaveBeenCalledExactlyOnceWith(refusal);
  expect(saved.activity[0]?.hash).toBe("mint");
  expect(saved.wallet).toBeUndefined();
});

it("stops when testnet no longer has the wallet's code", async () => {
  const { saved } = confirmedWallet();
  chain.codeExists.mockImplementation(
    async (code) => code !== WALLET_CODE_HASH,
  );
  await expect(run(saved)).rejects.toMatchObject({
    failure: { kind: "code-missing" },
  });
  expect(chain.fund).not.toHaveBeenCalled();
});

it("does not create a wallet before its recovery key is confirmed", async () => {
  const saved = newWallet(CREDENTIAL);
  offerRecovery(saved);
  await expect(run(saved)).rejects.toThrow("not confirmed");
  expect(steps).toEqual([]);
  expect(chain.fund).not.toHaveBeenCalled();
  expect(chain.submitContractCall).not.toHaveBeenCalled();
});

it("offers a new key and a new address when the last one was not confirmed", () => {
  const saved = newWallet(CREDENTIAL);
  const lost = offerRecovery(saved);
  const next = offerRecovery(saved);
  expect(next.key.publicKey()).not.toBe(lost.key.publicKey());
  expect(next.wallet).not.toBe(lost.wallet);
  expect(walletAddress(saved)).toBe(next.wallet);
});

it("puts the key and the wallet's address in the recovery file only", () => {
  const saved = newWallet(CREDENTIAL);
  const { key, wallet } = offerRecovery(saved);
  const file = recoveryFile(wallet, key);
  for (const text of [wallet, key.publicKey(), key.secret()]) {
    expect(file).toContain(text);
  }
  expect(JSON.stringify(saved)).not.toContain(key.secret());
});

it("resumes at the step that failed, with the same address and key", async () => {
  const saved = newWallet(CREDENTIAL);
  const { key, wallet } = offerRecovery(saved);
  saved.savedRecovery = key.publicKey();
  chain.submitContractCall.mockImplementation(async (_, operation) => {
    recoveries.push(operation.body?.type ?? "");
    if (recoveries.length === 1) return "token";
    throw new WalletError({ kind: "network" });
  });
  await expect(run(saved)).rejects.toThrow("network");
  expect(steps).toEqual(["account", "payee", "token", "wallet"]);
  expect(saved.wallet).toBeUndefined();

  // A reload keeps only what was stored.
  const resumed: SavedWallet = JSON.parse(JSON.stringify(saved));
  contracts.add(wallet);
  chain.contractExists.mockResolvedValue(true);
  chain.submitContractCall.mockReset().mockResolvedValue("mint");
  await run(resumed);
  expect(resumed.wallet).toBe(wallet);
  // Only the mint was left to send: nothing was created twice.
  expect(chain.submitContractCall).toHaveBeenCalledTimes(1);
  expect(chain.submitClassic).toHaveBeenCalledTimes(1);
  expect(resumed.activity.map(({ hash }) => hash)).toEqual([
    "mint",
    "token",
    "payee",
  ]);
});

it("opens Karim's account again when testnet no longer has it", async () => {
  const { saved } = confirmedWallet();
  const erased = Keypair.random().publicKey();
  saved.karim = erased;
  await run(saved);
  expect(chain.submitClassic).toHaveBeenCalledTimes(1);
  expect(saved.karim).not.toBe(erased);
  expect(accounts).toContain(saved.karim);
});

it("keeps Karim's account when testnet has it", async () => {
  const { saved } = confirmedWallet();
  const karim = Keypair.random().publicKey();
  saved.karim = karim;
  accounts.add(karim);
  await run(saved);
  expect(chain.submitClassic).not.toHaveBeenCalled();
  expect(saved.karim).toBe(karim);
});

it("draws the salt of each wallet at random", () => {
  const random = vi.spyOn(crypto, "getRandomValues");
  const saved = newWallet(CREDENTIAL);
  const drawn = () =>
    random.mock.results.map(({ value }) =>
      Buffer.from(value).toString("base64url"),
    );
  expect(drawn()).toContain(saved.salt);
  offerRecovery(saved);
  expect(drawn()).toContain(saved.salt);
  expect(Buffer.from(saved.salt, "base64url")).toHaveLength(32);
  random.mockRestore();
});

it("accepts an address the person already has", async () => {
  const saved = newWallet(CREDENTIAL);
  saved.ownRecovery = Keypair.random().publicKey();
  // It goes before a key made by the page.
  saved.savedRecovery = Keypair.random().publicKey();
  await run(saved);
  expect(saved.wallet).toBe(walletAddress(saved));
  const [, creation] = chain.submitContractCall.mock.calls[1] ?? [];
  expect(readOperation(creation)).toMatchObject({
    args: { 3: saved.ownRecovery },
  });
});
