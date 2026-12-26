/**
 * What the pages read on testnet: a wallet, a balance, and what became of a
 * transaction.
 */
import {
  Address,
  Contract,
  Operation,
  scValToNative,
} from "@stellar/stellar-sdk/base";
import type { ScVal } from "@stellar/stellar-sdk/xdr";
import { toHex } from "../spc/encoding";
import type { Token } from "./calls";
import type { Contact, Site } from "./display";
import { WalletError } from "./errors";
import { latestLedger } from "./ledger";
import { WALLET_CODE_HASH } from "./network";
import { request, server } from "./rpc";
import { simulate } from "./transactions";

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
