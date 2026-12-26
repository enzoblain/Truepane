import {
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  scValToNative,
  type xdr,
} from "@stellar/stellar-sdk/base";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PLAIN_CODE_HASH } from "../src/shared/network.mjs";
import { toHex } from "../src/spc/encoding";
import { WalletError } from "../src/wallet/errors";
import { contractAddress } from "../src/wallet/setup";
import { openPrompt, openStranger, refill, setUp } from "./plain";
import type { Demo } from "./store";

/** Only the browser and testnet are fake. */
const spc = vi.hoisted(() => ({
  createPasskey: vi.fn(),
  PROMPT_TIMEOUT_MS: 180_000,
}));
const chain = vi.hoisted(() => ({
  balance: vi.fn(),
  codeExists: vi.fn(),
  contractExists: vi.fn(),
  submitClassic: vi.fn(),
  submitContractCall: vi.fn(),
}));
vi.mock("../src/spc/browser", () => spc);
vi.mock("../src/wallet/chain", () => chain);
vi.mock("../src/wallet/ledger", () => chain);
vi.mock("../src/wallet/transactions", () => chain);

const WALLET = "CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526";
const FULL = 10_000_000_000n;
/** The key is the last 65 of these bytes. */
const CREDENTIAL = {
  id: "AQID",
  publicKeySpki: Buffer.alloc(91, 4).toString("base64url"),
  registeredAt: "",
};
const payer = Keypair.random();
const USD = new Asset("USD", payer.publicKey());
const own = {
  wallet: WALLET,
  credential: { ...CREDENTIAL, id: "wallet" },
  payerSecret: payer.secret(),
  salt: "salt",
  activity: [],
};

/** What the fake testnet holds, and what it was asked to do. */
let contracts: Set<string>;
let balances: Map<string, bigint>;
let created: { address: string; code: string; args: unknown[] }[];
let minted: { to: string; units: bigint }[];
let demo: Demo;
const save = vi.fn();

/** Does what testnet would do with a call signed by the wallet's payer. */
async function execute(signer: Keypair, { body }: xdr.Operation) {
  expect(signer.publicKey()).toBe(payer.publicKey());
  if (body.type !== "invokeHostFunction") throw new Error(body.type);
  const call = body.value.hostFunction;
  if (call.type === "hostFunctionTypeCreateContractV2") {
    const { contractIdPreimage, executable, constructorArgs } = call.value;
    if (
      contractIdPreimage.type !== "contractIdPreimageFromAddress" ||
      executable.type !== "contractExecutableWasm"
    ) {
      throw new Error("Not a contract made from installed code");
    }
    const { address, salt } = contractIdPreimage.value;
    const id = contractAddress(Address.fromScAddress(address), salt.value);
    contracts.add(id);
    created.push({
      address: id,
      code: toHex(executable.value.value),
      args: constructorArgs.map((value) => scValToNative(value)),
    });
  } else if (call.type === "hostFunctionTypeInvokeContract") {
    const { contractAddress: token, functionName, args } = call.value;
    expect(Address.fromScAddress(token).toString()).toBe(
      USD.contractId(Networks.TESTNET),
    );
    expect(String(functionName)).toBe("mint");
    const [to, units] = args.map((value) => scValToNative(value));
    minted.push({ to, units });
    balances.set(to, (balances.get(to) ?? 0n) + units);
  }
  return "hash";
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("location", {
    hostname: "w.example",
    origin: "https://w.example",
  });
  contracts = new Set();
  balances = new Map([[WALLET, FULL]]);
  created = [];
  minted = [];
  demo = { wallet: WALLET, results: [] };
  spc.createPasskey.mockResolvedValue(CREDENTIAL);
  chain.codeExists.mockImplementation(async (code) => code === PLAIN_CODE_HASH);
  chain.contractExists.mockImplementation(async (id) => contracts.has(id));
  chain.balance.mockImplementation(async (token, account) => {
    expect(token).toBe(USD.contractId(Networks.TESTNET));
    return balances.get(account) ?? 0n;
  });
  chain.submitContractCall.mockImplementation(execute);
  chain.submitClassic.mockResolvedValue("hash");
});
afterEach(() => vi.unstubAllGlobals());

const run = () => setUp(own, demo, () => {}, save);

