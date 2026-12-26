/** What the contracts read, encoded as the replay script does. */
import { Address, nativeToScVal } from "@stellar/stellar-sdk/base";
import { contractValues } from "../shared/contract-values.mjs";

export const { address, bytes, i128, signatureValue, text, u64, walletArgs } =
  contractValues({ Address, nativeToScVal });
