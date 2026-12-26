import { SorobanAuthorizationEntry } from "@stellar/stellar-sdk/xdr";
import { expect, it } from "vitest";
import shared from "../../../contracts/authorization-examples.json";
import { fromHex, toBase64Url } from "../spc/encoding";
import {
  authorizationHash,
  type PreparedCall,
  signedOperation,
} from "./authorization";
import { type OwnerCall, toOperation } from "./calls";

const { wallet, token, expires, assertion } = shared;

/** Reads a call of the shared file, whose large numbers are strings. */
function toCall(call: (typeof shared.examples)[number]["call"]): OwnerCall {
  const { to = "", name = "", address = "" } = call;
  switch (call.function) {
    case "transfer": {
      const usd = { address: token, currency: "USD", decimals: 7 };
      return { kind: "pay", token: usd, to, units: BigInt(call.amount ?? 0) };
    }
    case "add_contact": {
      const revision = BigInt(call.revision ?? 0);
      return { kind: "add-contact", name, address, revision };
    }
    default:
      throw new Error(`Unknown call: ${call.function}`);
  }
}

// The replay script's tests read the same file, so the two sides cannot drift.
it.each(shared.examples)("authorizes as the replay does: $name", (example) => {
  const entry = SorobanAuthorizationEntry.fromXdr(example.entryXdr, "base64");
  const { body } = toOperation(wallet, toCall(example.call));
  if (body.type !== "invokeHostFunction") throw new Error("Not a call");
  const func = body.value.hostFunction;
  expect(func.toXdr("base64")).toBe(
    // Both unions number a contract call 0, so their bytes are the same.
    entry.rootInvocation.function.toXdr("base64"),
  );
  expect(toBase64Url(authorizationHash(entry, expires))).toBe(
    example.challenge,
  );

  const signed = signedOperation({ func, entry } as PreparedCall, {
    clientDataJSON: new TextEncoder().encode(assertion.clientDataJson),
    authenticatorData: fromHex(assertion.authenticatorDataHex),
    signature: fromHex(assertion.derHex),
  });
  if (signed.body.type !== "invokeHostFunction") throw new Error("Not a call");
  expect(signed.body.value.auth.map((each) => each.toXdr("base64"))).toEqual([
    example.approvedXdr,
  ]);
});
