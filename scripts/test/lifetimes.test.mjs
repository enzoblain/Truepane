/** The lifetimes command, with every answer of testnet replaced. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, mock, test } from "node:test";
import {
  nativeToScVal,
  SorobanDataBuilder,
  StrKey,
} from "@stellar/stellar-sdk/base";
import { fakeTestnet } from "../fakes/testnet.mjs";
import { codeKey, instanceKey } from "../src/contracts.mjs";
import { citedContracts, lifetimes } from "../src/lifetimes.mjs";
import { WALLET_CODE_HASH, XLM } from "../src/network.mjs";
import { server } from "../src/rpc.mjs";

const LEDGER = 1_000;
const LIVE = LEDGER + 500;
const LONGEST = 3_110_400;
const id = (key) => key.toXdr("base64");
const CODE = id(codeKey(WALLET_CODE_HASH));
const [cited] = citedContracts(
  readFileSync(new URL("../../docs/testnet.md", import.meta.url), "utf8"),
);

/** Contract instance that runs the wallet's code, as the RPC client gives it. */
const instance = {
  type: "contractExecutableWasm",
  wasmHash: { toXdr: () => Buffer.from(WALLET_CODE_HASH, "hex") },
};
const entryOf = (key) =>
  key.type === "configSetting"
    ? { value: { value: { maxEntryTtl: LONGEST } } }
    : { value: { val: { value: { executable: instance } } } };

/**
 * Every cited contract is a wallet that holds XLM.
 * @param {(key: string) => number | null} [until] last ledger of an entry, or
 *   null when testnet no longer has it
 */
function fakeEntries(until = () => LIVE) {
  fakeTestnet();
  mock.method(server, "getLedgerEntries", async (...keys) => ({
    latestLedger: LEDGER,
    entries: keys.flatMap((key) => {
      const liveUntilLedgerSeq = until(id(key));
      return liveUntilLedgerSeq === null
        ? []
        : [{ key, val: entryOf(key), liveUntilLedgerSeq }];
    }),
  }));
  mock.method(server, "simulateTransaction", async (transaction) => ({
    _parsed: true,
    latestLedger: LEDGER,
    minResourceFee: "100",
    // Keeps the footprint it is given, as testnet does.
    transactionData: new SorobanDataBuilder(
      transaction.toEnvelope().value.tx.ext.value,
    ),
    result: {
      auth: [],
      retval: nativeToScVal({
        tokens: [{ address: XLM.address, currency: XLM.currency }],
      }),
    },
  }));
}

let printed;
let errors;
beforeEach(() => {
  printed = "";
  errors = "";
  mock.method(console, "log", (text) => {
    printed += `${text}\n`;
  });
  mock.method(console, "error", (text) => {
    errors += `${text}\n`;
  });
});
const { argv } = process;
// The code is the script's, not the one of this test file.
afterEach(() => {
  process.argv = argv;
  process.exitCode = undefined;
  mock.restoreAll();
});

test("exits with 0 when everything cited is live", async () => {
  fakeEntries();
  await lifetimes([]);
  assert.equal(errors, "");
  assert.equal(process.exitCode, undefined);
  for (const label of [
    `Wallet code ${WALLET_CODE_HASH}`,
    `Contract ${cited}`,
    `Token ${XLM.address}`,
    `XLM balance of ${cited}`,
  ]) {
    assert.ok(printed.includes(`  ${label}: ledger ${LIVE}, about `), label);
  }
});

test("exits with 1 when an entry is missing", async () => {
  const lost = id(instanceKey(cited));
  fakeEntries((key) => (key === lost ? null : LIVE));
  await lifetimes([]);
  assert.equal(process.exitCode, 1);
  assert.ok(printed.includes(`  Contract ${cited}: MISSING or expired\n`));
});

test("exits with 1 when an entry has expired, not in its last ledger", async () => {
  const label = `  Wallet code ${WALLET_CODE_HASH}: `;
  fakeEntries((key) => (key === CODE ? LEDGER : LIVE));
  await lifetimes([]);
  assert.equal(process.exitCode, undefined);
  assert.ok(printed.includes(`${label}ledger ${LEDGER}, about `));

  printed = "";
  fakeEntries((key) => (key === CODE ? LEDGER - 1 : LIVE));
  await lifetimes([]);
  assert.equal(process.exitCode, 1);
  assert.ok(printed.includes(`${label}MISSING or expired\n`));
});

test("also reads the contracts given as arguments", async () => {
  const other = StrKey.encodeContract(new Uint8Array(32).fill(9));
  fakeEntries();
  await lifetimes([other]);
  assert.ok(printed.includes(`  Contract ${other}: ledger ${LIVE}, about `));
});

test("extends only what is live, to just under the maximum", async () => {
  fakeEntries((key) => (key === CODE ? LEDGER - 1 : LIVE));
  let sent;
  mock.method(server, "sendTransaction", async (transaction) => {
    sent = transaction;
    return { status: "PENDING" };
  });
  mock.method(server, "getTransaction", async () => ({
    status: "SUCCESS",
    ledger: LEDGER,
    createdAt: 60,
  }));
  await lifetimes(["--extend"]);
  assert.equal(errors, "");
  // Nobody can extend what has expired.
  assert.equal(process.exitCode, 1);
  assert.equal(sent.operations[0].type, "extendFootprintTtl");
  assert.equal(sent.operations[0].extendTo, LONGEST - 100);
  const { resources } = sent.toEnvelope().value.tx.ext.value;
  const extended = resources.footprint.readOnly.map(id);
  assert.ok(extended.includes(id(instanceKey(cited))));
  assert.ok(!extended.includes(CODE));
  // Listed before, then again with the new lifetimes.
  assert.match(printed, /^Ledger .+\nExtended in https:\S+\n\nLedger /s);
});

test("exits with 2 when testnet does not answer", async () => {
  fakeEntries();
  mock.method(server, "getLedgerEntries", async () => {
    throw new Error("down");
  });
  await lifetimes([]);
  assert.equal(process.exitCode, 2);
  assert.match(errors, /Stopped: The testnet RPC .+ did not answer after 4/);
});

test("the command itself passes its arguments on", async () => {
  fakeEntries();
  process.argv = ["node", "lifetimes.mjs", "--unknown"];
  await import("../lifetimes.mjs");
  assert.equal(process.exitCode, 1);
  assert.match(errors, /Stopped: TypeError.+Unknown option '--unknown'/);
});

test("exits with 1 on a bug", async () => {
  fakeEntries();
  mock.method(server, "getLedgerEntries", async () => ({
    latestLedger: LEDGER,
  }));
  await lifetimes([]);
  assert.equal(process.exitCode, 1);
  assert.match(errors, /Stopped: TypeError/);
});
