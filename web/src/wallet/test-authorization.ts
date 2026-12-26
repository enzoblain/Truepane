/** Builds the authorizations that a simulation asks a wallet for. */
import { Address } from "@stellar/stellar-sdk/base";
import {
  InvokeContractArgs,
  ScVal,
  SorobanAddressCredentials,
  SorobanAuthorizationEntry,
  SorobanAuthorizedFunction,
  SorobanAuthorizedInvocation,
  SorobanCredentials,
} from "@stellar/stellar-sdk/xdr";

/** An unsigned entry of `wallet` for a `transfer` without arguments. */
export function unsignedTransfer(
  wallet: string,
  token: string,
  nonce: bigint,
): SorobanAuthorizationEntry {
  return new SorobanAuthorizationEntry({
    credentials: SorobanCredentials.sorobanCredentialsAddressV2(
      new SorobanAddressCredentials({
        address: Address.fromString(wallet).toScAddress(),
        nonce,
        signatureExpirationLedger: 0,
        signature: ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new SorobanAuthorizedInvocation({
      function:
        SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new InvokeContractArgs({
            contractAddress: Address.fromString(token).toScAddress(),
            functionName: "transfer",
            args: [],
          }),
        ),
      subInvocations: [],
    }),
  });
}
