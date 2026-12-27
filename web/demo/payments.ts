/**
 * The payments of the demo. Each takes two clicks: the browser opens its dialog
 * only right after a click, so one prepares the payment and the next opens it.
 */
import { Keypair } from "@stellar/stellar-sdk/base";
import { openDialog } from "../src/spc/browser";
import { say } from "../src/ui/dom";
import { wasCancelled } from "../src/ui/messages";
import { appendLink } from "../src/ui/transactions";
import {
  isFresh,
  type PreparedCall,
  prepareCall,
  submitCall,
} from "../src/wallet/authorization";
import { checkPayee } from "../src/wallet/payee";
import { type Ending, sendOnce } from "../src/wallet/send-once";
import { paymentKey, sameUnknown } from "../src/wallet/sent";
import { refreshBalances, renderAccounts } from "./accounts";
import { lie, nameIn, shownLines } from "./attack";
import { exclusively, payButton, payMessage } from "./controls";
import { sendWithoutSimulation } from "./force";
import { renderMode, renderShown } from "./mode";
import { openPrompt, openStranger } from "./plain";
import { isLie, refusalOf, refusalText, sayRefusal } from "./refusals";
import {
  forgetResult,
  recordResult,
  refuseSentElsewhere,
  sentFrom,
  settleResults,
} from "./results";
import { ACCOUNTS, type Account, type DemoSession } from "./session";
import {
  cancelledText,
  paidText,
  pendingText,
  readyText,
  resultLabel,
  sayPaymentFailure,
  sayPreparationFailure,
} from "./texts";

const PAY = "Pay 5.00 USD to Karim";
const OPEN = {
  truepane: "Open payment dialog",
  plain: "Open passkey prompt",
} as const;

/** A payment ready to sign. */
interface Prepared {
  call: PreparedCall;
  /** Pays the fee. Read before the dialog, where a damaged key is reported. */
  payer: Keypair;
  /** Browser time when its preparation started, in milliseconds. */
  since: number;
}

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
  const { state } = session;
  if (account === "plain") {
    const id = session.addressOf("plain");
    return prepareCall({ id, contacts: [], site: state.site }, paid);
  }
  checkPayee(shown.to, state);
  const call = await prepareCall(state, paid);
  return isLie(account, session)
    ? lie(call, shownLines({ paid, shown }, state), state.site)
    : call;
}

/** Signs a prepared payment in the browser, then sends it. */
function approve(
  account: Account,
  { call, payer, since }: Prepared,
  session: DemoSession,
): Promise<Ending> {
  const { own, demo, mode } = session;
  const { requested } = call;
  return sendOnce(resultLabel(account, mode), call, {
    payingFrom: session.addressOf(account),
    refuseReplaced: () => session.refuseReplaced(),
    refuseTwin: () =>
      refuseSentElsewhere(session, account, paymentKey(call.call), since),
    sign: async () =>
      account === "plain"
        ? openPrompt(requested.challenge, demo.credential?.id ?? "")
        : (await openDialog(requested, own.credential.id)).assertion,
    send: (assertion, beforeSend) => {
      payButton(account).textContent = "Sending…";
      say(payMessage(account), "Sending it to testnet, about five seconds…");
      return isLie(account, session)
        ? sendWithoutSimulation(own.wallet, call, assertion, payer, beforeSend)
        : submitCall(call, assertion, payer, beforeSend);
    },
    record: (sent) => {
      try {
        recordResult(session, { account, ...sent });
      } catch (error) {
        // One of its two lists may have kept it.
        forgetResult(session, sent.hash);
        throw error;
      }
    },
    conclude: (sent, error) => {
      const refusal = refusalOf(error);
      recordResult(session, {
        account,
        ...sent,
        ...(refusal && { refusal: refusalText(account, refusal, session) }),
      });
    },
    forget: (hash) => forgetResult(session, hash),
  });
}

/** Sends a prepared payment and says what became of it. */
async function pay(
  account: Account,
  prepared: Prepared,
  session: DemoSession,
): Promise<void> {
  const message = payMessage(account);
  const { mode } = session;
  say(message, "");
  const ending = await approve(account, prepared, session);
  if (ending.outcome === "done") {
    say(
      message,
      paidText(account, mode),
      mode === "healthy" ? "success" : "error",
    );
    appendLink(message, ending.hash);
    return;
  }
  if (wasCancelled(ending.error)) {
    say(message, cancelledText(account, mode));
    return;
  }
  if (ending.outcome === "unsent") {
    sayPaymentFailure(account, ending.error);
    return;
  }
  const refusal = refusalOf(ending.error);
  if (refusal) sayRefusal(account, refusal, ending, session);
  else sayPaymentFailure(account, ending.error);
  appendLink(message, ending.hash);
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
  const keep = (account: Account, prepared: Prepared) => {
    ready[account] = prepared;
    if (account === "truepane") session.prepared = prepared.call.lines;
  };
  const drop = (account: Account) => {
    delete ready[account];
    if (account === "truepane") session.prepared = null;
  };
  const forget = (account: Account) => {
    drop(account);
    payButton(account).textContent = PAY;
    say(payMessage(account), "");
  };

  const prepareFor = async (account: Account) => {
    const message = payMessage(account);
    const since = Date.now();
    say(message, "");
    drop(account);
    for (const other of ACCOUNTS) {
      const prepared = ready[other];
      // What it announced may not be true of the payment prepared next.
      if (prepared && !isFresh(prepared.call)) forget(other);
    }
    try {
      session.refuseReplaced();
      const payer = Keypair.fromSecret(session.own.payerSecret);
      await settleResults(session);
      if (!session.demo.stranger && session.mode !== "healthy") {
        say(message, "First attack: opening the stranger's test account…");
        await openStranger(session.own, session.demo, () =>
          session.saveAccount(),
        );
        renderAccounts(session);
        renderMode(session);
      }
      const call = await prepare(account, session);
      if (!call) {
        say(message, pendingText(account), "error");
        return;
      }
      keep(account, { call, payer, since });
      payButton(account).textContent = OPEN[account];
      say(message, readyText(account, session.mode, nameIn(call.lines)));
    } catch (error) {
      sayPreparationFailure(account, error);
    } finally {
      // Nothing opens at the next click, even if an old approval was ready.
      if (!ready[account]) payButton(account).textContent = PAY;
      // The wallet was read again: its contacts may have changed.
      renderShown(session);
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
        drop(account);
        button.textContent = PAY;
      }
      // The payment is over: a failed read only leaves the old balances.
      await refreshBalances(session).catch(() => {});
      renderShown(session);
    });
  };

  for (const account of ACCOUNTS) {
    payButton(account).addEventListener("click", () => onPay(account));
  }

  return {
    reset: () => {
      for (const account of ACCOUNTS) forget(account);
    },
  };
}
