/**
 * A testnet in memory, for the tests: a faucet, an RPC and one wallet that
 * checks the signed text roughly as the contract does. It proves nothing about
 * the contract, only what the scripts send and how they read the answers.
 */
import { mock } from "node:test";
import {
  Account,
  Address,
  nativeToScVal,
  SorobanDataBuilder,
  scValToNative,
} from "@stellar/stellar-sdk/base";
import {
  InvokeContractArgs,
  ScError,
  ScErrorCode,
  ScVal,
} from "@stellar/stellar-sdk/xdr";
import { CONTACT } from "../src/cases.mjs";
import {
  addressLines,
  amountText,
  contactLines,
  messageLines,
} from "../src/dialog.mjs";
import { XLM } from "../src/network.mjs";
import { server } from "../src/rpc.mjs";

/** Address of the only wallet it creates: any valid contract address. */
export const WALLET =
  "CDWDNQQBDIYTVZNOV6EAYGMNOMDG27SBPUM45REL36P2C22C7AIUQCHM";
const LEDGER = 1_000;
const LEDGER_SECONDS = 5;
const ALREADY_USED = ScError.sceAuth(ScErrorCode.scecExistingValue);

const errorEvent = (error) => ({
  event: {
    body: { value: { topics: [ScVal.scvError(error)], data: ScVal.scvVoid() } },
  },
});

/** Name, arguments and signature of a call, as plain values. @returns {any} */
function decode({ func, auth }) {
  if (!(func.value instanceof InvokeContractArgs)) return { name: func.type };
  const [entry] = auth;
  const signature = entry && scValToNative(entry.credentials.value.signature);
  return {
    name: func.value.functionName.toString(),
    args: func.value.args.map((arg) => scValToNative(arg)),
    nonce: entry?.credentials.value.nonce,
    hidden: entry?.rootInvocation.subInvocations.length > 0,
    signed:
      signature &&
      JSON.parse(Buffer.from(signature.client_data_json).toString()),
  };
}

/**
 * Replaces the faucet, the RPC and the pauses until `mock.restoreAll()`.
 *
 * @param {object} [options]
 * @param {boolean} [options.codeInstalled] whether it has the wallet's code
 * @param {(call: { name: string, args: any[] }) => boolean} [options.accepts]
 *   calls that the wallet accepts whatever their text says
 */
