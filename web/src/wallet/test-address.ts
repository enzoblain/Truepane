/** Addresses for tests. */
import { StrKey } from "@stellar/stellar-sdk/base";

/** A valid contract address made of one repeated byte. */
export const contract = (byte: number) =>
  StrKey.encodeContract(new Uint8Array(32).fill(byte));
