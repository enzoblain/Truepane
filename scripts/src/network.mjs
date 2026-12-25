/** Testnet settings of the scripts. The shared ones also serve the web app. */
import { Networks } from "@stellar/stellar-sdk/base";

export {
  explorerUrl,
  FRIENDBOT_URL,
  LIFETIME_LEDGERS,
  NOBODY,
  RPC_URL,
  WALLET_CODE_HASH,
  XLM,
} from "../../web/src/shared/network.mjs";

export const NETWORK_PASSPHRASE = Networks.TESTNET;
