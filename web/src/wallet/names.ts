/**
 * The contract's rules for contact names, checked here only to explain them
 * before the dialog opens. The contract decides.
 */
const MAX_NAME = 16;
const RESERVED = ["Add contact", "Remove contact", "Cancel recovery"];
const PAIRS: Record<string, string> = {
  " ": "",
  i: "l",
  m: "rn",
  w: "vv",
  d: "cl",
};

/** Reduces a name to its look, so that two names easily confused are equal. */
export function look(name: string): string {
  return name.toLowerCase().replace(/[ imwd]/g, (char) => PAIRS[char] ?? "");
}

/** Says what is wrong with a new name, or null when the contract accepts it. */
export function nameProblem(
  name: string,
  existing: readonly string[],
): string | null {
  if (name === "") return "Enter a name, such as Karim.";
  if (name.length > MAX_NAME) return `Use at most ${MAX_NAME} letters.`;
  if (!/^[A-Za-z]+( [A-Za-z]+)*$/.test(name)) {
    return "Use only the letters A to Z, with single spaces between words.";
  }
  if (RESERVED.some((opening) => look(name).startsWith(look(opening)))) {
    return "Choose another name: this one starts like a message from the wallet.";
  }
  const twin = existing.find((other) => look(other) === look(name));
  return twin
    ? `Choose another name: this one looks like your contact ${twin}.`
    : null;
}
