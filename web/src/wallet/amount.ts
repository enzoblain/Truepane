/** Fewest decimals written, as in the contract. */
const MIN_DECIMALS = 2;

/**
 * Writes an amount exactly as the contract does: in full, never rounded, and
 * without the zeros that follow the second decimal.
 */
export function amountText(units: bigint, decimals: number): string {
  const digits = units.toString().padStart(decimals + 1, "0");
  const point = digits.length - decimals;
  let fraction = digits.slice(point);
  while (fraction.length > MIN_DECIMALS && fraction.endsWith("0")) {
    fraction = fraction.slice(0, -1);
  }
  return `${digits.slice(0, point)}.${fraction.padEnd(MIN_DECIMALS, "0")}`;
}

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
