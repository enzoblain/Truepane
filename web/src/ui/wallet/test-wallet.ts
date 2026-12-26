/**
 * The wallet page for component tests: the real page and its real modules. Only
 * the browser and testnet are fake.
 */
import { Keypair } from "@stellar/stellar-sdk/base";
import { vi } from "vitest";
import type { WalletState } from "../../wallet/chain";
import type { Failure } from "../../wallet/errors";
import { paymentKey } from "../../wallet/sent";
import {
  type Activity,
  loadWallet,
  saveNewWallet,
  saveWallet,
} from "../../wallet/store";
import { $, contract, showPage } from "../test-page";
import type { WalletPage } from "./session";

const chain = vi.hoisted(() => ({ lookUp: vi.fn(), readWallet: vi.fn() }));
const spc = vi.hoisted(() => ({ openDialog: vi.fn() }));
const authorization = vi.hoisted(() => ({
  isFresh: () => true,
  prepareCall: vi.fn(),
  submitCall: vi.fn(),
}));
vi.mock("../../wallet/chain", () => chain);
vi.mock("../../spc/browser", () => spc);
vi.mock("../../wallet/authorization", () => authorization);

export { authorization, chain, spc };

export const ID = contract(1);
export const KARIM = Keypair.random().publicKey();
export const LEA = Keypair.random().publicKey();
export const STRANGER = Keypair.random().publicKey();
export const usd = { address: contract(2), currency: "USD", decimals: 7 };
export const xlm = { address: contract(3), currency: "XLM", decimals: 7 };
export const EXPIRES = 1_060;
export const DRAFT = `truepane.pay.${ID}`;

/** A wallet as testnet answers it, with what a test needs to change. */
export const wallet = (
  contacts = [KARIM, LEA],
  tokens = [usd, xlm],
  changes: Partial<WalletState> = {},
) =>
  ({
    id: ID,
    ledgerTime: 1_000,
    tokens: tokens.map((token) => ({ ...token, balance: 1_000_0000000n })),
    contacts: contacts.map((address) => ({
      name: address === KARIM ? "Karim" : "Lea",
      address,
      activeAt: 1,
    })),
    contactDelay: 60,
    recoveryAddress: KARIM,
    recoveryDelay: 86_400,
    recovery: null,
    ...changes,
  }) as unknown as WalletState;

const own = (activity: Activity[] = []) => ({
  wallet: ID,
  credential: { id: "id", publicKeySpki: "", registeredAt: "" },
  payerSecret: Keypair.random().secret(),
  salt: "salt",
  activity,
});

/** The payment that {@link reviewFiveToKarim} asks for, sent before. */
export const toKarim = (
  result: Activity["result"],
  at = new Date(),
): Activity => ({
  label: "Pay 5.00 USD to Karim",
  hash: "ab".repeat(32),
  at: at.toISOString(),
  result,
  expires: EXPIRES,
  payment: paymentKey({
    kind: "pay",
    token: usd,
    to: KARIM,
    units: 50_000_000n,
  }) as string,
});

export const review = () => $<HTMLDialogElement>("review");
/** What the payment form held before a reload. */
export const draft = (
  to: string,
  token: string,
  amount: string,
  address = "",
) =>
  sessionStorage.setItem(
    DRAFT,
    JSON.stringify({
      "pay-to": to,
      "pay-token": token,
      "pay-amount": amount,
      "pay-address": address,
    }),
  );

/** The page's own error: each opening loads the modules again. */
export async function failure(kind: Failure) {
  const { WalletError } = await import("../../wallet/errors");
  return new WalletError(kind);
}

/** Creates a wallet in this browser, then opens its page. */
export async function open(activity: Activity[] = []): Promise<void> {
  const saved = own(activity);
  saveNewWallet(saved);
  await show({ id: ID, own: saved, support: { ok: true } });
}

/** Opens the page again on what the browser stored. */
export async function reload(): Promise<void> {
  // The timers of the tab before are gone with it.
  vi.clearAllTimers();
  const saved = loadWallet();
  if (!saved?.wallet) throw new Error("No wallet");
  await show({
    id: saved.wallet,
    own: { ...saved, wallet: saved.wallet },
    support: { ok: true },
  });
}

/** Opens the page of any wallet. */
export async function show(next: WalletPage): Promise<void> {
  showPage("index.html");
  const { showWallet } = await import("./page");
  await showWallet(next);
}

/** Another tab stores a transaction for the same wallet. */
export function otherTabSends(activity: Activity): void {
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  saveWallet({ ...saved, activity: [activity, ...saved.activity] });
}

export async function click(id: string): Promise<void> {
  $(id).click();
  await vi.advanceTimersByTimeAsync(10);
}

export async function reviewFiveToKarim(): Promise<void> {
  $("pay-to").value = KARIM;
  $("pay-token").value = usd.address;
  $("pay-amount").value = "5";
  await click("pay-review");
}

/** An empty browser, a fake clock and a wallet that answers. */
export function startAgain(): void {
  vi.useFakeTimers();
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  chain.readWallet.mockResolvedValue(wallet());
  chain.lookUp.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: EXPIRES - 1,
    oldestLedger: 1,
  });
  authorization.prepareCall.mockImplementation(async (_, call) => ({
    call,
    expires: EXPIRES,
    requested: {},
    lines: {
      payeeName: "Karim",
      total: { value: "5.00", currency: "USD" },
      instrument: { displayName: "", details: "" },
    },
  }));
  spc.openDialog.mockResolvedValue({ assertion: {} });
}

/** Stands for the network: it calls the hook, then gives or refuses a hash. */
export function network(
  hash: string,
  outcome: () => unknown = () => {},
): string[] {
  const sent: string[] = [];
  authorization.submitCall.mockImplementation(
    async (_call, _assertion, _payer, beforeSend) => {
      beforeSend(hash);
      sent.push(hash);
      await outcome();
      return hash;
    },
  );
  return sent;
}
