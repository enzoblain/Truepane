// @vitest-environment happy-dom
/** When the wallet is read again, to the millisecond. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { showPage } from "../test-page";
import { chain, ID, KARIM, startAgain, wallet } from "./test-wallet";

beforeEach(startAgain);
afterEach(() => vi.useRealTimers());

/** The ledger time of the fake testnet. */
const NOW = 1_000;

/** Connects a reader to a new page. `shown` lists what it showed. */
async function connect() {
  showPage("index.html");
  const { WalletSession } = await import("./session");
  const { createReader } = await import("./reader");
  const session = new WalletSession({
    id: ID,
    own: null,
    support: { ok: true },
  });
  const shown: number[] = [];
  const reader = createReader(session, {
    show: ({ ledgerTime }) => shown.push(ledgerTime),
    settleSent: async () => {},
  });
  return { session, reader, shown };
}

/** Reads a wallet whose only contact becomes active at this ledger time. */
async function readOnce(activeAt: number) {
  const contacts = [{ name: "Karim", address: KARIM, activeAt }];
  chain.readWallet.mockResolvedValue(wallet([], undefined, { contacts }));
  const { session, reader } = await connect();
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

/** Testnet answers each read when the test says so, with this ledger time. */
function slowTestnet() {
  const answers: ((ledgerTime: number) => void)[] = [];
  chain.readWallet.mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push((ledgerTime) =>
          resolve(wallet([], undefined, { ledgerTime })),
        );
      }),
  );
  return async (read: number, ledgerTime: number) => {
    answers[read]?.(ledgerTime);
    await vi.advanceTimersByTimeAsync(0);
  };
}

it("reads again when it was asked to during a read", async () => {
  const answer = slowTestnet();
  const { reader, session, shown } = await connect();
  const first = reader.refresh();
  // Two payments end during the first read: one more read shows them both.
  let updated = false;
  const both = Promise.all([reader.refresh(), reader.refresh()]).then(() => {
    updated = true;
  });
  expect(chain.readWallet).toHaveBeenCalledTimes(1);
  await answer(0, NOW);
  await first;
  expect(chain.readWallet).toHaveBeenCalledTimes(2);
  expect(updated).toBe(false);
  await answer(1, NOW + 5);
  await both;
  expect(shown).toEqual([NOW, NOW + 5]);
  expect(session.state?.ledgerTime).toBe(NOW + 5);
  expect(chain.readWallet).toHaveBeenCalledTimes(2);
});

it("reads again after a read that failed, if it was asked to", async () => {
  chain.readWallet.mockRejectedValueOnce(new Error("Offline"));
  const { reader, shown } = await connect();
  reader.refresh();
  await reader.refresh();
  expect(shown).toEqual([NOW]);
});

it("asks for no other read when a slow one outlasts the wait", async () => {
  const answer = slowTestnet();
  const { reader } = await connect();
  reader.refresh();
  vi.setSystemTime(Date.now() + 60_000);
  reader.tick();
  await answer(0, NOW);
  expect(chain.readWallet).toHaveBeenCalledTimes(1);
});
