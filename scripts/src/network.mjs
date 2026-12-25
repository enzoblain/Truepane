/** Public testnet settings. None of them is secret. */
import { Networks } from "@stellar/stellar-sdk/base";

export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";

/** Code of `soroban/wallet`, already installed on testnet: docs/testnet.md. */
export const WALLET_CODE_HASH =
  "e687408efe6cc6d1733159acbb8b8251f763256ae676e5dccd554dfe5ff3bcba";

/** Testnet XLM as a token contract, with the name the dialog shows. */
export const XLM = {
  address: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  currency: "XLM",
  decimals: 7,
};

/**
 * Page of a transaction or a contract on a testnet explorer.
 *
 * @param {"tx" | "contract"} kind
 * @param {string} id
 */
export const explorerUrl = (kind, id) =>
  `https://stellar.expert/explorer/testnet/${kind}/${id}`;
