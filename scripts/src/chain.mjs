/** Everything that talks to testnet. Keys stay in memory. */
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  hash,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction, Server } from "@stellar/stellar-sdk/rpc";
import { LedgerKey, LedgerKeyContractCode } from "@stellar/stellar-sdk/xdr";
import { NetworkError, Refusal, refusalName } from "./errors.mjs";
import { FRIENDBOT_URL, NETWORK_PASSPHRASE, RPC_URL } from "./network.mjs";

const REQUEST_MS = 20_000;
const FRIENDBOT_MS = 40_000;
const ATTEMPTS = 4;
const PAUSE_MS = 1_500;
/** Seconds during which the network may include a transaction. */
const TRANSACTION_LIFETIME = 90;
/** Paid in testnet XLM: high enough to be included when testnet is busy. */
const FEE = String(Number(BASE_FEE) * 100);
/** Resources for a transaction sent although its simulation refuses it. */
const FORCED = { instructions: 20_000_000, writeBytes: 5_000, fee: 5_000_000 };
/** Reads are simulated, so their source account does not have to exist. */
const NOBODY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

const server = new Server(RPC_URL, { timeout: REQUEST_MS });

export const pause = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** The RPC client throws plain objects as well as errors. */
const describe = (error) =>
  error instanceof Error ? error.message : JSON.stringify(error);

/**
 * Asks something that is safe to ask twice, and gives up after a few attempts.
 *
 * @template T
 * @param {string} who named in the message when it never answers
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 * @throws {NetworkError}
 */
async function retry(who, run) {
  let last;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    if (attempt > 0) await pause(PAUSE_MS * attempt);
    try {
      return await run();
    } catch (error) {
      last = error;
    }
  }
  throw new NetworkError(
    `${who} did not answer after ${ATTEMPTS} attempts (${describe(last)}). Testnet may be slow or down: try again in a few minutes.`,
  );
}

const rpc = (run) => retry(`The testnet RPC (${RPC_URL})`, run);

/**
 * The last ledger in which one of our transactions was included. The RPC is
 * several servers: one that is behind would still describe the past, so its
 * answers are asked again.
 */
let newest = 0;

const upToDate = (run) =>
  rpc(async () => {
    const answer = await run();
    if (answer.latestLedger < newest) throw new Error("its answer is outdated");
    return answer;
  });

/** Latest ledger, its time in seconds, and the average time between ledgers. */
export async function ledgerClock() {
  const health = await upToDate(() => server.getHealth());
  const time = Number(health.latestLedgerCloseTime);
  return {
    sequence: health.latestLedger,
    time,
    secondsPerLedger:
      (time - Number(health.oldestLedgerCloseTime)) /
      (health.latestLedger - health.oldestLedger),
  };
}

/** Reads ledger entries by key. An absent entry is left out. */
export const readEntries = (keys) =>
  upToDate(() => server.getLedgerEntries(...keys));

/** @param {string} codeHash in hexadecimal */
export const codeKey = (codeHash) =>
  LedgerKey.contractCode(
    new LedgerKeyContractCode({ hash: Buffer.from(codeHash, "hex") }),
  );

export const instanceKey = (contract) => new Contract(contract).getFootprint();

/** Tells whether a contract's code can be used now. */
export async function codeIsLive(codeHash) {
  const { entries, latestLedger } = await readEntries([codeKey(codeHash)]);
  return entries.length > 0 && entries[0].liveUntilLedgerSeq >= latestLedger;
}

/** Creates a throwaway account with 10,000 XLM from testnet's faucet. */
export async function fundedAccount() {
  const keys = Keypair.random();
  await retry(`Friendbot (${FRIENDBOT_URL}), testnet's faucet,`, async () => {
    const response = await fetch(`${FRIENDBOT_URL}/?addr=${keys.publicKey()}`, {
      signal: AbortSignal.timeout(FRIENDBOT_MS),
    });
    if (response.ok) return;
    const answer = await response.text();
    // A previous attempt may have worked although its answer was lost.
    if (!/already (funded|exist)|op_already_exists/i.test(answer)) {
      throw new Error(`HTTP ${response.status}`);
    }
  });
  return new Payer(keys, await rpc(() => server.getAccount(keys.publicKey())));
}

/**
 * A transaction in a ledger, whether it succeeded or failed.
 * @typedef {{ hash: string, ledger: number, time: Date }} Included
 */

/** Text form of the errors found in diagnostic events. */
function eventErrors(events = []) {
  const pascal = (name) => name.replace(/^sc(e|ec)(?=[A-Z])/, "");
  return events
    .flatMap(({ event }) => [...event.body.value.topics, event.body.value.data])
    .filter((value) => value.type === "scvError")
    .map(({ value }) =>
      value.type === "sceContract"
        ? `Error(Contract, #${value.value})`
        : `Error(${pascal(value.type)}, ${pascal(value.value.name)})`,
    )
    .join(" ");
}

/**
 * An account that pays fees. It sends one transaction at a time; several of
 * them work in parallel. Its signature gives no right over a wallet.
 */
export class Payer {
  /** @param {Keypair} keys @param {Account} account */
  constructor(keys, account) {
    this.keys = keys;
    this.account = account;
  }

  get address() {
    return this.keys.publicKey();
  }

