import { expect, it } from "vitest";
import { addressProblem } from "./address";
import { findContractError } from "./errors";
import { nameProblem } from "./names";

const KARIM = "GAURU36VE7SI6CIM35PVFC5P5IBR4VAMNNKDF7YPGFDY2COQL3ZAM2JJ";
const WALLET = "CC5JYXZR4YMBFKZ2WXJT3ZAZOAKPFQR2RYVJFTV4UQDCFRHSF5OE5DRO";

it.each(["Karim", "Lea", "Jean Paul", "abcdefghijklmnop"])(
  "accepts the name %j",
  (name) => expect(nameProblem(name, [])).toBeNull(),
);

it.each([
  "",
  "abcdefghijklmnopq",
  "Karim2",
  "Léa",
  " Karim",
  "Jean  Paul",
  "Add contact",
  "aclcl contact",
  "Cancel recovery",
])("refuses the name %j", (name) => {
  expect(nameProblem(name, [])).not.toBeNull();
});

it.each([
  ["KARIM", "Karim"],
  ["Karlm", "Karim"],
  ["Karirn", "Karim"],
  ["vvill", "Will"],
  ["clan", "Dan"],
])("refuses %j next to %j", (name, existing) => {
  expect(nameProblem(name, [existing])).toContain(existing);
});

it("accepts accounts and contracts, but not the wallet itself", () => {
  expect(addressProblem(KARIM, WALLET)).toBeNull();
  expect(addressProblem(WALLET)).toBeNull();
  expect(addressProblem(WALLET, WALLET)).not.toBeNull();
  // One character changed: the checksum catches it.
  expect(addressProblem(KARIM.replace("RU", "RV"))).not.toBeNull();
});

it("names the wallet's own error before the token's", () => {
  expect(
    findContractError("Error(Contract, #10) then Error(Contract, #147)"),
  ).toEqual({ code: 147, name: "WrongPayee" });
  expect(findContractError("Error(Contract, #13)")?.name).toBe(
    "TrustlineMissingError",
  );
  expect(findContractError("Error(Auth, InvalidAction)")).toBeNull();
});
