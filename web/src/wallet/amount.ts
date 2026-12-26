/** Reads the amounts that a person types. */
export { amountText } from "../shared/dialog.mjs";

export type ParsedAmount =
  { ok: true; units: bigint } | { ok: false; message: string };

/**
 * Reads an amount typed by a person. A comma is refused rather than guessed:
 * `1,000` is one or a thousand depending on the country.
 */
export function parseAmount(text: string, decimals: number): ParsedAmount {
  const clean = text.replace(/\s/g, "");
  if (clean === "") {
    return { ok: false, message: "Enter an amount, such as 5.00." };
  }
  if (clean.includes(",")) {
    return {
      ok: false,
      message: "Use a point for decimals and no thousands mark, such as 5.00.",
    };
  }
  const match = /^(\d*)\.?(\d*)$/.exec(clean);
  const [whole = "", fraction = ""] = match?.slice(1) ?? [];
  if (!match || whole + fraction === "") {
    return { ok: false, message: "Enter an amount in digits, such as 5.00." };
  }
  if (fraction.length > decimals) {
    return {
      ok: false,
      message: `Use at most ${decimals} decimals for this token.`,
    };
  }
  const units = BigInt(whole + fraction.padEnd(decimals, "0"));
  if (units === 0n) {
    return { ok: false, message: "Enter an amount above zero." };
  }
  return { ok: true, units };
}
