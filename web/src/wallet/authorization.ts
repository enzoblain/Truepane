/**
 * An approval in three separate steps: prepare the authorization, let the
 * dialog sign it (`spc/browser.ts`), then attach the signature and send.
 */
import {
  Address,
  buildAuthorizationEntryPreimage,
  hash,
  type Keypair,
  Operation,
  type SorobanDataBuilder,
} from "@stellar/stellar-sdk/base";
import {
  type HostFunction,
  ScMapEntry,
  ScVal,
  SorobanAddressCredentials,
  SorobanAuthorizationEntry,
  SorobanCredentials,
} from "@stellar/stellar-sdk/xdr";
import type { PaymentFields } from "../spc/client-data";
import { toBase64Url } from "../spc/encoding";
import { derToRaw, toLowS } from "../spc/signature";
import type { Assertion } from "../spc/verify";
import { type OwnerCall, toOperation } from "./calls";
import type { WalletState } from "./chain";
import { type DialogLines, dialogLines, paymentFields } from "./display";
import { WalletError } from "./errors";
import { latestLedger } from "./ledger";
import { NETWORK_PASSPHRASE } from "./network";
import { LIFETIME_LEDGERS } from "./sent";
import { simulate, submitContractCall } from "./transactions";

/** After this, a prepared approval is prepared again before the dialog opens. */
const FRESH_MS = 60_000;

/** A call waiting for the owner's approval. */
export interface PreparedCall {
  call: OwnerCall;
  func: HostFunction;
  entry: SorobanAuthorizationEntry;
  lines: DialogLines;
  /** What the page asks the dialog to show. */
  requested: PaymentFields;
  /** Last ledger at which the approval can be used. */
  expires: number;
  /** Browser clock, in milliseconds. */
  preparedAt: number;
  /** Resources of the call without the check of its signature. */
  resources: SorobanDataBuilder;
}

/** Returns the 32 bytes the dialog must sign for an authorization entry. */
export function authorizationHash(
  entry: SorobanAuthorizationEntry,
  expirationLedger: number,
): Uint8Array {
  const preimage = buildAuthorizationEntryPreimage(
    entry,
    expirationLedger,
    NETWORK_PASSPHRASE,
  );
  return hash(preimage.toXdr());
}

/**
 * Simulates the call to learn whether the network would accept it and which
 * authorization it needs, then fixes the expiration and the challenge.
 *
 * @throws WalletError when the contract refuses the call.
 */
export async function prepareCall(
  wallet: Pick<WalletState, "id" | "contacts" | "site">,
  call: OwnerCall,
): Promise<PreparedCall> {
  const [{ transaction, result }, ledger] = await Promise.all([
    simulate(toOperation(wallet.id, call)),
    latestLedger(),
  ]);
  const operation = transaction.operations[0];
  const entry = result.result?.auth[0];
  if (
    operation?.type !== "invokeHostFunction" ||
    !entry ||
    result.result?.auth.length !== 1 ||
    Address.fromScAddress(addressCredentials(entry).address).toString() !==
      wallet.id
  ) {
    throw new WalletError(
      { kind: "failed" },
      "The simulation asked for an unexpected authorization",
    );
  }
  // About five minutes: soroban/README.md explains why it is short.
  const expiration = ledger.sequence + LIFETIME_LEDGERS;
  const lines = dialogLines(call, wallet.contacts, ledger.time);
  return {
    call,
    func: operation.func,
    entry: withCredentials(entry, expiration, ScVal.scvVoid()),
    lines,
    requested: paymentFields(
      lines,
      wallet.site,
      toBase64Url(authorizationHash(entry, expiration)),
    ),
    expires: expiration,
    preparedAt: Date.now(),
    resources: result.transactionData,
  };
}

/** Tells whether enough of the authorization's life is left for the dialog. */
export function isFresh(prepared: PreparedCall): boolean {
  return Date.now() - prepared.preparedAt < FRESH_MS;
}

function withCredentials(
  entry: SorobanAuthorizationEntry,
  signatureExpirationLedger: number,
  signature: ScVal,
): SorobanAuthorizationEntry {
  const { address, nonce } = addressCredentials(entry);
  const credentials = new SorobanAddressCredentials({
    address,
    nonce,
    signatureExpirationLedger,
    signature,
  });
  return new SorobanAuthorizationEntry({
    credentials:
      entry.credentials.type === "sorobanCredentialsAddressV2"
        ? SorobanCredentials.sorobanCredentialsAddressV2(credentials)
        : SorobanCredentials.sorobanCredentialsAddress(credentials),
    rootInvocation: entry.rootInvocation,
  });
}

/**
 * Version 2, the network's default, also signs the wallet's address. The
 * contract receives only the hash, so it accepts both.
 */
function addressCredentials(entry: SorobanAuthorizationEntry) {
  const { credentials } = entry;
  if (
    credentials.type === "sorobanCredentialsAddress" ||
    credentials.type === "sorobanCredentialsAddressV2"
  ) {
    return credentials.value;
  }
  throw new WalletError(
    { kind: "failed" },
    `Unexpected credentials: ${credentials.type}`,
  );
}

/** Encodes what the browser returned in the form `__check_auth` reads. */
export function signatureValue(assertion: Assertion): ScVal {
  const member = (name: string, bytes: Uint8Array) =>
    new ScMapEntry({ key: ScVal.scvSymbol(name), val: ScVal.scvBytes(bytes) });
  // The host requires the keys in alphabetical order.
  return ScVal.scvMap([
    member("authenticator_data", assertion.authenticatorData),
    member("client_data_json", assertion.clientDataJSON),
    member("signature", toLowS(derToRaw(assertion.signature))),
  ]);
}

/** Attaches the signature to the call. */
export function signedOperation(prepared: PreparedCall, assertion: Assertion) {
  const signed = withCredentials(
    prepared.entry,
    addressCredentials(prepared.entry).signatureExpirationLedger,
    signatureValue(assertion),
  );
  return Operation.invokeHostFunction({ func: prepared.func, auth: [signed] });
}

/**
 * Attaches the signature and sends the call. `payer` pays the fee; its own
 * signature gives it no right over the wallet.
 *
 * @param beforeSend receives the hash just before the transaction leaves. If it
 *   throws, nothing is sent.
 * @returns the transaction hash
 * @throws WalletError when the simulation or the network refuses it.
 */
export function submitCall(
  prepared: PreparedCall,
  assertion: Assertion,
  payer: Keypair,
  beforeSend: (hash: string) => void,
): Promise<string> {
  return submitContractCall(
    payer,
    signedOperation(prepared, assertion),
    beforeSend,
  );
}
