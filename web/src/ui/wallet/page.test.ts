// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { Keypair, StrKey } from "@stellar/stellar-sdk/base";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WalletState } from "../../wallet/chain";
import { WalletError } from "../../wallet/errors";
import { LIFETIME_LEDGERS, paymentKey } from "../../wallet/sent";
import {
  type Activity,
  forgetWallet,
  loadWallet,
  saveNewWallet,
  saveWallet,
} from "../../wallet/store";

/** The real page and its real modules; only the browser and testnet are fake. */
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

const html = readFileSync(`${import.meta.dirname}/../../../index.html`, "utf8");
const contract = (byte: number) =>
  StrKey.encodeContract(new Uint8Array(32).fill(byte));
const ID = contract(1);
const KARIM = Keypair.random().publicKey();
const LEA = Keypair.random().publicKey();
const STRANGER = Keypair.random().publicKey();
const usd = { address: contract(2), currency: "USD", decimals: 7 };
const xlm = { address: contract(3), currency: "XLM", decimals: 7 };
const EXPIRES = 1_060;
const DRAFT = `truepane.pay.${ID}`;

const wallet = (contacts = [KARIM, LEA], tokens = [usd, xlm]) =>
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
  }) as unknown as WalletState;

const own = (activity: Activity[] = []) => ({
  wallet: ID,
  credential: { id: "id", publicKeySpki: "", registeredAt: "" },
  payerSecret: Keypair.random().secret(),
  salt: "salt",
  activity,
});

