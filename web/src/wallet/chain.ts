/** Everything that talks to testnet: reads, simulations and transactions. */
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  scValToNative,
  type Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction, Server } from "@stellar/stellar-sdk/rpc";
import {
  type DiagnosticEvent,
  LedgerKey,
  LedgerKeyAccount,
  LedgerKeyContractCode,
  type ScVal,
  type SorobanTransactionData,
} from "@stellar/stellar-sdk/xdr";
import { fromHex, toHex } from "../spc/encoding";
import type { Token } from "./calls";
import type { Contact, Site } from "./display";
import { findContractError, WalletError } from "./errors";
import {
  FRIENDBOT_URL,
  NETWORK_PASSPHRASE,
  RPC_URL,
  WALLET_CODE_HASH,
} from "./network";

type XdrOperation = Parameters<TransactionBuilder["addOperation"]>[0];

const server = new Server(RPC_URL);
/** Seconds during which the network may include a transaction. */
const TRANSACTION_LIFETIME = 60;
/** Longest wait for one answer, in milliseconds. */
const REQUEST_MS = 20_000;
/** After this, the same question is asked a second time. */
const SLOW_MS = 6_000;
/** Pause after a quick failure, such as too many requests. */
const PAUSE_MS = 1_000;
/** Extra attempts, one second apart, before the outcome is called unknown. */
const POLL_ATTEMPTS = TRANSACTION_LIFETIME + 15;
/** Paid from testnet XLM: high enough to be included when testnet is busy. */
const FEE = String(Number(BASE_FEE) * 100);
/** Reads are simulated, so their source account does not have to exist. */
const NOBODY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** The RPC client throws plain objects as well as errors. */
function describe(error: unknown): string {
  if (error instanceof AggregateError) return describe(error.errors.at(-1));
  return error instanceof Error ? String(error) : JSON.stringify(error);
}

/** Gives up on an answer that does not come. */
function within<T>(milliseconds: number, answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`No answer in ${milliseconds / 1000} seconds`)),
      milliseconds,
    );
  });
  return Promise.race([answer, silence]).finally(() => clearTimeout(timer));
}

const pause = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Asks testnet something that changes nothing there. A question that is slow or
 * fails is asked once more on its own, and the first answer wins: testnet can
 * take 15 seconds for one request out of many.
 */
async function request<T>(run: () => Promise<T>): Promise<T> {
  const first = run();
  try {
    return await within(SLOW_MS, first);
  } catch {
    // Asked again below.
  }
  try {
    await Promise.race([pause(PAUSE_MS), first.catch(() => pause(PAUSE_MS))]);
    return await within(REQUEST_MS, Promise.any([first, run()]));
  } catch (error) {
    throw new WalletError({ kind: "network" }, describe(error));
  }
}

/** Ledger number and close time, in seconds. */
export async function latestLedger(): Promise<{
  sequence: number;
  time: number;
}> {
  const { sequence, closeTime } = await request(() => server.getLatestLedger());
  return { sequence, time: Number(closeTime) };
}

async function entryExists(key: LedgerKey): Promise<boolean> {
  const { entries } = await request(() => server.getLedgerEntries(key));
  return entries.length > 0;
}

/** Tells whether an account exists. */
export function accountExists(address: string): Promise<boolean> {
  return entryExists(
    LedgerKey.account(
      new LedgerKeyAccount({
        accountId: Keypair.fromPublicKey(address).xdrPublicKey(),
      }),
    ),
  );
}

/** Issuer flags of an existing account. */
export async function accountFlags(address: string): Promise<number> {
  return (await request(() => server.getAccountEntry(address))).flags;
}

/** Tells whether a contract exists. */
export function contractExists(id: string): Promise<boolean> {
  return entryExists(new Contract(id).getFootprint());
}

/** Ledger key of a contract's code. */
export function codeKey(hash: string): LedgerKey {
  return LedgerKey.contractCode(
    new LedgerKeyContractCode({ hash: fromHex(hash) }),
  );
}

/** Tells whether a contract's code is still installed on testnet. */
export function codeExists(hash: string): Promise<boolean> {
  return entryExists(codeKey(hash));
}

