/**
 * Creates a wallet from the browser alone. A throwaway account made here and
 * funded by Friendbot pays for everything, and issues the test dollars.
 */
import {
  Address,
  Asset,
  AuthImmutableFlag,
  hash,
  Keypair,
  nativeToScVal,
  Operation,
  StrKey,
} from "@stellar/stellar-sdk/base";
import {
  ContractIdPreimage,
  ContractIdPreimageFromAddress,
  HashIdPreimage,
  HashIdPreimageContractId,
  type ScVal,
} from "@stellar/stellar-sdk/xdr";
import type { StoredCredential } from "../spc/browser";
import { fromBase64Url, fromHex, toBase64Url } from "../spc/encoding";
import { balance } from "./chain";
import type { Site } from "./display";
import { WalletError } from "./errors";
import {
  accountExists,
  accountFlags,
  codeExists,
  contractExists,
  fund,
} from "./ledger";
import { NETWORK_PASSPHRASE, WALLET_CODE_HASH, XLM } from "./network";
import { addActivity, type SavedWallet } from "./store";
import { submitClassic, submitContractCall } from "./transactions";

/** Seconds. The shortest the contract allows, so that a demo can wait for it. */
export const CONTACT_DELAY = 60;
/** Seconds (one day): time to notice, and still short enough to try. */
export const RECOVERY_DELAY = 24 * 60 * 60;
/** Test dollars given to a new wallet, in units of 7 decimals. */
export const STARTING_USD = 1_000n * 10_000_000n;
/** XLM lent to the example payee: its account and one trustline need 1.5. */
const PAYEE_XLM = "10";
/** An uncompressed P-256 point ends every SPKI encoding of the key. */
const PUBLIC_KEY_BYTES = 65;

/** The passkey as a contract reads it. */
export function ownerKey({ publicKeySpki }: StoredCredential): ScVal {
  return nativeToScVal(fromBase64Url(publicKeySpki).slice(-PUBLIC_KEY_BYTES), {
    type: "bytes",
  });
}

export const STEPS = [
  { id: "account", label: "Fund a throwaway account that pays the fees" },
  { id: "payee", label: "Open a test account for Karim, an example payee" },
  { id: "token", label: "Issue the test dollars" },
  { id: "wallet", label: "Create the wallet contract" },
  { id: "funds", label: "Send 1,000 test USD and 10,000 test XLM to it" },
] as const;
export type StepId = (typeof STEPS)[number]["id"];

const newSalt = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/** Starts a wallet from a new passkey. Nothing is sent yet. */
export function newWallet(credential: StoredCredential): SavedWallet {
  return {
    credential,
    payerSecret: Keypair.random().secret(),
    salt: newSalt(),
    activity: [],
  };
}

/**
 * Makes the recovery key and fixes the address of the wallet that will name it.
 * A key that was not confirmed is dropped, with the address it was shown with:
 * no contract exists there yet, since {@link createWallet} needs the
 * confirmation.
 */
export function offerRecovery(saved: SavedWallet): {
  key: Keypair;
  wallet: string;
} {
  saved.salt = newSalt();
  return { key: Keypair.random(), wallet: walletAddress(saved) };
}

/** Address of the wallet, known before it is created. */
export function walletAddress({ payerSecret, salt }: SavedWallet): string {
  const payer = Keypair.fromSecret(payerSecret).publicKey();
  return contractAddress(Address.fromString(payer), fromBase64Url(salt));
}

const text = (value: string) => nativeToScVal(value, { type: "string" });
const u64 = (value: number) => nativeToScVal(value, { type: "u64" });
const address = (value: string) => Address.fromString(value).toScVal();

/** Contract structs are maps whose keys are symbols, in alphabetical order. */
function struct(members: Record<string, ScVal>): ScVal {
  return nativeToScVal(members, {
    type: Object.fromEntries(
      Object.keys(members).map((key) => [key, ["symbol", null]]),
    ),
  });
}

/**
 * Opens an account that accepts the test dollars. Its key is needed for this one
 * transaction and is then forgotten.
 *
 * @param before operations to run first in the same transaction
 */
export async function openTestAccount(
  payer: Keypair,
  usd: Asset,
  before: Parameters<typeof submitClassic>[1] = [],
): Promise<{ address: string; hash: string }> {
  const key = Keypair.random();
  const hash = await submitClassic(
    payer,
    [
      ...before,
      Operation.createAccount({
        destination: key.publicKey(),
        startingBalance: PAYEE_XLM,
      }),
      Operation.changeTrust({ asset: usd, source: key.publicKey() }),
    ],
    [key],
  );
  return { address: key.publicKey(), hash };
}

