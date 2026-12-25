import { Address, nativeToScVal, Operation } from "@stellar/stellar-sdk/base";

/** A token the wallet may pay with. */
export interface Token {
  address: string;
  /** Three letters, as the dialog shows them. */
  currency: string;
  decimals: number;
}

/** The only calls the owner can approve. */
export type OwnerCall =
  | { kind: "pay"; token: Token; to: string; units: bigint }
  | { kind: "add-contact"; name: string; address: string; revision: bigint }
  | { kind: "remove-contact"; name: string; address: string; revision: bigint }
  | { kind: "cancel-recovery"; to: string; readyAt: bigint };

const address = (value: string) => Address.fromString(value).toScVal();
const u64 = (value: bigint) => nativeToScVal(value, { type: "u64" });

/** Builds the contract call that an approval authorizes. */
export function toOperation(wallet: string, call: OwnerCall) {
  switch (call.kind) {
    case "pay":
      return Operation.invokeContractFunction({
        contract: call.token.address,
        function: "transfer",
        args: [
          address(wallet),
          address(call.to),
          nativeToScVal(call.units, { type: "i128" }),
        ],
      });
    case "add-contact":
      return Operation.invokeContractFunction({
        contract: wallet,
        function: "add_contact",
        args: [
          nativeToScVal(call.name, { type: "string" }),
          address(call.address),
          u64(call.revision),
        ],
      });
    case "remove-contact":
      return Operation.invokeContractFunction({
        contract: wallet,
        function: "remove_contact",
        args: [address(call.address), u64(call.revision)],
      });
    case "cancel-recovery":
      return Operation.invokeContractFunction({
        contract: wallet,
        function: "cancel_recovery",
        args: [address(call.to), u64(call.readyAt)],
      });
  }
}
