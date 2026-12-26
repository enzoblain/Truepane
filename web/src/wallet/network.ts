/** Testnet settings of the web app. The shared ones also serve `scripts/`. */
import { Networks } from "@stellar/stellar-sdk/base";
import { explorerUrl } from "../shared/network.mjs";

export {
  explorerUrl,
  FRIENDBOT_URL,
  NOBODY,
  PLAIN_CODE_HASH,
  RPC_URL,
  WALLET_CODE_HASH,
  XLM,
} from "../shared/network.mjs";

export const NETWORK_PASSPHRASE = Networks.TESTNET;

/** Explorer page of an account or a contract, told apart by its address. */
export function addressUrl(address: string): string {
  return explorerUrl(address.startsWith("C") ? "contract" : "account", address);
}
