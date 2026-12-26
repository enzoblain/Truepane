/**
 * Public testnet settings. They are constants, not environment variables: every
 * visitor receives them anyway, and none of them is secret.
 */

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";

/**
 * Code of `soroban/wallet`, installed once on testnet. Every wallet refers to
 * it, so nobody uploads it again. docs/testnet.md says how it was built.
 */
export const WALLET_CODE_HASH =
  "e687408efe6cc6d1733159acbb8b8251f763256ae676e5dccd554dfe5ff3bcba";

/**
 * Code of `soroban/plain`, the ordinary passkey account that only the
 * hacked-page demo creates. Installed the same way.
 */
export const PLAIN_CODE_HASH =
  "145953e949f2432f05e1a054539d4eb7d38e72f93885d46e6e190c5038e4f3c7";

/** Testnet XLM as a token contract, with the name the dialog shows. */
export const XLM = {
  address: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  currency: "XLM",
  decimals: 7,
};

/** Reads are simulated, so their source account does not have to exist. */
export const NOBODY =
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/**
 * Ledgers between the preparation of an approval and its expiration: about five
 * minutes. soroban/README.md explains why it is short.
 */
export const LIFETIME_LEDGERS = 60;

/**
 * Page of a transaction, an account or a contract on a testnet explorer.
 *
 * @param {"tx" | "account" | "contract"} kind
 * @param {string} id
 */
export const explorerUrl = (kind, id) =>
  `https://stellar.expert/explorer/testnet/${kind}/${id}`;
