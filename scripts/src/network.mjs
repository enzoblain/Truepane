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

/** The published page. The scripts never open it: they only write its name. */
export const SITE = {
  origin: "https://enzoblain.github.io",
  rpId: "enzoblain.github.io",
  icon: "https://enzoblain.github.io/Truepane/instrument.png",
};
