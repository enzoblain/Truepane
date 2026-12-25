/** How the scripts talk to testnet, with every answer replaced. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import {
  Account,
  Keypair,
  SorobanDataBuilder,
} from "@stellar/stellar-sdk/base";
import { ScError, ScErrorCode, ScVal } from "@stellar/stellar-sdk/xdr";
import { outcomeOf } from "../src/approval.mjs";
import { toOperation } from "../src/calls.mjs";
import { ACCEPTED } from "../src/cases.mjs";
import { codeKey, instanceKey } from "../src/contracts.mjs";
import { NetworkError, Refusal } from "../src/errors.mjs";
import { WALLET_CODE_HASH, XLM } from "../src/network.mjs";
import { Payer } from "../src/payer.mjs";
import { ledgerClock, retry, sawLedger, server } from "../src/rpc.mjs";
import { simulate } from "../src/transactions.mjs";

const call = toOperation({ contract: XLM.address, name: "decimals", args: [] });
const id = (key) => key.toXdr("base64");

/** A diagnostic event that holds these values, as the RPC client gives it. */
const event = (...topics) => ({
  event: { body: { value: { topics, data: ScVal.scvVoid() } } },
});
const contractError = (code) => ScVal.scvError(ScError.sceContract(code));

function newPayer() {
  const keys = Keypair.random();
  return new Payer(keys, new Account(keys.publicKey(), "7"));
}

// The pauses between attempts would only slow the tests down.
beforeEach(() => {
  mock.method(globalThis, "setTimeout", (run) => setImmediate(run));
});
afterEach(() => mock.restoreAll());

test("asks again before it blames testnet", async () => {
  let asked = 0;
  const answer = await retry("Testnet", async () => {
    asked += 1;
    if (asked < 4) throw new Error("busy");
    return "here";
  });
  assert.equal(answer, "here");
  assert.equal(asked, 4);

  const silent = retry("Testnet", () => Promise.reject({ code: -1 }));
  await assert.rejects(silent, (error) => {
    assert.ok(error instanceof NetworkError);
    assert.match(error.message, /^Testnet did not answer after 4 attempts/);
    assert.match(error.message, /\{"code":-1\}/);
    return true;
  });
});

test("ignores an answer older than our last transaction", async () => {
  const health = (latestLedger) => ({
    latestLedger,
    latestLedgerCloseTime: "1000",
    oldestLedger: latestLedger - 100,
    oldestLedgerCloseTime: "500",
  });
  const answers = [health(499), health(500)];
  mock.method(server, "getHealth", async () => answers.shift());
  sawLedger(500);
  sawLedger(400);
  assert.deepEqual(await ledgerClock(), {
    sequence: 500,
    time: 1000,
    secondsPerLedger: 5,
  });
  assert.equal(answers.length, 0);
});

test("names the refusal of a simulation", async () => {
  mock.method(server, "simulateTransaction", async () => ({
    latestLedger: 1_000,
    error: "HostError: Error(Auth, InvalidAction)",
    events: [event(contractError(147))],
  }));
  await assert.rejects(simulate(call), new Refusal("WrongPayee (147)"));
});

test("sends a refused call with what the wallet's check reads", async () => {
  let sent;
  mock.method(server, "sendTransaction", async (transaction) => {
    sent = transaction;
    return { status: "PENDING" };
  });
  const events = [
    event(ScVal.scvError(ScError.sceAuth(ScErrorCode.scecExistingValue))),
  ];
  mock.method(server, "getTransaction", async () => ({
    status: "FAILED",
    ledger: 1_000,
    createdAt: 60,
    diagnosticEventsXdr: events,
  }));
  const known = instanceKey(XLM.address);
  const code = codeKey(WALLET_CODE_HASH);
  const recorded = new SorobanDataBuilder().setReadOnly([known]);
  const { result, transaction } = await outcomeOf(() =>
    newPayer().force(call, recorded, [known, code]),
  );
  assert.match(result, /^Error\(Auth, ExistingValue\), nonce already used/);
  assert.equal(transaction.ledger, 1_000);
  assert.equal(transaction.time.getTime(), 60_000);
  assert.equal(transaction.hash, Buffer.from(sent.hash()).toString("hex"));

  const { resources } = sent.toEnvelope().value.tx.ext.value;
  assert.deepEqual(resources.footprint.readOnly.map(id), [known, code].map(id));
});

test("opens accounts that can send at once", async () => {
  mock.method(server, "sendTransaction", async () => ({ status: "PENDING" }));
  mock.method(server, "getTransaction", async () => ({
    status: "SUCCESS",
    ledger: 1_000,
    createdAt: 60,
  }));
  const opened = await newPayer().open(2, "300");
  assert.equal(new Set(opened.map(({ address }) => address)).size, 2);
  for (const { account } of opened) {
    assert.equal(account.sequenceNumber(), (1_000n << 32n).toString());
  }
});

test("a transaction that testnet does not take is not a refusal", async () => {
  mock.method(server, "sendTransaction", async () => ({ status: "ERROR" }));
  await assert.rejects(newPayer().open(1, "300"), NetworkError);
});

test("tells an accepted call from a refused one, and from a bug", async () => {
  const included = { hash: "", ledger: 1, time: new Date(0) };
  assert.deepEqual(await outcomeOf(async () => included), {
    result: ACCEPTED,
    transaction: included,
  });
  const refuse = () =>
    Promise.reject(new Refusal("NotOneCall (130)", included));
  assert.deepEqual(await outcomeOf(refuse), {
    result: "NotOneCall (130)",
    transaction: included,
  });
  await assert.rejects(
    outcomeOf(() => Promise.reject(new TypeError("bug"))),
    TypeError,
  );
});
