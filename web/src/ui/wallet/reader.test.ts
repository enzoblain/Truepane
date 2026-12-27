// @vitest-environment happy-dom
/** When the wallet is read again, to the millisecond. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { showPage } from "../test-page";
import { chain, ID, KARIM, startAgain, wallet } from "./test-wallet";

beforeEach(startAgain);
afterEach(() => vi.useRealTimers());

/** The ledger time of the fake testnet. */
const NOW = 1_000;

/** Reads a wallet whose only contact becomes active at this ledger time. */
async function readOnce(activeAt: number) {
  const contacts = [{ name: "Karim", address: KARIM, activeAt }];
  chain.readWallet.mockResolvedValue(wallet([], undefined, { contacts }));
  showPage("index.html");
  const { WalletSession } = await import("./session");
  const { createReader } = await import("./reader");
  const session = new WalletSession({
    id: ID,
    own: null,
    support: { ok: true },
  });
  const reader = createReader(session, {
    show: () => {},
    settleSent: async () => {},
  });
  await reader.refresh();
  /** Whether a tick reads the wallet, this long after the first read. */
  const readsAfter = (milliseconds: number) => {
    const reads = chain.readWallet.mock.calls.length;
    vi.setSystemTime(session.readAt + milliseconds);
    reader.tick();
    return chain.readWallet.mock.calls.length > reads;
  };
  return { session, readsAfter };
}

it("reads again after 30 seconds when no contact is waiting", async () => {
  // Active in the very ledger that was read: nothing is left to wait for.
  const { readsAfter } = await readOnce(NOW);
  expect(readsAfter(4_000)).toBe(false);
  expect(readsAfter(30_000)).toBe(false);
  expect(readsAfter(30_001)).toBe(true);
});

it("reads again as soon as a contact should be active", async () => {
  const { readsAfter } = await readOnce(NOW + 4);
  expect(readsAfter(3_999)).toBe(false);
  expect(readsAfter(4_000)).toBe(true);
});

it("leaves three seconds between two reads", async () => {
  const { readsAfter } = await readOnce(NOW + 1);
  expect(readsAfter(3_000)).toBe(false);
  expect(readsAfter(3_001)).toBe(true);
});

it("counts the seconds left, and never says 0 before the ledger does", async () => {
  const contact = { name: "Karim", address: KARIM, activeAt: NOW + 60 };
  const { session } = await readOnce(contact.activeAt);
  const leftAfter = (milliseconds: number) => {
    vi.setSystemTime(session.readAt + milliseconds);
    return session.secondsLeft(contact);
  };
  expect([0, 1, 1_000, 59_500, 60_000, 90_000].map(leftAfter)).toEqual([
    60, 60, 59, 1, 1, 1,
  ]);
  session.update(wallet([], undefined, { ledgerTime: NOW + 60 }));
  expect(session.secondsLeft(contact)).toBe(0);
});
