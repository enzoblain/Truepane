import {
  Asset,
  hash,
  Keypair,
  Networks,
  StrKey,
  scValToNative,
} from "@stellar/stellar-sdk/base";
import { expect, it } from "vitest";
import examples from "../../../contracts/dialog-examples.json";
import { generateAssertion, generateKeys } from "../spc/test-assertion";
import { authorizationHash, signatureValue } from "./authorization";
import { constructorArgs } from "./setup";
import { unsignedTransfer } from "./test-authorization";

const wallet = StrKey.encodeContract(new Uint8Array(32).fill(1));
const token = StrKey.encodeContract(new Uint8Array(32).fill(2));

const entry = (nonce: bigint) => unsignedTransfer(wallet, token, nonce);

it("signs the nonce and the expiration", () => {
  const first = authorizationHash(entry(1n), 100);
  expect(first).toHaveLength(32);
  expect(authorizationHash(entry(1n), 100)).toEqual(first);
  expect(authorizationHash(entry(2n), 100)).not.toEqual(first);
  expect(authorizationHash(entry(1n), 101)).not.toEqual(first);
});

it.each(examples.accepted)(
  "encodes the signature the contract reads: $name",
  async ({ fields, text }) => {
    const keys = await generateKeys();
    const { assertion } = await generateAssertion(fields, { text, keys });
    const value = signatureValue(assertion);
    expect(value.type).toBe("scvMap");

    const decoded = scValToNative(value);
    expect(Object.keys(decoded)).toEqual([
      "authenticator_data",
      "client_data_json",
      "signature",
    ]);
    expect(new TextDecoder().decode(decoded.client_data_json)).toBe(text);
    expect(decoded.signature).toHaveLength(64);

    // What the network checks: SHA-256(authenticatorData || SHA-256(text)).
    const signed = new Uint8Array([
      ...decoded.authenticator_data,
      ...hash(decoded.client_data_json),
    ]);
    await expect(
      crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        keys.publicKey,
        new Uint8Array(decoded.signature),
        signed,
      ),
    ).resolves.toBe(true);
  },
);

it("gives the constructor the key, the site and both tokens", async () => {
  const { assertion: _, publicKeySpki } = await generateAssertion(
    examples.accepted[0]?.fields as never,
  );
  const { origin, rpId, icon } = {
    origin: "https://wallet.example",
    rpId: "wallet.example",
    icon: "https://wallet.example/instrument.png",
  };
  const recovery = Keypair.random().publicKey();
  const usd = new Asset("USD", recovery).contractId(Networks.TESTNET);
  const args = constructorArgs(
    {
      id: "",
      publicKeySpki: Buffer.from(publicKeySpki).toString("base64url"),
      registeredAt: "",
    },
    { origin, rpId, icon },
    usd,
    recovery,
  ).map((value) => scValToNative(value));
  expect(args[0]).toHaveLength(65);
  expect(args[0][0]).toBe(4);
  expect(args[1]).toEqual({ icon, origin, rp_id: rpId });
  expect(args[2]).toMatchObject([
    { address: usd, currency: "USD" },
    { currency: "XLM" },
  ]);
  expect(args.slice(3)).toEqual([recovery, 60n, 86_400n]);
});