  /** Opens other payers and empty accounts in one transaction. */
  async open(count, balance) {
    const keys = Array.from({ length: count }, () => Keypair.random());
    const { ledger } = await this.#send(
      build(
        this.account,
        keys.map((key) =>
          Operation.createAccount({
            destination: key.publicKey(),
            startingBalance: balance,
          }),
        ),
      ),
    );
    // The protocol starts an account's sequence at its creation ledger.
    const sequence = (BigInt(ledger) << 32n).toString();
    return keys.map(
      (key) => new Payer(key, new Account(key.publicKey(), sequence)),
    );
  }

  /**
   * Simulates a call and sends it only if the simulation accepts it.
   * @returns {Promise<Included>}
   * @throws {Refusal | NetworkError}
   */
  async submit(operation) {
    const result = await simulate(operation, this.address);
    const transaction = build(this.account, [operation]);
    return this.#send(assembleTransaction(transaction, result).build());
  }

  /**
   * Sends a call that the simulation refuses, to get the refusal on chain. The
   * footprint comes from a simulation without signature, which does not run the
   * wallet's check, so what that check reads is added.
   *
   * @param {SorobanDataBuilder} recorded footprint without the wallet's check
   * @param {LedgerKey[]} checkKeys what the wallet's check reads
   * @throws {Refusal | NetworkError}
   */
  async force(operation, recorded, checkKeys) {
    const writable = recorded.getReadWrite();
    const known = new Set(
      [...writable, ...recorded.getReadOnly()].map((key) =>
        key.toXdr("base64"),
      ),
    );
    const data = new SorobanDataBuilder(recorded.build())
      .setReadOnly([
        ...recorded.getReadOnly(),
        ...checkKeys.filter((key) => !known.has(key.toXdr("base64"))),
      ])
      .setResources(FORCED.instructions, 5_000, FORCED.writeBytes)
      .setResourceFee(FORCED.fee)
      .build();
    return this.#send(build(this.account, [operation], data));
  }

  /**
   * Keeps entries on testnet for `ledgers` more ledgers. Anyone may do it.
   * @param {LedgerKey[]} keys
   * @returns {Promise<Included>}
   */
  async extend(keys, ledgers) {
    const operation = Operation.extendFootprintTtl({ extendTo: ledgers });
    const data = new SorobanDataBuilder().setReadOnly(keys).build();
    const result = await simulate(operation, this.address, data);
    return this.#send(
      assembleTransaction(
        build(this.account, [operation], data),
        result,
      ).build(),
    );
  }

  async #send(transaction) {
    transaction.sign(this.keys);
    const id = Buffer.from(transaction.hash()).toString("hex");
    let attempts = 0;
    // The same transaction can only be included once, so sending again is safe.
    const sent = await rpc(async () => {
      attempts += 1;
      const answer = await server.sendTransaction(transaction);
      if (answer.status === "TRY_AGAIN_LATER") throw new Error("it is busy");
      return answer;
    });
    // On a second attempt, an error may only mean that the first one arrived.
    if (sent.status === "ERROR" && attempts === 1) {
      const reason = sent.errorResult?.result.type ?? "no reason given";
      throw new NetworkError(`Testnet did not take a transaction: ${reason}.`);
    }
    const deadline = Date.now() + (TRANSACTION_LIFETIME + 15) * 1000;
    while (Date.now() < deadline) {
      await pause(1000);
      const outcome = await rpc(() => server.getTransaction(id));
      if (outcome.status === Api.GetTransactionStatus.NOT_FOUND) continue;
      newest = Math.max(newest, outcome.ledger);
      const included = {
        hash: id,
        ledger: outcome.ledger,
        time: new Date(Number(outcome.createdAt) * 1000),
      };
      if (outcome.status === Api.GetTransactionStatus.SUCCESS) return included;
      // The result itself says only "refused": the reason is in these events,
      // which the RPC forgets after about seven days.
      const errors = eventErrors(outcome.diagnosticEventsXdr);
      throw new Refusal(
        errors ? refusalName(errors) : outcome.resultXdr.result.type,
        included,
      );
    }
    throw new NetworkError(
      `Testnet did not include transaction ${id} in ${TRANSACTION_LIFETIME} seconds. It may be busy: try again in a few minutes.`,
    );
  }
}

function build(source, operations, sorobanData) {
  const builder = new TransactionBuilder(source, {
    fee: FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  for (const operation of operations) builder.addOperation(operation);
  if (sorobanData) builder.setSorobanData(sorobanData);
  return builder.setTimeout(TRANSACTION_LIFETIME).build();
}

/**
 * Simulates one call. Without signatures, the answer lists the authorizations
 * it needs; with them, it says whether the wallet accepts them.
 *
 * @param {string} [source] account that will send it, which approves its own
 *   part of the call by signing the transaction
 * @param {import("@stellar/stellar-sdk/xdr").SorobanTransactionData} [sorobanData]
 *   footprint, for an operation that is not a call
 * @throws {Refusal | NetworkError}
 */
export async function simulate(operation, source = NOBODY, sorobanData) {
  const transaction = build(new Account(source, "0"), [operation], sorobanData);
  const result = await upToDate(() => server.simulateTransaction(transaction));
  if (Api.isSimulationError(result)) {
    throw new Refusal(
      refusalName(`${eventErrors(result.events)} ${result.error}`),
    );
  }
  return result;
}

/** Installs a contract's code. Returns its hash, in hexadecimal. */
export async function installCode(payer, wasm) {
  const codeHash = Buffer.from(hash(wasm)).toString("hex");
  if (!(await codeIsLive(codeHash))) {
    await payer.submit(Operation.uploadContractWasm({ wasm }));
  }
  return codeHash;
}

/** Creates a contract. Returns its address and the transaction. */
export async function createContract(payer, codeHash, constructorArgs) {
  const operation = Operation.createCustomContract({
    address: Address.fromString(payer.address),
    wasmHash: Buffer.from(codeHash, "hex"),
    salt: crypto.getRandomValues(new Uint8Array(32)),
    constructorArgs,
  });
  const { result } = await simulate(operation, payer.address);
  const contract = Address.fromScVal(result.retval).toString();
  return { contract, created: await payer.submit(operation) };
}
