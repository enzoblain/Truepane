import { Keypair } from "@stellar/stellar-sdk/base";
import { beforeEach, expect, it, vi } from "vitest";
import { WalletError } from "./errors";
import { recoveryFile } from "./recovery-file";
import { createWallet, newWallet, offerRecovery, walletAddress } from "./setup";
import type { SavedWallet } from "./store";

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
  chain.submitClassic.mockResolvedValue("payee");
  chain.submitContractCall.mockResolvedValue("call");
});

const run = (saved: SavedWallet, save = () => {}) =>
  createWallet(saved, SITE, (step) => steps.push(step), save);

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

it("accepts an address the person already has", async () => {
  const saved = newWallet(CREDENTIAL);
  saved.ownRecovery = Keypair.random().publicKey();
  await run(saved);
  expect(saved.wallet).toBe(walletAddress(saved));
});
