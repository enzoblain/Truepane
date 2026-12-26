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
import { toHex } from "../src/spc/encoding";
import type { Assertion } from "../src/spc/verify";
import {
  type PreparedCall,
  signedOperation,
} from "../src/wallet/authorization";
import { codeKey } from "../src/wallet/ledger";
import { WALLET_CODE_HASH } from "../src/wallet/network";
import { build, loadPayer, send } from "../src/wallet/transactions";

/** More than the wallet's check needs, about 5 million instructions. */
const INSTRUCTIONS = 20_000_000;
const DISK_READ_BYTES = 5_000;
const WRITE_BYTES = 5_000;
/** Stroops (0.5 XLM of testnet), so that the fee is never the reason. */
const RESOURCE_FEE = 5_000_000;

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
  // The simulation without signature did not run the wallet's check, so what
  // that check reads may be missing. The network refuses a key listed twice.
  const recorded = new SorobanDataBuilder(prepared.resources.build());
  const known = new Set(
    [...recorded.getReadWrite(), ...recorded.getReadOnly()].map((key) =>
      key.toXdr("base64"),
    ),
  );
  const missing = [
    new Contract(wallet).getFootprint(),
    codeKey(WALLET_CODE_HASH),
  ].filter((key) => !known.has(key.toXdr("base64")));
  const resources = recorded
    .appendFootprint(missing, [])
    .setResources(INSTRUCTIONS, DISK_READ_BYTES, WRITE_BYTES)
    .setResourceFee(RESOURCE_FEE)
    .build();
  const transaction = build(
    source,
    [signedOperation(prepared, assertion)],
    resources,
  );
  transaction.sign(payer);
  beforeSend(toHex(transaction.hash()));
  return send(transaction);
}