const toKarim = (result: Activity["result"], at = new Date()): Activity => ({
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

const $ = <T extends HTMLElement = HTMLInputElement>(id: string) =>
  document.getElementById(id) as T;
const review = () => $<HTMLDialogElement>("review");
const draft = (to: string, token: string, amount: string, address = "") =>
  sessionStorage.setItem(
    DRAFT,
    JSON.stringify({
      "pay-to": to,
      "pay-token": token,
      "pay-amount": amount,
      "pay-address": address,
    }),
  );

/** Loads the page as a new tab would. */
async function open(activity: Activity[] = []): Promise<void> {
  document.body.innerHTML = html.slice(
    html.indexOf("<body>") + 6,
    html.indexOf('<script type="module"'),
  );
  vi.resetModules();
  const { showWallet } = await import("./page");
  const saved = own(activity);
  saveNewWallet(saved);
  await showWallet({ id: ID, own: saved, support: { ok: true } });
}

/** Another tab stores a transaction for the same wallet. */
function otherTabSends(activity: Activity): void {
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  saveWallet({ ...saved, activity: [activity, ...saved.activity] });
}

async function click(id: string): Promise<void> {
  $(id).click();
  await vi.advanceTimersByTimeAsync(10);
}

async function reviewFiveToKarim(): Promise<void> {
  $("pay-to").value = KARIM;
  $("pay-token").value = usd.address;
  $("pay-amount").value = "5";
  await click("pay-review");
}

beforeEach(() => {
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
});
afterEach(() => vi.useRealTimers());

/** Stands for the network: it calls the hook, then gives or refuses a hash. */
function network(hash: string, outcome: () => void = () => {}) {
  const sent: string[] = [];
  authorization.submitCall.mockImplementation(
    async (_call, _assertion, _payer, beforeSend) => {
      beforeSend(hash);
      sent.push(hash);
      outcome();
      return hash;
    },
  );
  return sent;
}

it("sends a payment once and records it", async () => {
  const sent = network("cd".repeat(32));
  await open();
  await reviewFiveToKarim();
  expect(review().open).toBe(true);
  await click("review-confirm");
  expect(sent).toHaveLength(1);
  expect(loadWallet()?.activity).toMatchObject([
    { hash: "cd".repeat(32), result: "done" },
  ]);
  expect($("pay-amount").value).toBe("");
});

it("asks to compare an address the wallet does not know yet", async () => {
  const lines = (payeeName: string, details: string) => ({
    payeeName,
    total: { value: "5.00", currency: "USD" },
    instrument: { displayName: "", details },
  });
  const hint = () => $("review-address-hint").textContent;
  await open();
  await reviewFiveToKarim();
  expect(hint()).toBe("");
  await click("review-close");

  const halves = lines(KARIM.slice(0, 28), KARIM.slice(28));
  authorization.prepareCall.mockImplementation(async (_, call) => ({
    call,
    expires: EXPIRES,
    requested: {},
    lines: halves,
  }));
  await reviewFiveToKarim();
  expect(hint()).toContain("outside this page");
  await click("review-close");

  $("contact-name").value = "Nora";
  $("contact-address").value = Keypair.random().publicKey();
  await click("contact-review");
  expect(review().open).toBe(true);
  expect(hint()).toContain("outside this page");
});

/** Another tab removes this wallet, and maybe stores another one. */
function otherTabRemoves(replaced: boolean) {
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  forgetWallet(saved);
  if (!replaced) return null;
  const other = {
    ...saved,
    payerSecret: Keypair.random().secret(),
    activity: [],
  };
  saveNewWallet(other);
  return other;
}

it.each([true, false])(
  "never writes over what another tab did to the wallet (replaced: %s)",
  async (replaced) => {
    const sent = network("cd".repeat(32));
    await open();
    await reviewFiveToKarim();
    let other: unknown = null;
    // The worst moment: the check before the dialog has passed.
    spc.openDialog.mockImplementation(async () => {
      other = otherTabRemoves(replaced);
      return { assertion: {} };
    });
    await click("review-confirm");
    expect(sent).toEqual([]);
    expect($("review-message").textContent).toContain("Another tab");
    expect(loadWallet()).toEqual(other);
    await click("review-close");
    await click("pay-review");
    expect(review().open).toBe(false);
    expect($("pay-message").textContent).toContain("Another tab");
    // The next read says it, and removing this wallet spares the other.
    await vi.advanceTimersByTimeAsync(32_000);
    expect($("wallet-message").textContent).toContain("Another tab");
    $("forget-confirm").click();
    expect(loadWallet()).toEqual(other);
  },
);

it("does not store what it settled over another wallet", async () => {
  await open([toKarim("unknown")]);
  const other = otherTabRemoves(true);
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  await vi.advanceTimersByTimeAsync(32_000);
  expect(loadWallet()).toEqual(other);
});

it.each(["unknown", "done"] as const)(
  "does not open the dialog when another tab sent the same payment: %s",
  async (result) => {
    const sent = network("cd".repeat(32));
    await open();
    await reviewFiveToKarim();
    otherTabSends(toKarim(result));
    await click("review-confirm");
    expect(spc.openDialog).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect($("review-message").textContent).toContain("Nothing was sent");
    // "Check again" does not go around it.
    await click("review-confirm");
    await click("review-confirm");
    expect(spc.openDialog).not.toHaveBeenCalled();
  },
);

it("does not send when another tab was faster while the dialog was open", async () => {
  const sent = network("cd".repeat(32));
  await open();
  await reviewFiveToKarim();
  spc.openDialog.mockImplementation(async () => {
    otherTabSends(toKarim("unknown"));
    return { assertion: {} };
  });
  await click("review-confirm");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
  expect(sent).toEqual([]);
  expect(loadWallet()?.activity).toMatchObject([{ hash: "ab".repeat(32) }]);
});

it("still sends another payment, or the same one paid before the review", async () => {
  const sent = network("cd".repeat(32));
  await open([toKarim("done", new Date(Date.now() - 60_000))]);
  await reviewFiveToKarim();
  otherTabSends({ ...toKarim("unknown"), hash: "ef", payment: "other" });
  await click("review-confirm");
  expect(sent).toHaveLength(1);
});

it("refuses a payment whose result is still unknown", async () => {
  await open([toKarim("unknown")]);
  await reviewFiveToKarim();
  expect(review().open).toBe(false);
  expect($("pay-message").textContent).toContain("may still arrive");
});

it("warns once about a payment too old to look up", async () => {
  chain.lookUp.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: 900_000,
    oldestLedger: EXPIRES - LIFETIME_LEDGERS + 1,
  });
  draft(KARIM, usd.address, "5");
  await open([toKarim("unknown")]);
  // The load already looked it up, which used to hide the warning.
  expect(loadWallet()?.activity[0]?.result).toBe("lost");
  await click("pay-review");
  expect(review().open).toBe(false);
  expect($("pay-message").textContent).toContain("it may have arrived");
  await click("pay-review");
  expect(review().open).toBe(true);
});

