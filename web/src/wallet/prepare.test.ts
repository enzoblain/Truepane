import {
  Account,
  Address,
  Keypair,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import {
  InvokeContractArgs,
  ScVal,
  SorobanAddressCredentials,
  SorobanAuthorizationEntry,
  SorobanAuthorizedFunction,
  SorobanAuthorizedInvocation,
  SorobanCredentials,
} from "@stellar/stellar-sdk/xdr";
import { beforeEach, expect, it, vi } from "vitest";
import { toBase64Url } from "../spc/encoding";
import { generateAssertion, generateKeys } from "../spc/test-assertion";
import { authorizationHash, prepareCall, submitCall } from "./authorization";
import { type OwnerCall, toOperation } from "./calls";
import type { WalletState } from "./chain";
import { NETWORK_PASSPHRASE } from "./network";

const chain = vi.hoisted(() => ({
  latestLedger: vi.fn(),
  simulate: vi.fn(),
  submitContractCall: vi.fn(),
}));
vi.mock("./ledger", () => chain);
vi.mock("./transactions", () => chain);

const contract = (byte: number) =>
  StrKey.encodeContract(new Uint8Array(32).fill(byte));
const KARIM = Keypair.random().publicKey();
const usd = { address: contract(2), currency: "USD", decimals: 7 };
const wallet: WalletState = {
  id: contract(1),
  ledgerTime: 0,
  owner: new Uint8Array(65),
  site: {
    origin: "https://wallet.example",
    rpId: "wallet.example",
    icon: "https://wallet.example/instrument.png",
  },
  tokens: [{ ...usd, balance: 100_0000000n }],
  contacts: [{ name: "Karim", address: KARIM, activeAt: 500 }],
  revision: 1n,
  contactDelay: 60,
  recoveryAddress: KARIM,
  recoveryDelay: 86_400,
  recovery: null,
};
const pay: OwnerCall = { kind: "pay", token: usd, to: KARIM, units: 50000000n };

function entryFor(address: string): SorobanAuthorizationEntry {
  return new SorobanAuthorizationEntry({
    credentials: SorobanCredentials.sorobanCredentialsAddressV2(
      new SorobanAddressCredentials({
        address: Address.fromString(address).toScAddress(),
        nonce: 9n,
        signatureExpirationLedger: 0,
        signature: ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new SorobanAuthorizedInvocation({
      function:
        SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new InvokeContractArgs({
            contractAddress: Address.fromString(usd.address).toScAddress(),
            functionName: "transfer",
            args: [],
          }),
        ),
      subInvocations: [],
    }),
  });
}

function answer(entries: SorobanAuthorizationEntry[], time = 1_000) {
  const transaction = new TransactionBuilder(new Account(KARIM, "0"), {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(toOperation(wallet.id, pay))
    .setTimeout(60)
    .build();
  chain.simulate.mockResolvedValue({
    transaction,
    result: { result: { auth: entries } },
  });
  chain.latestLedger.mockResolvedValue({ sequence: 1_000, time });
}

beforeEach(() => vi.resetAllMocks());

it("asks the dialog to sign this call until ledger + 60", async () => {
  answer([entryFor(wallet.id)]);
  const prepared = await prepareCall(wallet, pay);
  expect(prepared.expires).toBe(1_060);
  expect(prepared.requested.challenge).toBe(
    toBase64Url(authorizationHash(entryFor(wallet.id), 1_060)),
  );
  expect(prepared.lines.payeeName).toBe("Karim");
  expect(prepared.lines.total).toEqual({ value: "5.00", currency: "USD" });
});

it("shows the address while the ledger says the contact is pending", async () => {
  answer([entryFor(wallet.id)], 499);
  const { lines } = await prepareCall(wallet, pay);
  expect(lines.payeeName).toBe(KARIM.slice(0, 28));
});

it.each([
  ["no authorization", []],
  ["two authorizations", [entryFor(wallet.id), entryFor(wallet.id)]],
  ["the authorization of another contract", [entryFor(contract(3))]],
])("refuses a simulation that asks for %s", async (_, entries) => {
  answer(entries);
  await expect(prepareCall(wallet, pay)).rejects.toMatchObject({
    failure: { kind: "failed" },
  });
});

it("sends the signed entry, and passes on the hook that records it", async () => {
  answer([entryFor(wallet.id)]);
  const prepared = await prepareCall(wallet, pay);
  const { assertion } = await generateAssertion(prepared.requested, {
    keys: await generateKeys(),
  });
  const payer = Keypair.random();
  const record = vi.fn();
  await submitCall(prepared, assertion, payer, record);
  const [usedPayer, operation, beforeSend] =
    chain.submitContractCall.mock.calls[0] ?? [];
  expect(usedPayer).toBe(payer);
  expect(beforeSend).toBe(record);
  const { auth } = operation.body.value;
  expect(auth).toHaveLength(1);
  expect(auth[0].credentials.value).toMatchObject({
    nonce: 9n,
    signatureExpirationLedger: 1_060,
  });
  expect(auth[0].credentials.value.signature.type).toBe("scvMap");
});
