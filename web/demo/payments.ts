/**
 * The payments of the demo. Each takes two clicks: the browser opens its dialog
 * only right after a click, so one prepares the payment and the next opens it.
 */
import { Keypair } from "@stellar/stellar-sdk/base";
import { openDialog } from "../src/spc/browser";
import { say } from "../src/ui/dom";
import { explain, wasCancelled } from "../src/ui/messages";
import { appendLink } from "../src/ui/transactions";
import {
  isFresh,
  type PreparedCall,
  prepareCall,
  submitCall,
} from "../src/wallet/authorization";
import { type Failure, WalletError, wasNotTaken } from "../src/wallet/errors";
import { checkPayee } from "../src/wallet/payee";
import { aboutToSend, paymentKey, sameUnknown } from "../src/wallet/sent";
import { refreshBalances, renderAccounts } from "./accounts";
import { lie, shownLines } from "./attack";
import { exclusively, payButton, payMessage } from "./controls";
import { sendWithoutSimulation } from "./force";
import { renderMode } from "./mode";
import { openPrompt, openStranger } from "./plain";
import {
  forgetResult,
  recordResult,
  refuseSentElsewhere,
  sentFrom,
  settleResults,
} from "./results";
import { ACCOUNTS, type Account, type DemoSession } from "./session";
import type { Result } from "./store";
import {
  cancelledText,
  paidText,
  readyText,
  resultLabel,
  sayFailure,
} from "./texts";

const PAY = "Pay 5.00 USD to Karim";
const OPEN = {
  truepane: "Open payment dialog",
  plain: "Open passkey prompt",
} as const;

/**
 * `WrongPayee`, the only refusal this lie can get: it names Karim for a payment
 * to the stranger, and the contract compares the payee before the amount. The
 * code alone proves nothing, since an honest payment can get it too, for example
 * when a contact changes meanwhile. It counts only in the lying mode.
 */
const LIE_CODE = 147;

/** A payment ready to sign. */
interface Prepared {
  call: PreparedCall;
  /** Browser time when its preparation started, in milliseconds. */
  since: number;
}

/** Whether this payment is the one whose dialog lies. */
const isLie = (account: Account, { mode }: DemoSession) =>
  account === "truepane" && mode === "lying-dialog";

/**
 * Prepares the payment of this mode for one account.
 *
 * @returns null when the same payment may still arrive. Like in the wallet, it
 *   is not asked for again.
 */
async function prepare(
  account: Account,
  session: DemoSession,
): Promise<PreparedCall | null> {
  const { paid, shown } = session.plan();
  if (sameUnknown(sentFrom(session, account), paymentKey(paid))) return null;
  await refreshBalances(session);
  const { demo, state } = session;
  if (account === "plain") {
    if (!demo.plain) throw new Error("The ordinary account does not exist");
    return prepareCall(
      { id: demo.plain, contacts: [], site: state.site },
      paid,
    );
  }
  checkPayee(shown.to, state);
  const call = await prepareCall(state, paid);
  return isLie(account, session)
    ? lie(call, shownLines({ paid, shown }, state), state.site)
    : call;
}

/** Signs in the browser, then sends. Returns the hash if it was accepted. */
async function signAndSend(
  account: Account,
  { call, since }: Prepared,
  session: DemoSession,
  record: (hash: string) => void,
): Promise<string> {
  const { own, demo } = session;
  const payer = Keypair.fromSecret(own.payerSecret);
  const { requested } = call;
  const refuseTwin = () =>
    refuseSentElsewhere(session, account, paymentKey(call.call), since);
  session.refuseReplaced();
  refuseTwin();
  const assertion =
    account === "plain"
      ? await openPrompt(requested.challenge, demo.credential?.id ?? "")
      : (await openDialog(requested, own.credential.id)).assertion;
  payButton(account).textContent = "Sending…";
  say(payMessage(account), "Sending it to testnet, about five seconds…");
  const beforeSend = (hash: string) => {
    // The last moment before sending: another tab may have been faster.
    refuseTwin();
    record(hash);
  };
  return isLie(account, session)
    ? sendWithoutSimulation(own.wallet, call, assertion, payer, beforeSend)
    : submitCall(call, assertion, payer, beforeSend);
}

/**
 * Says what a refusal on testnet proves: something only for the lie, when the
 * contract gave the one reason expected.
 *
 * @returns the reason, for the list of results
 */
