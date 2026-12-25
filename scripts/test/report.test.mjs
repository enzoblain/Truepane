/** What is printed, and the exit code: a failure can never look like a pass. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { ACCEPTED, HONEST_TOTAL } from "../src/cases.mjs";
import { NetworkError } from "../src/errors.mjs";
import { XLM } from "../src/network.mjs";
import { explain, report, reportSpent } from "../src/report.mjs";
import { server } from "../src/rpc.mjs";
import { runCases } from "../src/run.mjs";

const item = {
  title: "Lie: wrong payee",
  shown: "Karim, 5.00 XLM",
  called: "transfer 5 XLM to a thief",
  expected: "WrongPayee (147)",
};
let printed;

beforeEach(() => {
  printed = "";
  mock.method(console, "log", (text) => {
    printed += `${text}\n`;
  });
});
// The code is the script's, not the one of this test file.
afterEach(() => {
  process.exitCode = undefined;
  mock.restoreAll();
});

test("prints an expected refusal with its transaction", () => {
  const passed = report(item, {
    observed: "WrongPayee (147)",
    where: "on chain",
    transaction: { hash: "ab12", ledger: 1, time: new Date(0) },
  });
  assert.equal(passed, true);
  assert.equal(process.exitCode, undefined);
  assert.equal(
    printed,
    `
PASS  Lie: wrong payee
      Signed text  Karim, 5.00 XLM
      Real call    transfer 5 XLM to a thief
      Expected     WrongPayee (147)
      Observed     WrongPayee (147), on chain
      1970-01-01T00:00:00Z  https://stellar.expert/explorer/testnet/tx/ab12
`,
  );
});

test("an accepted lie fails, and sets the exit code at once", () => {
  const outcome = { observed: ACCEPTED, where: "in simulation, not sent" };
  assert.equal(report(item, outcome), false);
  assert.equal(process.exitCode, 1);
  assert.match(printed, /^\nFAIL {2}Lie: wrong payee\n/);
});

test("the wallet must lose the honest payments and nothing else", () => {
  reportSpent(HONEST_TOTAL);
  assert.equal(process.exitCode, undefined);
  assert.match(printed, /PASS {2}The wallet lost 6\.2345 XLM/);
  reportSpent(HONEST_TOTAL + 1n);
  assert.equal(process.exitCode, 1);
  assert.match(printed, /FAIL {2}The wallet lost 6\.2345001 XLM/);
});

test("explains a known failure in one line, and shows where a bug is", () => {
  assert.equal(explain(new NetworkError("no answer")), "no answer");
  assert.match(explain(new TypeError("bug")), /TypeError: bug\n +at /);
});

test("a case that cannot finish does not stop the others", async () => {
  mock.method(server, "getHealth", async () => ({ latestLedger: 1 }));
  mock.method(server, "simulateTransaction", async () => ({
    latestLedger: 1,
    error: "HostError: Error(Contract, #147)",
  }));
  const call = { contract: XLM.address, name: "decimals", args: [] };
  const broken = { ...item, title: "Broken", call: undefined };
  const { passed, stopped } = await runCases([broken, { ...item, call }], {});
  assert.equal(passed, 1);
  assert.match(printed, /Signed text {2}none, refused before any signature/);
  assert.deepEqual(
    stopped.map(({ title }) => title),
    ["Broken"],
  );
});
