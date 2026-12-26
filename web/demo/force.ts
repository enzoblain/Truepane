/**
 * Sends a call that the contract refuses. An honest client stops at the
 * simulation, which already fails; the demo goes on, to leave a failed
 * transaction that anyone can look up.
 */
import {
  Contract,
  type Keypair,
  SorobanDataBuilder,
} from "@stellar/stellar-sdk/base";
import { forcedResources } from "../src/shared/forced.mjs";
import { toHex } from "../src/spc/encoding";
import type { Assertion } from "../src/spc/verify";
import {
  type PreparedCall,
  signedOperation,
} from "../src/wallet/authorization";
import { codeKey } from "../src/wallet/ledger";
import { WALLET_CODE_HASH } from "../src/wallet/network";
import { build, loadPayer, send } from "../src/wallet/transactions";

/**
 * Signs and sends the call without simulating it.
 *
 * @param beforeSend receives the hash just before the transaction leaves. If it
 *   throws, nothing is sent.
 * @returns the hash, only if the network accepted the call after all
 * @throws WalletError with the contract's refusal and the transaction's hash
 */
export async function sendWithoutSimulation(
  wallet: string,
  prepared: PreparedCall,
  assertion: Assertion,
  payer: Keypair,
  beforeSend: (hash: string) => void,
): Promise<string> {
  const source = await loadPayer(payer);
  const resources = forcedResources(SorobanDataBuilder, prepared.resources, [
    new Contract(wallet).getFootprint(),
    codeKey(WALLET_CODE_HASH),
  ]);
  const transaction = build(
    source,
    [signedOperation(prepared, assertion)],
    resources,
  );
  transaction.sign(payer);
  beforeSend(toHex(transaction.hash()));
  return send(transaction);
}
