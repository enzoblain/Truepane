/**
 * The demo page for component tests: the real page, where only the browser and
 * testnet are fake.
 */
import { Keypair } from "@stellar/stellar-sdk/base";
import { vi } from "vitest";
import {
  $,
  contract,
  otherTabRemoves as removeWallet,
  showPage,
} from "../src/ui/test-page";
import { dialogLines } from "../src/wallet/display";
import type { Failure } from "../src/wallet/errors";
import { type SavedWallet, saveNewWallet } from "../src/wallet/store";
import { saveDemo } from "./store";

const chain = vi.hoisted(() => ({
  balance: vi.fn(),
  lookUp: vi.fn(),
  readWallet: vi.fn(),
}));
const spc = vi.hoisted(() => ({ checkSupport: vi.fn(), openDialog: vi.fn() }));
const authorization = vi.hoisted(() => ({
  isFresh: vi.fn(),
  prepareCall: vi.fn(),
  submitCall: vi.fn(),
}));
const force = vi.hoisted(() => ({ sendWithoutSimulation: vi.fn() }));
const plain = vi.hoisted(() => ({
  openPrompt: vi.fn(),
  openStranger: vi.fn(),
  refill: vi.fn(),
  setUp: vi.fn(),
}));
vi.mock("../src/wallet/chain", () => chain);
vi.mock("../src/spc/browser", () => spc);
vi.mock("../src/wallet/authorization", () => authorization);
vi.mock("./force", () => force);
vi.mock("./plain", () => plain);

export { authorization, chain, force, plain, spc };

export const WALLET = contract(1);
export const PLAIN = contract(4);
export const KARIM = Keypair.random().publicKey();
export const STRANGER = Keypair.random().publicKey();
/** In seconds, when the fake testnet answers. */
const LEDGER_TIME = 100;
export const HASH = "cd".repeat(32);
export const credential = { id: "id", publicKeySpki: "", registeredAt: "" };

/** The page's own class: each test loads the modules again. */
export async function failure(kind: Failure) {
  const { WalletError } = await import("../src/wallet/errors");
  return new WalletError(kind);
}

/** Lets everything that is not waiting for a test end. */
export const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
export const modeInput = (mode: string) =>
  document.querySelector(`input[value="${mode}"]`) as HTMLInputElement;

/** The wallet of this browser, made again before each test. */
export let own: SavedWallet;

/** Another tab removes the wallet of this page. */
export const otherTabRemoves = (replaced: boolean) =>
  removeWallet(own, replaced, { wallet: contract(9) });

/** The network refuses what is sent, with this error. */
export function refuseWith(code: number, name: string): void {
  const refuse = async (...args: unknown[]) => {
    (args.at(-1) as (hash: string) => void)(HASH);
    throw await failure({
      kind: "refused",
      error: { code, name },
      hash: HASH,
    });
  };
  force.sendWithoutSimulation.mockImplementation(refuse);
  authorization.submitCall.mockImplementation(refuse);
}

/** Opens the page as a new tab would, or again after a reload. */
export async function open(): Promise<void> {
  showPage("demo/index.html");
  await import("./main");
  await settled();
}
export async function click(id: string): Promise<void> {
  $(id).click();
  await settled();
}
export async function choose(mode: string): Promise<void> {
  modeInput(mode).click();
  await settled();
}

/** A browser with a wallet and an ordinary account, and testnet that answers. */
export function startAgain(): void {
  vi.resetAllMocks();
  localStorage.clear();
  own = {
    wallet: WALLET,
    karim: KARIM,
    credential,
    payerSecret: Keypair.random().secret(),
    salt: "salt",
    activity: [],
  };
  saveNewWallet(own);
  saveDemo(own, {
    wallet: WALLET,
    stranger: STRANGER,
    credential: { ...credential, id: "ordinary" },
    plain: PLAIN,
    results: [],
  });
  spc.checkSupport.mockResolvedValue({ ok: true });
  spc.openDialog.mockResolvedValue({ assertion: {} });
  plain.openPrompt.mockResolvedValue({});
  chain.balance.mockResolvedValue(10_000_000_000n);
  chain.readWallet.mockResolvedValue({
    id: WALLET,
    ledgerTime: LEDGER_TIME,
    site: { origin: "https://w.example", rpId: "w.example", icon: "i" },
    tokens: [
      {
        address: contract(2),
        currency: "USD",
        decimals: 7,
        balance: 10_000_000_000n,
      },
    ],
    contacts: [{ name: "Karim", address: KARIM, activeAt: 1 }],
  });
  authorization.isFresh.mockReturnValue(true);
  authorization.prepareCall.mockImplementation(async (from, call) => ({
    call,
    lines: dialogLines(call, from.contacts, LEDGER_TIME),
    expires: 160,
    requested: { challenge: "real", payeeName: "computed from the call" },
  }));
  authorization.submitCall.mockImplementation(
    async (_call, _assertion, _payer, beforeSend) => {
      beforeSend(HASH);
      return HASH;
    },
  );
}
