/**
 * Public testnet settings. They are constants, not environment variables: every
 * visitor receives them anyway, and none of them is secret.
 */
import { Networks } from "@stellar/stellar-sdk/base";

export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";
/**
 * Code of `soroban/wallet`, installed once on testnet. Every wallet refers to
 * it, so nobody uploads it again. docs/testnet.md says how it was built.
 */
export const WALLET_CODE_HASH =
  "e687408efe6cc6d1733159acbb8b8251f763256ae676e5dccd554dfe5ff3bcba";
/** Testnet XLM, as a token contract. */
export const XLM_CONTRACT =
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

const EXPLORER = "https://stellar.expert/explorer/testnet";

/** Page of a transaction, an account or a contract on a testnet explorer. */
export function explorerUrl(
  kind: "tx" | "account" | "contract",
  id: string,
): string {
  return `${EXPLORER}/${kind}/${id}`;
}

/** Same, for an address of either kind. */
export function addressUrl(address: string): string {
  return explorerUrl(address.startsWith("C") ? "contract" : "account", address);
}
