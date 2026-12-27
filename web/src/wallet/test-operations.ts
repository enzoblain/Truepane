/** Reads back what the fake testnet is asked to do in tests. */
import {
  Address,
  Asset,
  scValToNative,
  type xdr,
} from "@stellar/stellar-sdk/base";
import { toHex } from "../spc/encoding";
import { contractAddress } from "./setup";

/** What one contract operation does, in plain values. */
export type Requested =
  | { kind: "create"; address: string; code: string; args: unknown[] }
  | { kind: "create-token"; asset: string }
  | { kind: "call"; contract: string; name: string; args: unknown[] };

/** Decodes an operation, and fails on one that the app never sends. */
export function readOperation({ body }: xdr.Operation): Requested {
  if (body.type !== "invokeHostFunction") throw new Error(body.type);
  const call = body.value.hostFunction;
  if (call.type === "hostFunctionTypeInvokeContract") {
    const { contractAddress: contract, functionName, args } = call.value;
    return {
      kind: "call",
      contract: Address.fromScAddress(contract).toString(),
      name: String(functionName),
      args: args.map((value) => scValToNative(value)),
    };
  }
  if (call.type === "hostFunctionTypeCreateContract") {
    const { contractIdPreimage } = call.value;
    if (contractIdPreimage.type !== "contractIdPreimageFromAsset") {
      throw new Error("Not the contract of an asset");
    }
    const asset = Asset.fromOperation(contractIdPreimage.value);
    return { kind: "create-token", asset: asset.toString() };
  }
  if (call.type !== "hostFunctionTypeCreateContractV2") {
    throw new Error(call.type);
  }
  const { contractIdPreimage, executable, constructorArgs } = call.value;
  if (
    contractIdPreimage.type !== "contractIdPreimageFromAddress" ||
    executable.type !== "contractExecutableWasm"
  ) {
    throw new Error("Not a contract made from installed code");
  }
  const { address, salt } = contractIdPreimage.value;
  return {
    kind: "create",
    address: contractAddress(Address.fromScAddress(address), salt.value),
    code: toHex(executable.value.value),
    args: constructorArgs.map((value) => scValToNative(value)),
  };
}