it("restores a draft unchanged when the first read fails", async () => {
  chain.readWallet.mockRejectedValueOnce(new WalletError({ kind: "network" }));
  draft("other", xlm.address, "7", STRANGER);
  await open();
  expect(sessionStorage.getItem(DRAFT)).toContain(STRANGER);
  await vi.advanceTimersByTimeAsync(7_000);
  expect($("pay-to").value).toBe("other");
  expect($("pay-address").value).toBe(STRANGER);
  expect($("pay-address-field").hidden).toBe(false);
  expect($("pay-token").value).toBe(xlm.address);
  expect($("pay-amount").value).toBe("7");
});

it("removes a payment that arrived from a draft restored late", async () => {
  chain.readWallet.mockRejectedValueOnce(new WalletError({ kind: "network" }));
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  draft(KARIM, usd.address, "5");
  await open([toKarim("unknown")]);
  await vi.advanceTimersByTimeAsync(7_000);
  expect($("pay-amount").value).toBe("");
  expect($("pay-message").textContent).toContain("has arrived");
});

it("says so when the contact or the token of a draft is gone", async () => {
  chain.readWallet.mockResolvedValue(wallet([LEA], [usd]));
  draft(KARIM, xlm.address, "7");
  await open();
  expect($("pay-to").value).toBe("other");
  expect($("pay-to-error").textContent).toContain("no longer in your contacts");
  expect($("pay-token").value).toBe("");
  expect($("pay-token-error").textContent).toContain("not in this wallet");
  $("pay-address").value = STRANGER;
  await click("pay-review");
  expect(review().open).toBe(false);
  expect(document.activeElement).toBe($("pay-token"));
});

it("does not pick another contact when the chosen one is removed", async () => {
  await open();
  $("pay-to").value = KARIM;
  chain.readWallet.mockResolvedValue(wallet([LEA]));
  await vi.advanceTimersByTimeAsync(32_000);
  expect($("pay-to").value).toBe("other");
  expect($("pay-to-error").textContent).toContain("Choose who to pay again");
});

it.each(["typed", "kept"])(
  "stops asking who to pay once a valid address is %s",
  async (how) => {
    const gone = contract(4);
    draft(gone, usd.address, "5", how === "kept" ? STRANGER : "");
    await open();
    expect($("pay-to-error").textContent).toContain("Choose who to pay again");
    if (how === "typed") {
      $("pay-address").value = STRANGER;
      $("pay-address").dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      await click("pay-review");
    }
    expect($("pay-to-error").textContent).toBe("");
    expect($("pay-to").getAttribute("aria-invalid")).toBeNull();
  },
);

it("keeps the focus in the review after an unknown result", async () => {
  const hash = "cd".repeat(32);
  network(hash, () => {
    throw new WalletError({ kind: "unknown-outcome", hash });
  });
  await open();
  await reviewFiveToKarim();
  $("review-confirm").focus();
  await click("review-confirm");
  expect($("review-confirm").hidden).toBe(true);
  expect(document.activeElement).toBe($("review-close"));
  expect(loadWallet()?.activity).toMatchObject([{ hash, result: "unknown" }]);
});
