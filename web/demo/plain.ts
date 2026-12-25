/** The ordinary passkey account (`soroban/plain`) and its passkey prompt. */
import {
  Address,
  Asset,
  hash,
  Keypair,
  nativeToScVal,
  Operation,
} from "@stellar/stellar-sdk/base";
import { createPasskey } from "../src/spc/browser";
import { fromBase64Url, fromHex, toBytes } from "../src/spc/encoding";
import type { Assertion } from "../src/spc/verify";
import {
  balance,
  codeExists,
  contractExists,
  submitContractCall,
} from "../src/wallet/chain";
import { WalletError } from "../src/wallet/errors";
import { NETWORK_PASSPHRASE, PLAIN_CODE_HASH } from "../src/wallet/network";
import {
  contractAddress,
  mint,
  openTestAccount,
  ownerKey,
  STARTING_USD,
} from "../src/wallet/setup";
import type { SavedWallet } from "../src/wallet/store";
import type { Demo } from "./store";

const TIMEOUT_MS = 3 * 60 * 1000;

type OwnWallet = SavedWallet & { wallet: string };

/** The test dollars of a wallet made in this browser. */
function usdOf({ payerSecret }: SavedWallet) {
  const payer = Keypair.fromSecret(payerSecret);
  const asset = new Asset("USD", payer.publicKey());
  return { payer, asset, contract: asset.contractId(NETWORK_PASSPHRASE) };
}

/**
 * Prepares the comparison: the stranger's account, the ordinary account, and
 * the same funds on both sides. Steps already done are skipped, so a failed
 * setup can be resumed. Must be called from a click.
 *
 * @param onStep receives what is going on, for the page to say it
 * @param save called when `demo` changed. If it throws, the setup stops.
 */
export async function setUp(
  own: OwnWallet,
  demo: Demo,
  onStep: (text: string) => void,
  save: () => void,
): Promise<void> {
  const { payer, asset } = usdOf(own);
  if (!demo.credential) {
    onStep("Confirm the new passkey in the browser's prompt.");
    const date = new Date().toISOString().slice(0, 10);
    demo.credential = await createPasskey(`Ordinary account ${date}`);
    save();
  }
  onStep("Step 1 of 3: opening the stranger's account…");
  if (!(await codeExists(PLAIN_CODE_HASH))) {
    throw new WalletError({ kind: "code-missing" });
  }
  if (!demo.stranger) {
    demo.stranger = (await openTestAccount(payer, asset)).address;
    save();
  }
  onStep("Step 2 of 3: creating the ordinary account…");
  // The passkey fixes the address, so that a creation whose answer was lost is
  // found again instead of being repeated.
  const salt = hash(fromBase64Url(demo.credential.publicKeySpki));
  const deployer = Address.fromString(payer.publicKey());
  const plain = contractAddress(deployer, salt);
  if (!(await contractExists(plain))) {
    await submitContractCall(
      payer,
      Operation.createCustomContract({
        address: deployer,
        wasmHash: fromHex(PLAIN_CODE_HASH),
        salt,
        constructorArgs: [
          ownerKey(demo.credential),
          nativeToScVal(location.origin, { type: "string" }),
          nativeToScVal(location.hostname, { type: "string" }),
        ],
      }),
    );
  }
  onStep("Step 3 of 3: bringing both accounts to 1,000 test USD…");
  await refill(own, plain);
  demo.plain = plain;
  save();
}

/** Issues what each account lacks to hold 1,000 test dollars. */
export async function refill(own: OwnWallet, plain: string): Promise<void> {
  const { payer, contract } = usdOf(own);
  // One after the other: both transactions leave from the same account.
  for (const account of [own.wallet, plain]) {
    const missing = STARTING_USD - (await balance(contract, account));
    if (missing > 0n) await mint(payer, contract, account, missing);
  }
}

/**
 * Opens an ordinary passkey prompt. It takes a challenge and the site, and has
 * no place for an amount or a payee. Must be called from a click.
 *
 * @throws DOMException when the prompt is cancelled or cannot open.
 */
export async function openPrompt(
  challenge: string,
  credentialId: string,
): Promise<Assertion> {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: fromBase64Url(challenge),
      rpId: location.hostname,
      allowCredentials: [
        { type: "public-key", id: fromBase64Url(credentialId) },
      ],
      userVerification: "required",
      timeout: TIMEOUT_MS,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("The browser returned no passkey");
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    clientDataJSON: toBytes(response.clientDataJSON),
    authenticatorData: toBytes(response.authenticatorData),
    signature: toBytes(response.signature),
  };
}
