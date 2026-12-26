/** The file that keeps the recovery key. */
import type { Keypair } from "@stellar/stellar-sdk/base";

/** Where the commands that use the recovery key are explained. */
export const RECOVERY_GUIDE =
  "https://github.com/enzoblain/Truepane/blob/main/web/README.md#recovering-a-wallet";

/**
 * What a person must keep to recover a wallet: the key alone is useless without
 * the wallet's address.
 */
export function recoveryFile(wallet: string, key: Keypair): string {
  return `Truepane recovery, Stellar testnet

Wallet address: ${wallet}
Recovery address: ${key.publicKey()}
Recovery key (secret): ${key.secret()}

If the passkey is lost, this key can move the wallet's funds after one day.
Anyone who has it can do the same, unless the owner cancels in time.
The Truepane page cannot start or finish a recovery. The commands are here:
${RECOVERY_GUIDE}
`;
}
