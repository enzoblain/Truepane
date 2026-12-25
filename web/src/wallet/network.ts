/** Testnet settings of the web app. The shared ones also serve `scripts/`. */
import { Networks } from "@stellar/stellar-sdk/base";
import { explorerUrl } from "../shared/network.mjs";

export {
  explorerUrl,
  FRIENDBOT_URL,
  NOBODY,
  RPC_URL,
  WALLET_CODE_HASH,
  XLM,
} from "../shared/network.mjs";

export const NETWORK_PASSPHRASE = Networks.TESTNET;

/**
 * Code of `soroban/plain`, the ordinary passkey account that only the
 * hacked-page demo creates. Installed the same way.
 */
export const PLAIN_CODE_HASH =
  "145953e949f2432f05e1a054539d4eb7d38e72f93885d46e6e190c5038e4f3c7";

/** Explorer page of an account or a contract, told apart by its address. */
export function addressUrl(address: string): string {
  return explorerUrl(address.startsWith("C") ? "contract" : "account", address);
}