/** Asks Friendbot, testnet's faucet, for 10,000 XLM. */
export async function fund(address: string): Promise<void> {
  try {
    const response = await fetch(`${FRIENDBOT_URL}/?addr=${address}`, {
      signal: AbortSignal.timeout(2 * REQUEST_MS),
    });
    if (response.ok) return;
    throw new Error(`Friendbot answered ${response.status}`);
  } catch (error) {
    throw new WalletError({ kind: "friendbot" }, describe(error));
  }
}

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

/** Lists the contract errors found in diagnostic events, as text. */
function eventErrors(events: readonly DiagnosticEvent[] = []): string {
  return events
    .flatMap(({ event }) => {
      const { topics, data } = event.body.value;
      return [...topics, data].map((value) =>
        value.type === "scvError" && value.value.type === "sceContract"
          ? `Error(Contract, #${value.value.value})`
          : "",
      );
    })
    .join(" ");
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

/** Reads a contract function that needs no approval. */
async function read(contract: string, name: string, ...args: ScVal[]) {
  const { result } = await simulate(
    Operation.invokeContractFunction({ contract, function: name, args }),
  );
  return result.result ? scValToNative(result.result.retval) : undefined;
}

/** Balance of an address, in the token's smallest unit. */
export async function balance(token: string, address: string): Promise<bigint> {
  return read(token, "balance", Address.fromString(address).toScVal());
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

/** What testnet knows of a transaction, and which ledgers it remembers. */
export interface Lookup {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  latestLedger: number;
  oldestLedger: number;
}

/** Looks up a transaction by its hash. */
export async function lookUp(hash: string): Promise<Lookup> {
  const { status, latestLedger, oldestLedger } = await request(() =>
    server.getTransaction(hash),
  );
  return { status, latestLedger, oldestLedger };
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

/** A wallet as the network has it. Times are in seconds. */
export interface WalletState {
  id: string;
  /** Close time of the latest ledger when this was read. */
  ledgerTime: number;
  /** Uncompressed P-256 point. */
  owner: Uint8Array;
  site: Site;
  tokens: (Token & { balance: bigint })[];
  contacts: Contact[];
  revision: bigint;
  contactDelay: number;
  recoveryAddress: string;
  recoveryDelay: number;
  recovery: { to: string; readyAt: bigint } | null;
}

/** Shape of `Config` once decoded. */
interface NativeConfig {
  contact_delay: bigint;
  owner: Uint8Array;
  recovery: string;
  recovery_delay: bigint;
  site: { icon: string; origin: string; rp_id: string };
  tokens: Token[];
}

/** Reads a wallet. Refuses a contract that does not run this wallet's code. */
export async function readWallet(id: string): Promise<WalletState> {
  const { entries } = await request(() =>
    server.getLedgerEntries(new Contract(id).getFootprint()),
  );
  const data = entries[0]?.val;
  if (data?.type !== "contractData") {
    throw new WalletError({ kind: "wallet-missing" });
  }
  const instance = data.value.val;
  const executable =
    instance.type === "scvContractInstance" ? instance.value.executable : null;
  const codeHash =
    executable?.type === "contractExecutableWasm"
      ? toHex(executable.wasmHash.toXdr())
      : "";
  if (codeHash !== WALLET_CODE_HASH) {
    throw new WalletError({ kind: "not-a-wallet" });
  }

  const [ledger, config, contacts, revision, recovery] = await Promise.all([
    latestLedger(),
    read(id, "config") as Promise<NativeConfig>,
    read(id, "contacts") as Promise<
      { active_at: bigint; address: string; name: string }[]
    >,
    read(id, "contacts_revision") as Promise<bigint>,
    read(id, "recovery") as Promise<{ ready_at: bigint; to: string } | null>,
  ]);
  const tokens = await Promise.all(
    config.tokens.map(async (token) => ({
      ...token,
      balance: await balance(token.address, id),
    })),
  );
  return {
    id,
    ledgerTime: ledger.time,
    owner: config.owner,
    site: {
      origin: config.site.origin,
      rpId: config.site.rp_id,
      icon: config.site.icon,
    },
    tokens,
    contacts: contacts.map(({ active_at, address, name }) => ({
      name,
      address,
      activeAt: Number(active_at),
    })),
    revision,
    contactDelay: Number(config.contact_delay),
    recoveryAddress: config.recovery,
    recoveryDelay: Number(config.recovery_delay),
    recovery: recovery ? { to: recovery.to, readyAt: recovery.ready_at } : null,
  };
}
