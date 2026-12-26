/** What exists on testnet, and the faucet that opens accounts there. */
import { Contract, Keypair } from "@stellar/stellar-sdk/base";
import {
  LedgerKey,
  LedgerKeyAccount,
  LedgerKeyContractCode,
} from "@stellar/stellar-sdk/xdr";
import { fromHex } from "../spc/encoding";
import { WalletError } from "./errors";
import { FRIENDBOT_URL } from "./network";
import { describe, REQUEST_MS, request, server } from "./rpc";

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
