/** Reads the wallet again and again, and says when that fails. */
import { readWallet, type WalletState } from "../../wallet/chain";
import { WalletError } from "../../wallet/errors";
import { nextRead } from "../../wallet/refresh";
import { find, say, whileBusy } from "../dom";
import { explain, failureText } from "../messages";
import type { WalletSession } from "./session";

/** What the reader does with the page. */
interface Page {
  /** Shows a wallet that was just read. */
  show: (wallet: WalletState) => void;
  /** Looks up the transactions whose result is unknown. */
  settleSent: () => Promise<void>;
}

/** Reads the wallet, now or when it is time. */
export interface Reader {
  /**
   * Reads the wallet again. During a read, it waits for its end and reads once
   * more: the first may have missed what was just sent. An error keeps the last
   * values, with their time.
   */
  refresh: () => Promise<void>;
  /** Reads again when it is time: see {@link nextRead}. */
  tick: () => void;
}

/** Clears what a failed read said, and shows the page. */
function showReadSuccess(session: WalletSession): void {
  const replaced = session.isReplaced();
  say(
    find("#wallet-message"),
    replaced ? failureText({ kind: "wallet-replaced" }) : "",
    replaced ? "error" : undefined,
  );
  find("#wallet-title").textContent = "Test wallet";
  find("#wallet-note").hidden = session.canApprove();
  find("#wallet-retry").hidden = true;
  find("#wallet-body").hidden = false;
}

/** The contract is not there or is not a wallet: reading again is useless. */
function isGone(error: unknown): boolean {
  return (
    error instanceof WalletError &&
    ["wallet-missing", "not-a-wallet"].includes(error.failure.kind)
  );
}

function showReadError(
  { page, state, readAt }: WalletSession,
  error: unknown,
): void {
  const gone = isGone(error);
  const lost = gone && page.own !== null;
  const { text, details } = explain(error);
  const old =
    state && !gone
      ? ` Showing the values of ${new Date(readAt).toLocaleTimeString()}.`
      : "";
  say(
    find("#wallet-message"),
    lost
      ? "Testnet has no wallet at this address. The network is erased a few times a year, and everything on it is lost. Try again to be sure, before you remove it."
      : text + old,
    "error",
    details,
  );
  if (gone) {
    find("#wallet-title").textContent = "Wallet not found";
    find("#wallet-note").hidden = true;
  }
  find("#wallet-retry").hidden = false;
  find("#retry").hidden =
    error instanceof WalletError && error.failure.kind === "not-a-wallet";
  find("#forget-gone").hidden = !lost;
  find("#wallet-leave").hidden = page.own !== null;
  find("#wallet-body").hidden = !state || gone;
}

/** Connects the reading of a wallet to its page. */
export function createReader(
  session: WalletSession,
  { show, settleSent }: Page,
): Reader {
  /** The read going on. One at a time, so that no old state comes last. */
  let running: Promise<void> | null = null;
  /** The read asked for meanwhile, which starts when that one ends. */
  let next: Promise<void> | null = null;
  /** Browser time when the last read ended, whatever its result. */
  let triedAt = 0;
  /** Reads that failed since the last success. */
  let failures = 0;
  let gone = false;

  const read = async () => {
    try {
      const wallet = await readWallet(session.page.id);
      session.update(wallet);
      failures = 0;
      gone = false;
      showReadSuccess(session);
      show(wallet);
    } catch (error) {
      failures += 1;
      gone = isGone(error);
      showReadError(session, error);
    } finally {
      triedAt = Date.now();
      find("#wallet-loading").hidden = true;
    }
  };

  const refresh = (): Promise<void> => {
    if (!running) {
      running = read().finally(() => {
        running = null;
      });
      return running;
    }
    next ??= running.then(() => {
      next = null;
      return refresh();
    });
    return next;
  };

  /** Reads again because the person asked. */
  const retry = async () => {
    failures = 0;
    await refresh();
    // The button is gone when the read succeeded, and the focus with it.
    if (find("#wallet-retry").hidden) find("#wallet-title").focus();
    await settleSent();
  };
  const button = find<HTMLButtonElement>("#retry");
  button.addEventListener("click", () =>
    whileBusy(button, "Trying again…", retry),
  );

  /** Whether a contact became active since the last read. */
  const isDue = () => {
    const { state } = session;
    return Boolean(
      state?.contacts.some(
        ({ activeAt }) =>
          activeAt > state.ledgerTime && activeAt <= session.ledgerNow(),
      ),
    );
  };

  return {
    refresh,
    tick: () => {
      if (running) return;
      const wait = gone ? null : nextRead(failures, isDue());
      if (wait !== null && Date.now() - triedAt > wait) {
        refresh().then(settleSent);
      }
    },
  };
}
