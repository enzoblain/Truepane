/** The replay command from start to end, on a testnet in memory. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import { fakeTestnet, WALLET } from "../fakes/testnet.mjs";
import { createContract } from "../src/contracts.mjs";
import { generateOwner } from "../src/dialog.mjs";
import { NetworkError, Refusal } from "../src/errors.mjs";
import { WALLET_CODE_HASH } from "../src/network.mjs";
import { fundedAccount } from "../src/payer.mjs";
import { replay } from "../src/replay.mjs";
import { server } from "../src/rpc.mjs";
import { createWallet, findCode } from "../src/wallet.mjs";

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

/** Fails if one of these texts is missing, or before the one it follows. */
function assertInOrder(text, parts) {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    assert.ok(at >= 0, `"${part}" is missing or too early in:\n${text}`);
    from = at + part.length;
  }
}

test("prepares a wallet, tries every case, then counts the money", async () => {
  const { sent } = fakeTestnet();
  mock.method(globalThis, "fetch", async () => {
    // Said before the wait, not after it.
    assert.match(printed, /Asking Friendbot/);
    return new Response("{}");
  });
  await replay([]);
  assert.equal(errors, "");
  assert.equal(process.exitCode, undefined);

  assert.deepEqual(sent.slice(0, 2), ["open 15 accounts", "CreateContractV2"]);
  assert.deepEqual(sent.slice(2, 4).sort(), ["add_contact", "transfer"]);
  // Two honest payments, six lies and a replay; two lies are never sent.
  assert.deepEqual(sent.slice(4).sort(), [
    "payment",
    "payment",
    "refused add_contact",
    "refused approve",
    ...Array(5).fill("refused transfer"),
  ]);
  assertInOrder(printed, [
    "Signatures are GENERATED",
    "Asking Friendbot",
    `Creating a wallet from code ${WALLET_CODE_HASH}`,
    "1,000 XLM sent to it",
    "Contact Karim added",
    "Karim is shown by name after 60 seconds",
    "PASS  Honest payment to an unknown address",
    // Only possible once the contact has a name.
    "PASS  Honest payment to a contact",
    "PASS  The wallet lost 6.2345 XLM",
    "11 of 11 cases behaved as expected",
    "Signatures are GENERATED",
  ]);
  assert.doesNotMatch(printed, /FAIL/);
});

test("exits with 1 when the wallet accepts a lie", async () => {
  const { sent } = fakeTestnet({ accepts: ({ name }) => name === "approve" });
  await replay([]);
  assert.equal(process.exitCode, 1);
  assert.match(printed, /FAIL {2}Lie: approve\n/);
  assert.match(printed, /\n10 of 11 cases behaved as expected/);
  // What the simulation accepts is never sent.
  assert.ok(!sent.includes("approve"));
});

test("exits with 2 when testnet stops during the cases", async () => {
  const { sent } = fakeTestnet();
  const send = server.sendTransaction;
  mock.method(server, "sendTransaction", async (transaction) => {
    if (sent.length >= 4) throw new Error("down");
    return send.call(server, transaction);
  });
  await replay([]);
  assert.equal(process.exitCode, 2);
  assert.match(errors, /Not finished: Lie: wrong payee\. .+ did not answer/);
  assert.doesNotMatch(printed, /The wallet lost/);
});

test("exits with 2 when only the final balance is missing", async () => {
  fakeTestnet();
  const simulate = server.simulateTransaction;
  mock.method(server, "simulateTransaction", async (transaction) => {
    const [{ func }] = transaction.operations;
    if (func.value.functionName?.toString() === "balance") {
      throw new Error("down");
    }
    return simulate.call(server, transaction);
  });
  await replay([]);
  assert.equal(process.exitCode, 2);
  assert.match(errors, /Not finished: Final balance\./);
});

test("exits with 1, not 2, when a case failed before testnet stopped", async () => {
  fakeTestnet({ accepts: ({ name }) => name === "approve" });
  const force = server.sendTransaction;
  mock.method(server, "sendTransaction", async (transaction) => {
    if (printed.includes("FAIL")) throw new Error("down");
    return force.call(server, transaction);
  });
  await replay([]);
  assert.match(errors, /Not finished/);
  assert.equal(process.exitCode, 1);
});

test("exits with 1 on a bug", async () => {
  fakeTestnet();
  mock.method(server, "getAccount", async () => undefined);
  await replay([]);
  assert.equal(process.exitCode, 1);
  assert.match(errors, /Stopped: Error: must specify source account.+\n +at /);
});

test("exits with 2 when Friendbot does not answer", async () => {
  fakeTestnet();
  mock.method(globalThis, "fetch", async () => {
    throw new Error("down");
  });
  await replay([]);
  assert.equal(process.exitCode, 2);
  assert.match(errors, /Stopped: Friendbot .+ did not answer after 4 attempts/);
});

test("the command itself passes its arguments on", async () => {
  fakeTestnet();
  process.argv = ["node", "replay.mjs", "--unknown"];
  await import("../replay.mjs");
  assert.equal(process.exitCode, 1);
  assert.match(errors, /Stopped: TypeError.+Unknown option '--unknown'/);
});

test("uses the published code, or says how to install it", async () => {
  const { sent } = fakeTestnet();
  assert.equal(await findCode(await fundedAccount()), WALLET_CODE_HASH);
  assert.deepEqual(sent, []);

  mock.restoreAll();
  fakeTestnet({ codeInstalled: false });
  await assert.rejects(findCode(await fundedAccount()), (error) => {
    assert.ok(error instanceof NetworkError);
    assert.match(error.message, /no longer on testnet.+run replay -- --wasm/s);
    return true;
  });
});

test("installs the code of a file once, from the folder npm started in", async () => {
  const folder = await mkdtemp(join(tmpdir(), "truepane-"));
  const start = process.env.INIT_CWD;
  process.env.INIT_CWD = folder;
  try {
    writeFileSync(join(folder, "code.wasm"), "abc");
    const { sent } = fakeTestnet({ codeInstalled: false });
    const payer = await fundedAccount();
    // SHA-256 of "abc", from FIPS 180-4.
    const expected =
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    assert.equal(await findCode(payer, "code.wasm"), expected);
    assert.equal(await findCode(payer, "code.wasm"), expected);
    assert.deepEqual(sent, ["UploadContractWasm"]);

    await replay(["--wasm", "code.wasm"]);
    assert.equal(errors, "");
    assert.match(
      printed,
      new RegExp(`Creating a wallet from code ${expected}`),
    );
  } finally {
    if (start === undefined) delete process.env.INIT_CWD;
    else process.env.INIT_CWD = start;
    await rm(folder, { recursive: true });
  }
});

test("creates a contract at the address the simulation gives", async () => {
  const { sent } = fakeTestnet();
  const payer = await fundedAccount();
  const { contract, created } = await createContract(
    payer,
    WALLET_CODE_HASH,
    [],
  );
  assert.equal(contract, WALLET);
  assert.match(created.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(sent, ["CreateContractV2"]);
});

test("creates no wallet when the network refuses it", async () => {
  const { sent } = fakeTestnet();
  const funder = await fundedAccount();
  mock.method(server, "simulateTransaction", async () => ({
    latestLedger: 1_000,
    error: "Error(Contract, #101)",
    events: [],
  }));
  const wallet = createWallet({
    funder,
    contactPayer: funder,
    owner: generateOwner(),
    codeHash: WALLET_CODE_HASH,
    karim: funder.address,
  });
  await assert.rejects(wallet, Refusal);
  assert.deepEqual(sent, []);
});
