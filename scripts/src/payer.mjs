/** Throwaway accounts that send transactions. Their keys stay in memory. */
import {
  Account,
  Keypair,
  Operation,
  SorobanDataBuilder,
} from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction } from "@stellar/stellar-sdk/rpc";
import { eventErrors, NetworkError, Refusal, refusalName } from "./errors.mjs";
import { FRIENDBOT_URL } from "./network.mjs";
import { pause, retry, rpc, sawLedger, server } from "./rpc.mjs";
import { build, simulate, TRANSACTION_LIFETIME } from "./transactions.mjs";

const FRIENDBOT_MS = 40_000;
/** Resources for a transaction sent although its simulation refuses it. */
const FORCED = { instructions: 20_000_000, writeBytes: 5_000, fee: 5_000_000 };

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
      sawLedger(outcome.ledger);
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