export function fakeTestnet({
  codeInstalled = true,
  accepts = () => false,
} = {}) {
  /** Everything included in a ledger, in order. @type {string[]} */
  const sent = [];
  /** Each contract created. @type {{ salt: string, settings: any[] }[]} */
  const created = [];
  const outcomes = new Map();
  const usedNonces = new Set();
  let codeLive = codeInstalled;
  let now = 1_000;
  let nextNonce = 1n;
  let balance = 0n;
  /** @type {{ name: string, address: string, active_at: bigint }[]} */
  let contacts = [];

  /** Why the wallet refuses a signed call, if it does. */
  function refusal({ name, args, nonce, hidden, signed }) {
    if (accepts({ name, args })) return null;
    if (!signed.payment) return ScError.sceContract(144);
    if (name === "approve") return ScError.sceContract(131);
    if (hidden) return ScError.sceContract(130);
    let lines = messageLines(`Add contact ${args[0]}`, args[1]);
    if (name === "transfer") {
      const [, to, units] = args;
      const value = amountText(units, XLM.decimals);
      const contact = contacts.find(({ address }) => address === to);
      lines =
        contact && now >= Number(contact.active_at)
          ? contactLines(contact.name, value, XLM.currency)
          : addressLines(to, value, XLM.currency);
    }
    const { payeeName, total, instrument } = signed.payment;
    if (payeeName !== lines.payeeName) return ScError.sceContract(147);
    if (total.value !== lines.total.value) return ScError.sceContract(148);
    if (instrument.details !== lines.instrument.details) {
      return ScError.sceContract(149);
    }
    return usedNonces.has(nonce) ? ALREADY_USED : null;
  }

  /** What a call that needs no signature answers. */
  function answer({ name, args }) {
    switch (name) {
      case "hostFunctionTypeCreateContractV2":
        return Address.fromString(WALLET).toScVal();
      case "contacts":
        return nativeToScVal(contacts);
      case "contacts_revision":
        return nativeToScVal(BigInt(contacts.length), { type: "u64" });
      case "balance":
        return nativeToScVal(args[0] === WALLET ? balance : 0n);
      default:
        return ScVal.scvVoid();
    }
  }

  const needsWallet = ({ name, args }) =>
    name === "add_contact" ||
    (["transfer", "approve"].includes(name) && args[0] === WALLET);

  function simulate({ operations: [operation] }) {
    const call = decode(operation);
    const success = {
      _parsed: true,
      latestLedger: LEDGER,
      minResourceFee: "100",
      transactionData: new SorobanDataBuilder(),
      result: { auth: [], retval: answer(call) },
    };
    if (!needsWallet(call)) return success;
    if (!call.signed) {
      if (call.name === "add_contact" && call.args[0] === "Karlm") {
        return refused(ScError.sceContract(111));
      }
      const nonce = nextNonce;
      nextNonce += 1n;
      const auth = [{ credentials: { value: { nonce } } }];
      return { ...success, result: { auth, retval: ScVal.scvVoid() } };
    }
    const error = refusal(call);
    return error ? refused(error) : success;
  }

  const refused = (error) => ({
    latestLedger: LEDGER,
    error: "HostError",
    events: [errorEvent(error)],
  });

  /** Includes a transaction. Returns the error that makes it fail, if any. */
  function include({ operations }) {
    if (operations[0].type === "createAccount") {
      const { startingBalance } = operations[0];
      sent.push(`open ${operations.length} accounts of ${startingBalance} XLM`);
      return null;
    }
    const call = decode(operations[0]);
    const error = needsWallet(call) ? refusal(call) : null;
    if (error) {
      sent.push(`refused ${call.name}`);
      return error;
    }
    if (call.name === "hostFunctionTypeUploadContractWasm") codeLive = true;
    if (call.name === "hostFunctionTypeCreateContractV2") {
      const { constructorArgs, contractIdPreimage } = operations[0].func.value;
      created.push({
        salt: Buffer.from(contractIdPreimage.value.salt.value).toString("hex"),
        settings: constructorArgs.map((arg) => scValToNative(arg)),
      });
    }
    if (call.name === "transfer") {
      const [from, to, units] = call.args;
      balance += to === WALLET ? units : 0n;
      balance -= from === WALLET ? units : 0n;
      if (from === WALLET) call.name = "payment";
    }
    if (call.name === "add_contact" && call.args[0] === CONTACT) {
      contacts = [
        { name: CONTACT, address: call.args[1], active_at: BigInt(now + 60) },
      ];
    }
    if (call.signed) usedNonces.add(call.nonce);
    sent.push(call.name.replace("hostFunctionType", ""));
    return null;
  }

  mock.method(globalThis, "setTimeout", (run) => setImmediate(run));
  mock.method(globalThis, "fetch", async () => new Response("{}"));
  mock.method(server, "getAccount", async (id) => new Account(id, "7"));
  mock.method(server, "getHealth", async () => {
    now += LEDGER_SECONDS;
    return {
      latestLedger: LEDGER,
      latestLedgerCloseTime: `${now}`,
      oldestLedger: LEDGER - 100,
      oldestLedgerCloseTime: `${now - 100 * LEDGER_SECONDS}`,
    };
  });
  mock.method(server, "getLedgerEntries", async () => ({
    latestLedger: LEDGER,
    entries: codeLive ? [{ liveUntilLedgerSeq: LEDGER + 1 }] : [],
  }));
  mock.method(server, "simulateTransaction", async (tx) => simulate(tx));
  mock.method(server, "sendTransaction", async (tx) => {
    outcomes.set(Buffer.from(tx.hash()).toString("hex"), include(tx));
    return { status: "PENDING" };
  });
  mock.method(server, "getTransaction", async (hash) => {
    const error = outcomes.get(hash);
    return {
      status: error ? "FAILED" : "SUCCESS",
      ledger: LEDGER,
      createdAt: now,
      diagnosticEventsXdr: error ? [errorEvent(error)] : [],
    };
  });
  return { sent, created };
}
