/** Builds contract calls and the authorization entries that approve them. */
import {
  Address,
  buildAuthorizationEntryPreimage,
  hash,
  nativeToScVal,
  Operation,
} from "@stellar/stellar-sdk/base";
import {
  InvokeContractArgs,
  ScMapEntry,
  ScVal,
  SorobanAddressCredentials,
  SorobanAuthorizationEntry,
  SorobanAuthorizedFunction,
  SorobanAuthorizedInvocation,
  SorobanCredentials,
} from "@stellar/stellar-sdk/xdr";
import { NETWORK_PASSPHRASE } from "./network.mjs";

export const address = (value) => Address.fromString(value).toScVal();
export const text = (value) => nativeToScVal(value, { type: "string" });
export const u64 = (value) => nativeToScVal(value, { type: "u64" });
export const u32 = (value) => nativeToScVal(value, { type: "u32" });
export const i128 = (value) => nativeToScVal(value, { type: "i128" });

/** A contract struct: a map whose keys are symbols in alphabetical order. */
export function struct(members) {
  return ScVal.scvMap(
    Object.keys(members)
      .sort()
      .map(
        (key) =>
          new ScMapEntry({ key: ScVal.scvSymbol(key), val: members[key] }),
      ),
  );
}

/** One contract call. @typedef {{ contract: string, name: string, args: ScVal[] }} Call */

/** @returns {Call} */
export function transfer(token, from, to, units) {
  return {
    contract: token,
    name: "transfer",
    args: [address(from), address(to), i128(units)],
  };
}

/** @param {Call} call @param {SorobanAuthorizationEntry[]} [auth] */
export function toOperation({ contract, name, args }, auth) {
  return Operation.invokeContractFunction({
    contract,
    function: name,
    args,
    auth,
  });
}

function toInvocation({ contract, name, args }, subInvocations = []) {
  return new SorobanAuthorizedInvocation({
    function: SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new InvokeContractArgs({
        contractAddress: Address.fromString(contract).toScAddress(),
        functionName: name,
        args,
      }),
    ),
    subInvocations,
  });
}

/**
 * The entry that authorizes `call` for `wallet`, not signed yet.
 *
 * @param {string} wallet
 * @param {Call} call
 * @param {bigint} nonce
 * @param {number} expiration last ledger at which it can be used
 * @param {Call[]} [hidden] calls approved by the same signature
 */
export function authorization(wallet, call, nonce, expiration, hidden = []) {
  return new SorobanAuthorizationEntry({
    credentials: SorobanCredentials.sorobanCredentialsAddress(
      new SorobanAddressCredentials({
        address: Address.fromString(wallet).toScAddress(),
        nonce,
        signatureExpirationLedger: expiration,
        signature: ScVal.scvVoid(),
      }),
    ),
    rootInvocation: toInvocation(
      call,
      hidden.map((other) => toInvocation(other)),
    ),
  });
}

/** The 32 bytes that the dialog signs for an entry, as base64url. */
export function challengeOf(entry) {
  const preimage = buildAuthorizationEntryPreimage(
    entry,
    entry.credentials.value.signatureExpirationLedger,
    NETWORK_PASSPHRASE,
  );
  return Buffer.from(hash(preimage.toXdr())).toString("base64url");
}

/** Returns the entry with the signature in the form `__check_auth` reads. */
export function withSignature(entry, assertion) {
  const { address, nonce, signatureExpirationLedger } = entry.credentials.value;
  return new SorobanAuthorizationEntry({
    credentials: SorobanCredentials.sorobanCredentialsAddress(
      new SorobanAddressCredentials({
        address,
        nonce,
        signatureExpirationLedger,
        signature: struct({
          authenticator_data: ScVal.scvBytes(assertion.authenticatorData),
          client_data_json: ScVal.scvBytes(assertion.clientDataJSON),
          signature: ScVal.scvBytes(assertion.signature),
        }),
      }),
    ),
    rootInvocation: entry.rootInvocation,
  });
}
