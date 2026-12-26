/** The cases say what they claim to say, and errors keep the contract's names. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PLAIN_CODE_HASH } from "../../web/src/shared/network.mjs";
import { authorization, challengeOf } from "../src/calls.mjs";
import { ACCEPTED, buildCases } from "../src/cases.mjs";
import {
  exitCodeAfter,
  NetworkError,
  REUSED,
  refusalName,
  WALLET_ERRORS,
} from "../src/errors.mjs";
import { citedContracts, closeDate } from "../src/lifetimes.mjs";
import { WALLET_CODE_HASH, XLM } from "../src/network.mjs";

const read = (path) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const examples = JSON.parse(read("contracts/dialog-examples.json"));
const evidence = read("docs/testnet.md");
const [wallet] = citedContracts(evidence);
const addresses = examples.accepted.map(({ call }) => call.to).filter(Boolean);
const [karim, stranger] = new Set(addresses);
const cases = buildCases({
  wallet,
  site: examples.site,
  karim,
  stranger,
  thief: "GCB45SCR5A2FL3FQMKSYXII4LJ2LKTFXWF64OT5CWCBO4WAHSXIPTP2L",
  revision: 18_446_744_073_709_551_615n,
  ledger: 1,
});

test("names every error as the contract does", () => {
  const source = read("soroban/wallet/src/errors.rs");
  const declared = [...source.matchAll(/^ {4}(\w+) = (\d+),$/gm)].map(
    ([, name, code]) => [code, name],
  );
  assert.deepEqual(WALLET_ERRORS, Object.fromEntries(declared));
});

test("finds the wallet's reason behind the token's general error", () => {
  const general = "Error(Auth, InvalidAction)";
  assert.equal(
    refusalName(`${general} Error(Contract, #147)`),
    "WrongPayee (147)",
  );
  assert.equal(refusalName(`${general} Error(Auth, ExistingValue)`), REUSED);
  assert.equal(refusalName("Error(Contract, #10)"), "token error 10");
  assert.equal(refusalName(general), general);
});

test("testnet's silence never hides a failure or a bug", () => {
  const network = new NetworkError("no answer");
  assert.equal(exitCodeAfter(undefined, network), 2);
  assert.equal(exitCodeAfter(2, network), 2);
  assert.equal(exitCodeAfter(1, network), 1);
  assert.equal(exitCodeAfter(2, new TypeError("bug")), 1);
});

test("only the honest payments are expected to pass", () => {
  assert.equal(cases.length, 10);
  for (const { title, expected } of cases) {
    assert.equal(expected === ACCEPTED, title.startsWith("Honest"), title);
  }
});

test("each lie signs text for the authorization it is attached to", () => {
  for (const { title, call, hidden, sign } of cases) {
    const entry = authorization(wallet, call, 7n, 100, hidden);
    const challenge = challengeOf(entry);
    assert.equal(JSON.parse(sign(challenge)).challenge, challenge, title);
    const other = authorization(wallet, call, 8n, 100, hidden);
    assert.notEqual(challengeOf(other), challenge, title);
  }
});

test("uses the code and the token that docs/testnet.md cites", () => {
  // The same lines that CI compares with the build of `soroban/`.
  const lines = evidence.split("\n");
  assert.ok(lines.includes(`${WALLET_CODE_HASH}  truepane_wallet.wasm`));
  assert.ok(lines.includes(`${PLAIN_CODE_HASH}  truepane_plain.wasm`));
  assert.ok(citedContracts(evidence).includes(XLM.address));
});

test("lists cited contracts once and dates a future ledger", () => {
  assert.deepEqual(
    citedContracts(`${wallet} (${wallet}), G${"A".repeat(55)}`),
    [wallet],
  );
  const clock = { sequence: 100, time: 1_000, secondsPerLedger: 5 };
  assert.equal(closeDate(112, clock).getTime(), 1_060_000);
});
