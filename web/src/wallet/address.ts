/** Stellar addresses: what a person types, and how the page shortens them. */
import { StrKey } from "@stellar/stellar-sdk/base";

/**
 * Says what is wrong with an address typed by a person, or null when the
 * wallet can use it.
 *
 * @param own the wallet's own address, which is never a useful answer
 */
export function addressProblem(address: string, own?: string): string | null {
  if (address === "") return "Enter a Stellar address, starting with G or C.";
  if (address.startsWith("S")) {
    return "This looks like a secret key. Clear it, and enter an address starting with G or C.";
  }
  if (address.startsWith("M")) {
    return "Enter the G address behind this M address: the payment dialog could not show its extra number.";
  }
  if (address === own)
    return "Enter another address: this is the wallet itself.";
  if (StrKey.isValidEd25519PublicKey(address)) return null;
  if (StrKey.isValidContract(address)) return null;
  return "Check this address: it should have 56 characters and start with G or C.";
}

/** Removes the spaces that come with a copied address. */
export function cleanAddress(text: string): string {
  return text.replace(/\s/g, "");
}

/** First and last characters, for places that link to the full address. */
export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-6)}`;
}
