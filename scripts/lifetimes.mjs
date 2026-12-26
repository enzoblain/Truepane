/**
 * Reads until when the contracts cited in docs/testnet.md stay on testnet, and
 * extends them with `--extend`. See README.md.
 *
 * Exit code: 0 when everything is live, 1 when something is missing or expired,
 * 2 when testnet did not answer.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Address, scValToNative } from "@stellar/stellar-sdk/base";
import {
  ConfigSettingId,
  ContractDataDurability,
  LedgerKey,
  LedgerKeyConfigSetting,
  LedgerKeyContractData,
  ScVal,
} from "@stellar/stellar-sdk/xdr";
import { address, toOperation } from "./src/calls.mjs";
import { codeKey, instanceKey } from "./src/contracts.mjs";
import { exitCodeAfter, NetworkError } from "./src/errors.mjs";
import { citedContracts, closeDate } from "./src/lifetimes.mjs";
import { explorerUrl, WALLET_CODE_HASH } from "./src/network.mjs";
import { fundedAccount } from "./src/payer.mjs";
import { ledgerClock, readEntries } from "./src/rpc.mjs";
import { simulate } from "./src/transactions.mjs";

const DOCUMENT = new URL("../docs/testnet.md", import.meta.url);
/** Ledgers left out of the maximum, since the next ledger may already close. */
const MARGIN = 100;

const keyId = (key) => key.toXdr("base64");

/** What a token contract stores for a contract that holds it. */
const balanceKey = (token, holder) =>
  LedgerKey.contractData(
    new LedgerKeyContractData({
      contract: Address.fromString(token).toScAddress(),
      key: ScVal.scvVec([ScVal.scvSymbol("Balance"), address(holder)]),
      durability: ContractDataDurability.persistent,
    }),
  );

/** Hash of the code a contract runs, or null for Stellar's own token. */
function codeHashOf({ val }) {
  const { executable } = val.value.val.value;
  return executable.type === "contractExecutableWasm"
    ? Buffer.from(executable.wasmHash.toXdr()).toString("hex")
    : null;
}

/**
 * Lists what must stay on testnet: each contract, its code, and for a wallet
 * its tokens and its balances. Everything else a wallet stores is in its
 * instance.
 *
 * @returns {Promise<Map<string, { label: string, key: LedgerKey }>>}
 */
async function listEntries(contracts) {
  const entries = new Map();
  const add = (label, key) => {
    if (!entries.has(keyId(key))) entries.set(keyId(key), { label, key });
  };
  add(`Wallet code ${WALLET_CODE_HASH}`, codeKey(WALLET_CODE_HASH));
  for (const contract of contracts) {
    const key = instanceKey(contract);
    add(`Contract ${contract}`, key);
    const [found] = (await readEntries([key])).entries;
    const codeHash = found ? codeHashOf(found) : null;
    if (codeHash) add(`Code ${codeHash}`, codeKey(codeHash));
    if (codeHash !== WALLET_CODE_HASH) continue;
    const { result } = await simulate(
      toOperation({ contract, name: "config", args: [] }),
    );
    for (const token of scValToNative(result.retval).tokens) {
      const balance = balanceKey(token.address, contract);
      add(`Token ${token.address}`, instanceKey(token.address));
      // A wallet that never received a token has no balance to keep.
      if ((await readEntries([balance])).entries.length > 0) {
        add(`${token.currency} balance of ${contract}`, balance);
      }
    }
  }
  return entries;
}

/** Longest lifetime the network allows, in ledgers. */
async function longestLifetime() {
  const { entries } = await readEntries([
    LedgerKey.configSetting(
      new LedgerKeyConfigSetting({
        configSettingId: ConfigSettingId.configSettingStateArchival,
      }),
    ),
  ]);
  return entries[0].val.value.value.maxEntryTtl;
}

/** Prints each entry with its last ledger. Returns the ones that are live. */
async function printLifetimes(entries) {
  const [{ entries: found }, clock] = await Promise.all([
    readEntries([...entries.values()].map(({ key }) => key)),
    ledgerClock(),
  ]);
  const until = new Map(
    found.map(({ key, liveUntilLedgerSeq }) => [
      keyId(key),
      liveUntilLedgerSeq,
    ]),
  );
  console.log(
    `Ledger ${clock.sequence}, ${closeDate(clock.sequence, clock).toISOString()}, one every ${clock.secondsPerLedger.toFixed(2)} s`,
  );
  const live = [];
  for (const [id, { label, key }] of entries) {
    const last = until.get(id);
    const state =
      last === undefined || last < clock.sequence
        ? "MISSING or expired"
        : `ledger ${last}, about ${closeDate(last, clock).toISOString().slice(0, 10)}`;
    if (last >= clock.sequence) live.push(key);
    console.log(`  ${label}: ${state}`);
  }
  if (live.length < entries.size) process.exitCode = 1;
  return live;
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { extend: { type: "boolean" } },
    allowPositionals: true,
  });
  const contracts = citedContracts(
    `${readFileSync(DOCUMENT, "utf8")} ${positionals.join(" ")}`,
  );
  const entries = await listEntries(contracts);
  const live = await printLifetimes(entries);
  if (!values.extend) return;

  const [payer, longest] = await Promise.all([
    fundedAccount(),
    longestLifetime(),
  ]);
  const { hash } = await payer.extend(live, longest - MARGIN);
  console.log(`\nExtended in ${explorerUrl("tx", hash)}\n`);
  await printLifetimes(entries);
}

try {
  await main();
} catch (error) {
  const explained = error instanceof NetworkError;
  console.error(`\nStopped: ${explained ? error.message : error.stack}`);
  process.exitCode = exitCodeAfter(process.exitCode, error);
}