it("creates the ordinary account for its passkey, with as much money", async () => {
  const steps: string[] = [];
  await setUp(own, demo, (step) => steps.push(step), save);
  expect(created).toEqual([
    {
      address: demo.plain,
      code: PLAIN_CODE_HASH,
      args: [new Uint8Array(65).fill(4), "https://w.example", "w.example"],
    },
  ]);
  expect(minted).toEqual([{ to: demo.plain, units: FULL }]);
  expect(demo.credential).toEqual(CREDENTIAL);
  expect(steps.map((step) => step.slice(0, 11))).toEqual([
    "Confirm the",
    "Step 1 of 2",
    "Step 2 of 2",
  ]);
  // Once for the passkey, which has no other copy, and once at the end.
  expect(save).toHaveBeenCalledTimes(2);
});

it("finds the account again when the answer to its creation was lost", async () => {
  chain.submitContractCall.mockImplementationOnce(async (...call) => {
    await execute(...(call as Parameters<typeof execute>));
    throw new WalletError({ kind: "network" });
  });
  await expect(run()).rejects.toThrow("network");
  expect(demo.credential).toEqual(CREDENTIAL);
  expect(demo.plain).toBeUndefined();

  // A reload keeps only what was stored.
  demo = JSON.parse(JSON.stringify(demo));
  await run();
  expect(created.map(({ address }) => address)).toEqual([demo.plain]);
  expect(spc.createPasskey).toHaveBeenCalledTimes(1);
  expect(balances.get(demo.plain ?? "")).toBe(FULL);
});

it("creates nothing when the passkey prompt is closed", async () => {
  const closed = new DOMException("Closed", "NotAllowedError");
  spc.createPasskey.mockRejectedValue(closed);
  await expect(run()).rejects.toBe(closed);
  expect(demo).toEqual({ wallet: WALLET, results: [] });
  expect(chain.submitContractCall).not.toHaveBeenCalled();
});

it("stops when testnet no longer has the account's code", async () => {
  chain.codeExists.mockResolvedValue(false);
  await expect(run()).rejects.toMatchObject({
    failure: { kind: "code-missing" },
  });
  expect(chain.submitContractCall).not.toHaveBeenCalled();
});

it("issues exactly what each account lacks", async () => {
  const plain = contractAddress(
    Address.fromString(payer.publicKey()),
    new Uint8Array(32),
  );
  balances = new Map([
    [WALLET, FULL - 1n],
    [plain, 5_000_000_000n],
  ]);
  await refill(own, plain);
  expect(minted).toEqual([
    { to: WALLET, units: 1n },
    { to: plain, units: 5_000_000_000n },
  ]);
  // Both are full now, and one of them could hold even more.
  balances.set(WALLET, FULL + 1n);
  await refill(own, plain);
  expect(minted).toHaveLength(2);
});

it("refills the wallet alone before the ordinary account exists", async () => {
  balances.clear();
  await refill(own);
  expect(minted).toEqual([{ to: WALLET, units: FULL }]);
});

it("opens the stranger's account once, ready for the same dollars", async () => {
  await openStranger(own, demo, save);
  const [signer, operations] = chain.submitClassic.mock.calls[0] ?? [];
  expect(signer.publicKey()).toBe(payer.publicKey());
  expect(operations.map(Operation.fromXdrObject)).toMatchObject([
    { type: "createAccount", destination: demo.stranger },
    { type: "changeTrust", source: demo.stranger, line: USD },
  ]);
  expect(save).toHaveBeenCalledTimes(1);

  await openStranger(own, demo, save);
  expect(chain.submitClassic).toHaveBeenCalledTimes(1);
});

it("asks the ordinary passkey for a verified signature of the challenge", async () => {
  const bytes = (value: number) => new Uint8Array([value]).buffer;
  const get = vi.fn(
    async (_options: unknown): Promise<unknown> => ({
      response: {
        clientDataJSON: bytes(1),
        authenticatorData: bytes(2),
        signature: bytes(3),
      },
    }),
  );
  vi.stubGlobal("navigator", { credentials: { get } });
  expect(await openPrompt("BwcH", CREDENTIAL.id)).toEqual({
    clientDataJSON: new Uint8Array([1]),
    authenticatorData: new Uint8Array([2]),
    signature: new Uint8Array([3]),
  });
  expect(get).toHaveBeenCalledExactlyOnceWith({
    publicKey: {
      challenge: new Uint8Array([7, 7, 7]),
      rpId: "w.example",
      allowCredentials: [{ type: "public-key", id: new Uint8Array([1, 2, 3]) }],
      userVerification: "required",
      timeout: spc.PROMPT_TIMEOUT_MS,
    },
  });

  get.mockResolvedValue(null);
  await expect(openPrompt("BwcH", CREDENTIAL.id)).rejects.toThrow(
    "returned no passkey",
  );
});
