/** Creates the wallet that the cases try to rob, with money and a contact. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ScVal } from "@stellar/stellar-sdk/xdr";
import { approve } from "./approval.mjs";
import { address, struct, text, toOperation, transfer, u64 } from "./calls.mjs";
import { CONTACT } from "./cases.mjs";
import { codeIsLive, createContract, installCode } from "./contracts.mjs";
import { messageLines, paymentText } from "./dialog.mjs";
import { NetworkError } from "./errors.mjs";
import { explorerUrl, SITE, WALLET_CODE_HASH, XLM } from "./network.mjs";
import { link, step } from "./report.mjs";
import { read } from "./transactions.mjs";

/** Seconds: the shortest delay the contract allows. */
export const DELAY = 60;
const WALLET_FUNDS = 10_000_000_000n;

/**
 * Finds the code to deploy, or explains how to install it.
 *
 * @param {import("./payer.mjs").Payer} payer
 * @param {string} [wasmPath] code to install, instead of the published one
 * @returns {Promise<string>} its hash
 * @throws {NetworkError} when testnet no longer has it
 */
export async function findCode(payer, wasmPath) {
  if (wasmPath) {
    // npm changes the folder; the path was typed in the one it started from.
    const from = process.env.INIT_CWD ?? process.cwd();
    return installCode(payer, readFileSync(resolve(from, wasmPath)));
  }
  if (await codeIsLive(WALLET_CODE_HASH)) return WALLET_CODE_HASH;
  throw new NetworkError(
    [
      "The wallet's code is no longer on testnet: testnet was reset, or the code expired.",
      "Build it (Rust and Stellar CLI needed, see README.md) and let this script install it, from the repository root:",
      "  (cd soroban && stellar contract build)",
      "  npm --prefix scripts run replay -- --wasm soroban/target/wasm32v1-none/release/truepane_wallet.wasm",
    ].join("\n"),
  );
}

/**
 * Creates a wallet, then sends it 1,000 XLM and adds the contact in parallel.
 *
 * @param {object} by
 * @param {import("./payer.mjs").Payer} by.funder pays, and holds the recovery
 * @param {import("./payer.mjs").Payer} by.contactPayer sends the new contact
 * @param {{ point: Buffer, privateKey: import("node:crypto").KeyObject }} by.owner
 * @param {string} by.codeHash
 * @param {string} by.karim address of the contact
 * @returns {Promise<string>} its address
 */
export async function createWallet({
  funder,
  contactPayer,
  owner,
  codeHash,
  karim,
}) {
  step(`Creating a wallet from code ${codeHash}`);
  const { contract: wallet, created } = await createContract(funder, codeHash, [
    ScVal.scvBytes(owner.point),
    struct({
      icon: text(SITE.icon),
      origin: text(SITE.origin),
      rp_id: text(SITE.rpId),
    }),
    ScVal.scvVec([
      struct({ address: address(XLM.address), currency: text(XLM.currency) }),
    ]),
    address(funder.address),
    u64(DELAY),
    u64(DELAY),
  ]);
  step(`Wallet ${explorerUrl("contract", wallet)}`);
  step(`Created ${link(created)}`);

  const [funded, contactAdded] = await Promise.all([
    funder.submit(
      toOperation(transfer(XLM.address, funder.address, wallet, WALLET_FUNDS)),
    ),
    addContact(wallet, owner, karim, contactPayer),
  ]);
  step(`1,000 XLM sent to it ${link(funded)}`);
  step(`Contact ${CONTACT} added ${link(contactAdded)}`);
  return wallet;
}

async function addContact(wallet, owner, karim, payer) {
  const revision = await read(wallet, "contacts_revision");
  const { operation } = await approve(
    wallet,
    owner,
    {
      contract: wallet,
      name: "add_contact",
      args: [text(CONTACT), address(karim), u64(revision)],
    },
    (challenge) =>
      paymentText(
        messageLines(`Add contact ${CONTACT}`, karim),
        SITE,
        challenge,
      ),
  );
  return payer.submit(operation);
}

/** What left the wallet since it was funded, in the smallest unit of XLM. */
export async function spentBy(wallet) {
  return WALLET_FUNDS - (await read(XLM.address, "balance", [address(wallet)]));
}
