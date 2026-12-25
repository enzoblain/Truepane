/** Contracts and their code on testnet. */
import { Address, Contract, hash, Operation } from "@stellar/stellar-sdk/base";
import { LedgerKey, LedgerKeyContractCode } from "@stellar/stellar-sdk/xdr";
import { readEntries } from "./rpc.mjs";
import { simulate } from "./transactions.mjs";

/** Ledger key of a code. @param {string} codeHash in hexadecimal */
export const codeKey = (codeHash) =>
  LedgerKey.contractCode(
    new LedgerKeyContractCode({ hash: Buffer.from(codeHash, "hex") }),
  );

/** Ledger key of a contract, with everything in its instance. */
export const instanceKey = (contract) => new Contract(contract).getFootprint();

/** Tells whether a contract's code can be used now. */
export async function codeIsLive(codeHash) {
  const { entries, latestLedger } = await readEntries([codeKey(codeHash)]);
  return entries.length > 0 && entries[0].liveUntilLedgerSeq >= latestLedger;
}

/** Installs a contract's code. Returns its hash, in hexadecimal. */
export async function installCode(payer, wasm) {
  const codeHash = Buffer.from(hash(wasm)).toString("hex");
  if (!(await codeIsLive(codeHash))) {
    await payer.submit(Operation.uploadContractWasm({ wasm }));
  }
  return codeHash;
}

/** Creates a contract. Returns its address and the transaction. */
export async function createContract(payer, codeHash, constructorArgs) {
  const operation = Operation.createCustomContract({
    address: Address.fromString(payer.address),
    wasmHash: Buffer.from(codeHash, "hex"),
    salt: crypto.getRandomValues(new Uint8Array(32)),
    constructorArgs,
  });
  const { result } = await simulate(operation, payer.address);
  const contract = Address.fromScVal(result.retval).toString();
  return { contract, created: await payer.submit(operation) };
}
