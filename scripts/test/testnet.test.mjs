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
import { codeIsLive, codeKey, instanceKey } from "../src/contracts.mjs";
import { NetworkError, Refusal } from "../src/errors.mjs";
import { WALLET_CODE_HASH, XLM } from "../src/network.mjs";
import { fundedAccount, Payer } from "../src/payer.mjs";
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

/** The pauses asked for, in milliseconds. They only move this clock. */
let pauses;
let clock;
beforeEach(() => {
  pauses = [];
  clock = Date.now();
  mock.method(Date, "now", () => clock);
  mock.method(globalThis, "setTimeout", (run, milliseconds) => {
    pauses.push(milliseconds);
    clock += milliseconds;
    return setImmediate(run);
  });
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
  // Longer each time, so that a busy testnet is left alone.
  assert.deepEqual(pauses, [1_500, 3_000, 4_500]);
  // Longest wait for one answer.
  assert.equal(server.httpClient.defaults.timeout, 20_000);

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

test("looks for a transaction until it can no longer arrive", async () => {
  let sent;
  mock.method(server, "sendTransaction", async (transaction) => {
    sent = transaction;
    return { status: "PENDING" };
  });
  const look = mock.method(server, "getTransaction", async () => ({
    status: "NOT_FOUND",
  }));
  const start = clock;
  await assert.rejects(newPayer().open(1, "300"), (error) => {
    assert.ok(error instanceof NetworkError);
    assert.match(error.message, /did not include transaction .+ in 90 seconds/);
    return true;
  });
  assert.equal(Number(sent.timeBounds.maxTime), Math.floor(start / 1000) + 90);
  // Every second, and 15 seconds more for the answer to come.
  assert.equal(look.mock.callCount(), 105);
});

test("an error on a second sending may mean that the first arrived", async () => {
  const answers = [{ status: "TRY_AGAIN_LATER" }, { status: "ERROR" }];
  mock.method(server, "sendTransaction", async () => answers.shift());
  mock.method(server, "getTransaction", async () => ({
    status: "SUCCESS",
    ledger: 1_000,
    createdAt: 60,
  }));
  assert.equal((await newPayer().open(1, "300")).length, 1);
  assert.equal(answers.length, 0);
});

test("waits 40 seconds for the faucet, which may have answered before", async () => {
  mock.method(
    server,
    "getAccount",
    async (address) => new Account(address, "7"),
  );
  const timeout = mock.method(AbortSignal, "timeout");
  const answers = [
    new Response("busy", { status: 503 }),
    new Response("account already funded", { status: 400 }),
  ];
  mock.method(globalThis, "fetch", async () => answers.shift());
  await fundedAccount();
  assert.equal(answers.length, 0);
  assert.deepEqual(timeout.mock.calls[0].arguments, [40_000]);
});

test("a code can be used up to its last ledger", async () => {
  for (const [last, live] of [
    [1_000, true],
    [999, false],
  ]) {
    mock.method(server, "getLedgerEntries", async () => ({
      latestLedger: 1_000,
      entries: [{ liveUntilLedgerSeq: last }],
    }));
    assert.equal(await codeIsLive(WALLET_CODE_HASH), live);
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
