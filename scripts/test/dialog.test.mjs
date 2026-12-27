/** Keeps the generated text identical to the one the contract accepts. */
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { toLowS } from "../../web/src/shared/signature.mjs";
import {
  addressLines,
  amountText,
  contactLines,
  generateAssertion,
  generateOwner,
  messageLines,
  passkeyText,
  paymentText,
} from "../src/dialog.mjs";

const examples = JSON.parse(
  readFileSync(
    new URL("../../contracts/dialog-examples.json", import.meta.url),
    "utf8",
  ),
);
const { site, contact, accepted, edits } = examples;
const challenge = Buffer.from(examples.authorizationHash, "hex").toString(
  "base64url",
);
const CURVE_ORDER =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/** Rebuilds the lines from the call alone, as the replay script does. */
function linesOf(call) {
  switch (call.function) {
    case "transfer": {
      const value = amountText(BigInt(call.amount), 7);
      return call.to === contact.address
        ? contactLines(contact.name, value, "USD")
        : addressLines(call.to, value, "USD");
    }
    case "add_contact":
      return messageLines(`Add contact ${call.name}`, call.address);
    default:
      return null;
  }
}

test("writes every shared example of a payment or a new contact", () => {
  const covered = accepted.filter(({ call }) => linesOf(call));
  assert.ok(covered.length >= 4);
  for (const { name, call, text } of covered) {
    const lines = linesOf(call);
    assert.ok(lines);
    assert.equal(paymentText(lines, site, challenge), text, name);
  }
});

test("writes the shared example of an ordinary passkey prompt", () => {
  const edit = edits.find(({ name }) => name === "an ordinary passkey prompt");
  const base = accepted.find(({ name }) => name === edit.base);
  // The example only renames the type; a real prompt has no payment either.
  assert.equal(edit.error, "WrongType");
  const edited = JSON.parse(base.text.replace(edit.find, edit.replace));
  const { payment, ...rest } = edited;
  assert.ok(payment);
  assert.equal(passkeyText(site, challenge), JSON.stringify(rest));
});

test("writes amounts in full", () => {
  assert.equal(amountText(50_000_000n, 7), "5.00");
  assert.equal(amountText(12_345_000n, 7), "1.2345");
  assert.equal(amountText(1n, 7), "0.0000001");
  assert.equal(amountText(1_000_000_000n, 7), "100.00");
});

test("signs as an authenticator does, with a low s", () => {
  const owner = generateOwner();
  assert.equal(owner.point.length, 65);
  assert.equal(owner.point[0], 4);
  for (let i = 0; i < 16; i += 1) {
    const text = passkeyText(site, `${i}`);
    const signed = generateAssertion(owner.privateKey, site.rpId, text);
    assert.equal(signed.clientDataJSON.toString(), text);
    assert.equal(signed.authenticatorData.length, 37);
    // Present and verified.
    assert.equal(signed.authenticatorData[32], 0x05);
    const s = BigInt(`0x${signed.signature.subarray(32).toString("hex")}`);
    assert.ok(s <= CURVE_ORDER / 2n);
  }
});

test("lowering s keeps the signature valid", () => {
  const owner = generateOwner();
  const { authenticatorData, clientDataJSON, signature } = generateAssertion(
    owner.privateKey,
    site.rpId,
    "text",
  );
  const s = BigInt(`0x${signature.subarray(32).toString("hex")}`);
  const high = Buffer.concat([
    signature.subarray(0, 32),
    Buffer.from((CURVE_ORDER - s).toString(16).padStart(64, "0"), "hex"),
  ]);
  assert.deepEqual(Buffer.from(toLowS(high)), signature);
  const digest = (data) => crypto.subtle.digest("SHA-256", data);
  return digest(clientDataJSON).then((hash) =>
    assert.ok(
      verify(
        "sha256",
        Buffer.concat([authenticatorData, Buffer.from(hash)]),
        { key: createPublicKey(owner.privateKey), dsaEncoding: "ieee-p1363" },
        signature,
      ),
    ),
  );
});
