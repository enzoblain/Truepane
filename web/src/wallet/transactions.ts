/** Transactions on testnet: build, simulate, sign, send, and wait. */
import {
  Account,
  BASE_FEE,
  type Keypair,
  type Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction } from "@stellar/stellar-sdk/rpc";
import type { SorobanTransactionData } from "@stellar/stellar-sdk/xdr";
import { eventErrors } from "../shared/contract-errors.mjs";
import { toHex } from "../spc/encoding";
import { findContractError, WalletError } from "./errors";
import { accountExists } from "./ledger";
import { NETWORK_PASSPHRASE, NOBODY } from "./network";
import { describe, pause, REQUEST_MS, request, server, within } from "./rpc";

type XdrOperation = Parameters<TransactionBuilder["addOperation"]>[0];

/** Seconds during which the network may include a transaction. */
const TRANSACTION_LIFETIME = 60;
/** Extra attempts, one second apart, before the outcome is called unknown. */
const POLL_ATTEMPTS = TRANSACTION_LIFETIME + 15;
/** Paid from testnet XLM: high enough to be included when testnet is busy. */
const FEE = String(Number(BASE_FEE) * 100);

/**
 * Builds a transaction to simulate or to sign.
 *
 * @param resources what the call may read, write and spend, when no simulation
 *   fills it in
 */
export function build(
  source: Account,
  operations: XdrOperation[],
  resources?: SorobanTransactionData,
): Transaction {
  const builder = new TransactionBuilder(source, {
    fee: FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  for (const operation of operations) builder.addOperation(operation);
  if (resources) builder.setSorobanData(resources);
  return builder.setTimeout(TRANSACTION_LIFETIME).build();
}

/** Simulates one contract call. Throws what the contract answers. */
export async function simulate(
  operation: XdrOperation,
  source = new Account(NOBODY, "0"),
): Promise<{
  transaction: Transaction;
  result: Api.SimulateTransactionSuccessResponse;
}> {
  const transaction = build(source, [operation]);
  const result = await request(() => server.simulateTransaction(transaction));
  if (Api.isSimulationError(result)) {
    const error = findContractError(
      `${eventErrors(result.events)} ${result.error}`,
    );
    throw new WalletError(
      error ? { kind: "refused", error } : { kind: "failed" },
      result.error,
    );
  }
  return { transaction, result };
}

/** The account that signs and pays for transactions. */
export async function loadPayer(payer: Keypair): Promise<Account> {
  if (!(await accountExists(payer.publicKey()))) {
    throw new WalletError({ kind: "payer-missing" });
  }
  return request(() => server.getAccount(payer.publicKey()));
}

/** Sends a signed transaction and waits for its result. Returns its hash. */
export async function send(transaction: Transaction): Promise<string> {
  const id = toHex(transaction.hash());
  for (let attempt = 0; ; attempt += 1) {
    let sent: Api.SendTransactionResponse;
    try {
      sent = await within(REQUEST_MS, server.sendTransaction(transaction));
    } catch (error) {
      // The request may have arrived even if its answer did not.
      throw new WalletError(
        { kind: "unknown-outcome", hash: id },
        describe(error),
      );
    }
    if (sent.status === "ERROR") {
      throw new WalletError(
        { kind: "failed" },
        `Not accepted: ${sent.errorResult?.result.type ?? "no reason given"}`,
      );
    }
    if (sent.status !== "TRY_AGAIN_LATER") break;
    if (attempt === 5) throw new WalletError({ kind: "network" }, sent.status);
    await pause(2000);
  }

  let outcome: Api.GetTransactionResponse;
  try {
    outcome = await within(
      2 * POLL_ATTEMPTS * 1000,
      server.pollTransaction(id, {
        attempts: POLL_ATTEMPTS,
        sleepStrategy: () => 1000,
      }),
    );
  } catch (error) {
    throw new WalletError(
      { kind: "unknown-outcome", hash: id },
      describe(error),
    );
  }
  if (outcome.status === Api.GetTransactionStatus.SUCCESS) return id;
  if (outcome.status === Api.GetTransactionStatus.NOT_FOUND) {
    throw new WalletError({ kind: "unknown-outcome", hash: id });
  }
  // The transaction result says only "refused": the code is in the events.
  const error = findContractError(eventErrors(outcome.diagnosticEventsXdr));
  throw new WalletError(
    error ? { kind: "refused", error, hash: id } : { kind: "failed", hash: id },
    `Transaction ${id}: ${outcome.resultXdr.result.type}`,
  );
}

/** Signs and sends classic operations, all or nothing. */
export async function submitClassic(
  payer: Keypair,
  operations: XdrOperation[],
  otherSigners: Keypair[] = [],
): Promise<string> {
  const transaction = build(await loadPayer(payer), operations);
  transaction.sign(payer, ...otherSigners);
  return send(transaction);
}

/**
 * Simulates, signs and sends one contract call.
 *
 * @param beforeSend receives the hash just before the transaction leaves. If it
 *   throws, nothing is sent.
 */
export async function submitContractCall(
  payer: Keypair,
  operation: XdrOperation,
  beforeSend?: (hash: string) => void,
): Promise<string> {
  const source = await loadPayer(payer);
  const { transaction, result } = await simulate(operation, source);
  const ready = assembleTransaction(transaction, result).build();
  ready.sign(payer);
  beforeSend?.(toHex(ready.hash()));
  return send(ready);
}