function sayRefusal(
  account: Account,
  { error, hash }: { error: { name: string; code: number }; hash: string },
  text: string,
  session: DemoSession,
): string {
  const message = payMessage(account);
  const reason = `${error.name} (${error.code})`;
  const caught = isLie(account, session) && error.code === LIE_CODE;
  if (caught) {
    say(message, `${text} The proof is a failed transaction.`, "success");
  } else {
    say(
      message,
      `Unexpected failure, which proves nothing: it is not the refusal expected for this lie. ${text}`,
      "error",
      `${reason}, ${account}, ${session.mode}, ${hash}`,
    );
  }
  appendLink(message, hash);
  return caught ? reason : `${reason}, unexpected`;
}

/** Sends a prepared payment and says what became of it. */
async function pay(
  account: Account,
  prepared: Prepared,
  session: DemoSession,
): Promise<void> {
  const message = payMessage(account);
  const { mode } = session;
  let sent: Result | null = null;
  const conclude = (result: Result["result"], refusal?: string) => {
    if (!sent) return;
    try {
      recordResult(session, {
        ...sent,
        result,
        ...(refusal ? { refusal } : {}),
      });
    } catch {
      // It was sent, so what happened matters more than this. The stored result
      // stays unknown and is looked up later.
    }
  };
  say(message, "");
  try {
    const hash = await signAndSend(account, prepared, session, (hash) => {
      // First, so that a result which could not be stored is forgotten below.
      sent = {
        account,
        ...aboutToSend(resultLabel(account, mode), hash, prepared.call),
      };
      recordResult(session, sent);
    });
    conclude("done");
    say(
      message,
      paidText(account, mode),
      mode === "healthy" ? "success" : "error",
    );
    appendLink(message, hash);
  } catch (error) {
    if (wasCancelled(error)) {
      say(message, cancelledText(account, mode));
      return;
    }
    const failure: Failure | null =
      error instanceof WalletError ? error.failure : null;
    if (failure?.kind === "refused" && failure.hash) {
      const refusal = { error: failure.error, hash: failure.hash };
      const { text } = explain(error);
      conclude("refused", sayRefusal(account, refusal, text, session));
      return;
    }
    sayFailure(message, error);
    if (!sent) return;
    const { hash } = sent as Result;
    if (wasNotTaken(error)) {
      forgetResult(session, hash);
      return;
    }
    if (failure?.kind === "failed") conclude("refused");
    appendLink(message, hash);
  }
}

/** The payments, until the mode changes. */
export interface Payments {
  /** Forgets what was prepared, since it belongs to another mode. */
  reset: () => void;
}

/** Connects the payment button of each account. */
export function createPayments(session: DemoSession): Payments {
  /** What each account is ready to sign. */
  const ready: Partial<Record<Account, Prepared>> = {};

  const prepareFor = async (account: Account) => {
    const message = payMessage(account);
    const since = Date.now();
    say(message, "");
    try {
      session.refuseReplaced();
      await settleResults(session);
      if (!session.demo.stranger && session.mode !== "healthy") {
        say(message, "First attack: opening the stranger's test account…");
        await openStranger(session.own, session.demo, () => session.save());
        renderAccounts(session);
        renderMode(session);
      }
      const call = await prepare(account, session);
      if (!call) {
        say(
          message,
          "The same payment was just sent and may still arrive. Nothing new was sent. Wait a few minutes, then try again. If you sent it from your wallet page, open that page first to check it.",
          "error",
        );
        return;
      }
      ready[account] = { call, since };
      payButton(account).textContent = OPEN[account];
      say(message, readyText(account, session.mode));
    } catch (error) {
      sayFailure(message, error);
    }
  };

  const onPay = (account: Account) => {
    const button = payButton(account);
    const prepared = ready[account];
    if (!prepared || !isFresh(prepared.call)) {
      exclusively(button, "Checking…", () => prepareFor(account));
      return;
    }
    exclusively(button, "Waiting for the browser…", async () => {
      try {
        await pay(account, prepared, session);
      } finally {
        // An approval serves once: the next payment is prepared again.
        delete ready[account];
        button.textContent = PAY;
      }
      // The payment is over: a failed read only leaves the old balances.
      await refreshBalances(session).catch(() => {});
    });
  };

  for (const account of ACCOUNTS) {
    payButton(account).addEventListener("click", () => onPay(account));
  }

  return {
    reset: () => {
      for (const account of ACCOUNTS) {
        delete ready[account];
        payButton(account).textContent = PAY;
        say(payMessage(account), "");
      }
    },
  };
}
