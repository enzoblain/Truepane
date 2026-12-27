// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadWallet } from "../../wallet/store";
import { $ } from "../test-page";
import {
  chain,
  click,
  failure,
  ID,
  KARIM,
  LEA,
  open,
  reload,
  show,
  startAgain,
  toKarim,
  usd,
  wallet,
  xlm,
} from "./test-wallet";

const lines = (id: string) =>
  [...$(id).children].map(({ textContent }) => textContent);
const visitor = { id: ID, own: null, support: { ok: true } } as const;

beforeEach(startAgain);
afterEach(() => vi.useRealTimers());

it("shows the wallet, and the same again after a reload", async () => {
  await open([toKarim("done")]);
  const check = () => {
    expect($("wallet-title").textContent).toBe("Test wallet");
    expect($("wallet-loading").hidden).toBe(true);
    expect($("wallet-body").hidden).toBe(false);
    expect($("wallet-id").querySelector("a")?.href).toContain(ID);
    expect(lines("balances")).toEqual([
      "Test USD1000.00 USD",
      "Test XLM1000.00 XLM",
    ]);
    expect(lines("contacts")).toEqual([
      `KarimActive${KARIM}Remove`,
      `LeaActive${LEA}Remove`,
    ]);
    expect($("activity").textContent).toContain("Pay 5.00 USD to KarimDone");
    expect($("recovery-state").textContent).toBe("None in progress");
    expect($("recovery-delay").textContent).toBe("1 day");
    expect($("pay").hidden).toBe(false);
    expect($("wallet-note").hidden).toBe(true);
  };
  check();
  await reload();
  check();
});

it("only shows the wallet of someone else", async () => {
  await show(visitor);
  expect($("wallet-body").hidden).toBe(false);
  expect($("wallet-note").textContent).toContain("You are looking at");
  for (const id of ["pay", "contact-form", "browser-section"]) {
    expect($(id).hidden).toBe(true);
  }
  expect($("contacts").querySelector("button")).toBeNull();
});

it.each([
  ["with", [usd, xlm], false],
  ["without", [xlm], true],
])(
  "speaks of test USD only for a wallet %s some",
  async (_, tokens, hidden) => {
    chain.readWallet.mockResolvedValue(wallet([], tokens));
    await show(visitor);
    expect($("usd-note").hidden).toBe(hidden);
  },
);

it("says what a browser without the dialog cannot do", async () => {
  await open();
  const own = loadWallet();
  if (!own) throw new Error("No wallet");
  await show({
    id: ID,
    own: { ...own, wallet: ID },
    support: { ok: false, message: "No payment dialog" },
  });
  expect($("wallet-note").textContent).toBe("No payment dialog");
  expect($("pay").hidden).toBe(true);
  expect($("browser-section").hidden).toBe(false);
});

it("refuses an address that is not a contract", async () => {
  await show({ ...visitor, id: KARIM });
  expect($("wallet-title").textContent).toBe("Wallet not found");
  expect($("wallet-message").dataset.tone).toBe("error");
  expect($("retry").hidden).toBe(true);
  expect(chain.readWallet).not.toHaveBeenCalled();
});

it("offers to remove a wallet that testnet lost", async () => {
  chain.readWallet.mockImplementation(async () => {
    throw await failure({ kind: "wallet-missing" });
  });
  await open();
  expect($("wallet-title").textContent).toBe("Wallet not found");
  expect($("wallet-message").textContent).toContain("The network is erased");
  expect($("wallet-body").hidden).toBe(true);
  expect($("wallet-leave").hidden).toBe(true);
  // Reading again is useless until the person asks for it.
  await vi.advanceTimersByTimeAsync(120_000);
  expect(chain.readWallet).toHaveBeenCalledTimes(1);
  await click("forget-gone");
  expect($<HTMLDialogElement>("forget-dialog").open).toBe(true);
  expect(document.activeElement).toBe($("forget-cancel"));
  await click("forget-cancel");
  expect(loadWallet()?.wallet).toBe(ID);
  await click("forget-gone");
  $("forget-confirm").click();
  expect(loadWallet()).toBeNull();
});

it("does not offer to read again what is not a wallet", async () => {
  chain.readWallet.mockImplementation(async () => {
    throw await failure({ kind: "not-a-wallet" });
  });
  await show(visitor);
  expect($("wallet-retry").hidden).toBe(false);
  expect($("retry").hidden).toBe(true);
  expect($("wallet-leave").hidden).toBe(false);
  expect($("forget-gone").hidden).toBe(true);
});

it("keeps the last values when a read fails, then reads again", async () => {
  await open();
  chain.readWallet.mockImplementation(async () => {
    throw await failure({ kind: "network" });
  });
  await vi.advanceTimersByTimeAsync(32_000);
  expect($("wallet-message").textContent).toContain("Showing the values of");
  expect($("wallet-body").hidden).toBe(false);
  expect($("wallet-retry").hidden).toBe(false);
  chain.readWallet.mockResolvedValue(wallet([LEA]));
  await click("retry");
  expect(lines("contacts")).toHaveLength(1);
  expect($("wallet-message").textContent).toBe("");
  // The button that had the focus is gone.
  expect(document.activeElement).toBe($("wallet-title"));
});

it("looks up what was sent once the person reads again", async () => {
  chain.readWallet.mockRejectedValueOnce(await failure({ kind: "network" }));
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 1,
    oldestLedger: 1,
  });
  await open([toKarim("unknown")]);
  expect(loadWallet()?.activity[0]?.result).toBe("unknown");
  await click("retry");
  expect(loadWallet()?.activity[0]?.result).toBe("done");
});

it("reads nothing while its tab is hidden", async () => {
  await open();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(chain.readWallet).toHaveBeenCalledTimes(1);
  hidden.mockRestore();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(chain.readWallet).toHaveBeenCalledTimes(2);
});

it("says what still moves the funds before it removes the wallet", async () => {
  await open();
  await click("forget");
  expect($("forget-text").textContent).toContain(
    "except with the recovery key",
  );
  await click("forget-cancel");
  expect($<HTMLDialogElement>("forget-dialog").open).toBe(false);
  expect(loadWallet()?.wallet).toBe(ID);

  const own = loadWallet();
  if (!own) throw new Error("No wallet");
  await show({
    ...visitor,
    own: { ...own, wallet: ID, ownRecovery: LEA },
  });
  await click("forget");
  expect($("forget-text").textContent).toContain(
    "except through the recovery address",
  );
  expect($("forget-text").textContent).not.toContain("recovery key");
});