/** Issues test dollars to an account or a contract. */
export function mint(
  payer: Keypair,
  usdContract: string,
  to: string,
  units: bigint,
): Promise<string> {
  return submitContractCall(
    payer,
    Operation.invokeContractFunction({
      contract: usdContract,
      function: "mint",
      args: [address(to), nativeToScVal(units, { type: "i128" })],
    }),
  );
}

/** Arguments of the wallet's constructor, in order. */
export function constructorArgs(
  credential: StoredCredential,
  site: Site,
  usdContract: string,
  recovery: string,
): ScVal[] {
  return [
    ownerKey(credential),
    struct({
      icon: text(site.icon),
      origin: text(site.origin),
      rp_id: text(site.rpId),
    }),
    nativeToScVal([
      struct({ address: address(usdContract), currency: text("USD") }),
      struct({ address: address(XLM.address), currency: text(XLM.currency) }),
    ]),
    address(recovery),
    u64(CONTACT_DELAY),
    u64(RECOVERY_DELAY),
  ];
}

/** Address of a contract, known before it is created. */
export function contractAddress(deployer: Address, salt: Uint8Array): string {
  const preimage = HashIdPreimage.envelopeTypeContractId(
    new HashIdPreimageContractId({
      networkId: hash(new TextEncoder().encode(NETWORK_PASSPHRASE)),
      contractIdPreimage: ContractIdPreimage.contractIdPreimageFromAddress(
        new ContractIdPreimageFromAddress({
          address: deployer.toScAddress(),
          salt,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

/**
 * Runs the steps that are not done yet, so a failed creation can be resumed,
 * even after a reload. Each step first looks at what testnet already has.
 *
 * @param onStep called when a step starts
 * @param save called when `saved` changed
 */
export async function createWallet(
  saved: SavedWallet,
  site: Site,
  onStep: (step: StepId) => void,
  save: () => void,
): Promise<void> {
  const recovery = saved.ownRecovery ?? saved.savedRecovery;
  // A wallet must never name a key that nobody has.
  if (!recovery) throw new Error("The recovery address is not confirmed");
  const payer = Keypair.fromSecret(saved.payerSecret);
  const usd = new Asset("USD", payer.publicKey());
  const usdContract = usd.contractId(NETWORK_PASSPHRASE);
  const salt = fromBase64Url(saved.salt);
  const deployer = Address.fromString(payer.publicKey());
  const record = (label: string, hash: string) => {
    addActivity(saved, {
      label,
      hash,
      at: new Date().toISOString(),
      result: "done",
    });
    save();
  };

  onStep("account");
  if (!(await codeExists(WALLET_CODE_HASH))) {
    throw new WalletError({ kind: "code-missing" });
  }
  if (!(await accountExists(payer.publicKey()))) await fund(payer.publicKey());

  onStep("payee");
  if (!saved.karim) {
    // Without this flag, the issuer could later freeze the wallet's USD. Once
    // set, asking for it again is an error.
    const locked = (await accountFlags(payer.publicKey())) & AuthImmutableFlag;
    const karim = await openTestAccount(
      payer,
      usd,
      locked ? [] : [Operation.setOptions({ setFlags: AuthImmutableFlag })],
    );
    saved.karim = karim.address;
    record("Open Karim's test account", karim.hash);
  }

  onStep("token");
  if (!(await contractExists(usdContract))) {
    const issued = await submitContractCall(
      payer,
      Operation.createStellarAssetContract({ asset: usd }),
    );
    record("Create the test USD contract", issued);
  }

  onStep("wallet");
  const wallet = walletAddress(saved);
  if (!(await contractExists(wallet))) {
    const created = await submitContractCall(
      payer,
      Operation.createCustomContract({
        address: deployer,
        wasmHash: fromHex(WALLET_CODE_HASH),
        salt,
        constructorArgs: constructorArgs(
          saved.credential,
          site,
          usdContract,
          recovery,
        ),
      }),
    );
    record("Create the wallet contract", created);
  }

  onStep("funds");
  const [usdBalance, xlmBalance] = await Promise.all([
    balance(usdContract, wallet),
    balance(XLM.address, wallet),
  ]);
  await Promise.all([
    usdBalance > 0n ||
      mint(payer, usdContract, wallet, STARTING_USD).then((hash) =>
        record("Send 1,000 test USD to the wallet", hash),
      ),
    xlmBalance > 0n || fund(wallet),
  ]);
  saved.wallet = wallet;
  save();
}
