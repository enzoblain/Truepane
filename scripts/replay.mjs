/**
 * Replays honest payments and lies against a new wallet on Stellar testnet, for
 * people who cannot open the browser's payment dialog. See README.md.
 *
 * Exit code: 0 when every case behaves as expected, 1 when one does not or the
 * script has a bug, 2 when only testnet kept it from finishing.
 */
import { parseArgs } from "node:util";
import { SITE } from "./src/approval.mjs";
import { buildCases, CONTACT } from "./src/cases.mjs";
import { codeKey, instanceKey } from "./src/contracts.mjs";
import { generateOwner } from "./src/dialog.mjs";
import { exitCodeAfter } from "./src/errors.mjs";
import { fundedAccount } from "./src/payer.mjs";
import {
  elapsed,
  explain,
  GENERATED,
  reportSpent,
  step,
} from "./src/report.mjs";
import { ledgerClock, pause } from "./src/rpc.mjs";
import { runCases } from "./src/run.mjs";
import { read } from "./src/transactions.mjs";
import { createWallet, DELAY, findCode, spentBy } from "./src/wallet.mjs";

/**
 * Fees are far below 1 XLM, except for the call that renews the lifetime of a
 * recently installed code.
 */
const ACCOUNT_XLM = "300";
/** Three payees, and a payer for the contact, each case and the replay. */
const ACCOUNTS = 15;

/** Waits until the wallet shows a contact by name. */
async function untilActive(contact) {
  while ((await ledgerClock()).time < Number(contact.active_at)) {
    await pause(3000);
  }
}

async function main() {
  const { values } = parseArgs({ options: { wasm: { type: "string" } } });
  console.log(
    `Truepane replay on Stellar testnet, ${new Date().toISOString()}`,
  );
  console.log(`${GENERATED}\n`);

  step("Asking Friendbot for a throwaway account");
  const funder = await fundedAccount();
  const codeHash = await findCode(funder, values.wasm);
  const [karim, stranger, thief, ...payers] = await funder.open(
    ACCOUNTS,
    ACCOUNT_XLM,
  );
  const nextPayer = () => payers.pop();
  const owner = generateOwner();
  const wallet = await createWallet({
    funder,
    contactPayer: nextPayer(),
    owner,
    codeHash,
    karim: karim.address,
  });

  const [[contact], revision, ledger] = await Promise.all([
    read(wallet, "contacts"),
    read(wallet, "contacts_revision"),
    ledgerClock(),
  ]);
  const cases = buildCases({
    wallet,
    site: SITE,
    karim: karim.address,
    stranger: stranger.address,
    thief: thief.address,
    revision,
    ledger: ledger.sequence,
  });
  step(
    `${CONTACT} is shown by name after ${DELAY} seconds; the other cases run meanwhile`,
  );
  const { passed, stopped } = await runCases(cases, {
    wallet,
    owner,
    nextPayer,
    checkKeys: [instanceKey(wallet), codeKey(codeHash)],
    contactActive: untilActive(contact),
  });

  // With a case unfinished, nobody knows how much should have left.
  if (stopped.length === 0) {
    try {
      reportSpent(await spentBy(wallet));
    } catch (error) {
      stopped.push({ title: "Final balance", error });
    }
  }
  for (const { title, error } of stopped) {
    process.exitCode = exitCodeAfter(process.exitCode, error);
    console.error(`\nNot finished: ${title}. ${explain(error)}`);
  }
  console.log(
    `\n${passed} of ${cases.length + 1} cases behaved as expected, in ${elapsed()}.`,
  );
  console.log(GENERATED);
}

try {
  await main();
} catch (error) {
  console.error(`\nStopped: ${explain(error)}`);
  process.exitCode = exitCodeAfter(process.exitCode, error);
}
