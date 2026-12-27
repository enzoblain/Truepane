/** The verdict of a case: an accepted lie can never look like a refusal. */
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { captureOutput, output } from "../fakes/console.mjs";
import { refuse } from "../src/approval.mjs";
import { toOperation } from "../src/calls.mjs";
import { ACCEPTED, REPLAY } from "../src/cases.mjs";
import { generateOwner, passkeyText } from "../src/dialog.mjs";
import { REUSED, Refusal } from "../src/errors.mjs";
import { SITE, XLM } from "../src/network.mjs";
import { server } from "../src/rpc.mjs";
import { runCases } from "../src/run.mjs";

const WRONG_PAYEE = "WrongPayee (147)";
const call = { contract: XLM.address, name: "decimals", args: [] };
const included = { hash: "ab12", ledger: 1, time: new Date(0) };
/** @type {import("../src/cases.mjs").Case} */
const lie = {
  title: "Lie",
  shown: "one thing",
  called: "another",
  call,
  sign: (challenge) => passkeyText(SITE, challenge),
  expected: WRONG_PAYEE,
  when: "now",
  onChain: true,
};
const honest = { ...lie, title: "Honest", expected: ACCEPTED };

/** What a simulation answers when nothing is signed yet. */
const unsigned = {
  latestLedger: 1,
  result: { auth: [{ credentials: { value: { nonce: 7n } } }] },
  transactionData: "footprint",
};
const accepted = { latestLedger: 1 };
const refused = (error) => ({ latestLedger: 1, error });
const wrongPayee = refused("Error(Contract, #147)");
const reused = refused("Error(Auth, ExistingValue)");

/** Gives these answers to the next simulations, in order. */
function simulations(...answers) {
  mock.method(server, "simulateTransaction", async () => answers.shift());
}

/**
 * An account whose forced transaction fails with `refusal`, or passes.
 * @returns {any}
 */
const fakePayer = (refusal) => ({
  submit: mock.fn(async () => included),
  force: mock.fn(async () => {
    if (refusal) throw new Refusal(refusal, included);
    return included;
  }),
});

/** Runs one case with these payers, in the order it asks for them. */
const run = (item, ...payers) =>
  runCases([item], {
    wallet: XLM.address,
    owner: generateOwner(),
    nextPayer: () => payers.shift(),
    checkKeys: [],
    contactActive: Promise.resolve(),
  });

captureOutput();
beforeEach(() => {
  mock.method(server, "getHealth", async () => ({ latestLedger: 1 }));
});

/** @type {any} the footprint is only passed on */
const attempt = { operation: toOperation(call), recorded: "footprint" };

test("records the same refusal in simulation and on chain", async () => {
  simulations(wrongPayee);
  const payer = fakePayer(WRONG_PAYEE);
  /** @type {any} */
  const checkKeys = ["key"];
  assert.deepEqual(await refuse(attempt, payer, checkKeys, true), {
    observed: WRONG_PAYEE,
    where: "in simulation, then on chain in a failed transaction",
    transaction: included,
  });
  assert.deepEqual(payer.force.mock.calls[0].arguments, [
    attempt.operation,
    "footprint",
    checkKeys,
  ]);
});

test("shows both answers when the chain disagrees", async () => {
  for (const [onChain, name] of [
    ["NotOneCall (130)", "NotOneCall (130)"],
    [undefined, ACCEPTED],
  ]) {
    simulations(wrongPayee);
    const outcome = await refuse(attempt, fakePayer(onChain), [], true);
    assert.equal(
      outcome.observed,
      `${WRONG_PAYEE} in simulation, ${name} on chain`,
    );
  }
});

test("never sends a lie that the simulation accepts", async () => {
  simulations(accepted);
  const payer = fakePayer();
  const outcome = await refuse(attempt, payer, [], true);
  assert.equal(outcome.observed, ACCEPTED);
  assert.equal(payer.force.mock.callCount(), 0);
});

test("sends nothing for a case that stays in simulation", async () => {
  simulations(wrongPayee);
  const payer = fakePayer(WRONG_PAYEE);
  const outcome = await refuse(attempt, payer, [], false);
  assert.equal(outcome.observed, WRONG_PAYEE);
  assert.equal(payer.force.mock.callCount(), 0);
});

test("a lie passes only when it is refused", async () => {
  simulations(unsigned, wrongPayee);
  const payer = fakePayer(WRONG_PAYEE);
  assert.deepEqual(await run(lie, payer), { passed: 1, stopped: [] });
  assert.equal(payer.submit.mock.callCount(), 0);
  assert.equal(payer.force.mock.callCount(), 1);
  assert.equal(process.exitCode, undefined);

  simulations(unsigned, accepted);
  assert.deepEqual(await run(lie, fakePayer()), { passed: 0, stopped: [] });
  assert.equal(process.exitCode, 1);
  assert.match(output.printed, /FAIL {2}Lie\n/);
});

test("sends an honest payment, then tries its approval again", async () => {
  // Asked without a signature, then for the replay: the payer sends the rest.
  simulations(unsigned, reused);
  const [first, second] = [fakePayer(), fakePayer(REUSED)];
  const item = { ...honest, replayed: true };
  assert.deepEqual(await run(item, first, second), { passed: 2, stopped: [] });
  assert.equal(first.submit.mock.callCount(), 1);
  assert.equal(second.force.mock.callCount(), 1);
  // Until 60 ledgers after the latest one, which is 1 here.
  const [{ body }] = first.submit.mock.calls[0].arguments;
  const { value } = body.value.auth[0].credentials;
  assert.equal(value.signatureExpirationLedger, 61);
  // The very same approval, not a new one.
  assert.equal(
    second.force.mock.calls[0].arguments[0],
    first.submit.mock.calls[0].arguments[0],
  );
  assert.match(
    output.printed,
    /PASS {2}Honest\n(.+\n){3} +Observed +accepted, on chain/,
  );
  assert.ok(output.printed.includes(`PASS  ${REPLAY.title}\n`));
});

test("a refused honest payment fails, and is not tried again", async () => {
  simulations(unsigned);
  const payer = fakePayer();
  payer.submit = async () => {
    throw new Refusal(WRONG_PAYEE);
  };
  const item = { ...honest, replayed: true };
  assert.deepEqual(await run(item, payer), { passed: 0, stopped: [] });
  assert.equal(process.exitCode, 1);
  assert.ok(!output.printed.includes(REPLAY.title));
});

test("a case that cannot finish does not stop the others", async () => {
  mock.method(server, "simulateTransaction", async () => wrongPayee);
  /** @type {any} */
  const broken = { ...lie, title: "Broken", call: undefined };
  /** @type {any} */
  const nowhere = {};
  const { passed, stopped } = await runCases([broken, lie], nowhere);
  assert.equal(passed, 1);
  assert.match(
    output.printed,
    /Signed text {2}none, refused before any signature/,
  );
  assert.deepEqual(
    stopped.map(({ title }) => title),
    ["Broken"],
  );
});
