/** The replay authorizes a call exactly as the web app does. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  address,
  authorization,
  challengeOf,
  text,
  transfer,
  u64,
  withSignature,
} from "../src/calls.mjs";

// The web app's tests read the same file, so the two sides cannot drift.
const shared = JSON.parse(
  readFileSync(
    new URL("../../contracts/authorization-examples.json", import.meta.url),
    "utf8",
  ),
);
const { wallet, token, nonce, expires, assertion } = shared;

/** Reads a call of the shared file, whose large numbers are strings. */
function toCall(call) {
  switch (call.function) {
    case "transfer":
      return transfer(token, wallet, call.to, BigInt(call.amount));
    case "add_contact":
      return {
        contract: wallet,
        name: "add_contact",
        args: [text(call.name), address(call.address), u64(call.revision)],
      };
    default:
      throw new Error(`Unknown call: ${call.function}`);
  }
}

for (const { name, call, ...expected } of shared.examples) {
  test(`authorizes as the web app does: ${name}`, () => {
    const entry = authorization(wallet, toCall(call), BigInt(nonce), expires);
    assert.equal(entry.toXdr("base64"), expected.entryXdr);
    assert.equal(challengeOf(entry), expected.challenge);
    const approved = withSignature(entry, {
      authenticatorData: Buffer.from(assertion.authenticatorDataHex, "hex"),
      clientDataJSON: Buffer.from(assertion.clientDataJson),
      signature: Buffer.from(assertion.rawHex, "hex"),
    });
    assert.equal(approved.toXdr("base64"), expected.approvedXdr);
  });
}
