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
import { type ContractError, WalletError } from "../src/wallet/errors";
import { checkPayee } from "../src/wallet/payee";
import { type Ending, sendOnce } from "../src/wallet/send-once";
import { paymentKey, sameUnknown } from "../src/wallet/sent";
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
import {
  cancelledText,
  paidText,
  pendingText,
  readyText,
  resultLabel,
  sayPaymentFailure,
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
  /** Pays the fee. Read before the dialog, where a damaged key is reported. */
  payer: Keypair;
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

/** Why the contract refused on testnet, or null for any other failure. */
function refusalOf(error: unknown) {
  if (!(error instanceof WalletError)) return null;
  const { failure } = error;
  return failure.kind === "refused" && failure.hash ? failure.error : null;
}

/** Whether a refusal proves something: the lie got the one reason expected. */
const isProof = (
  account: Account,
  { code }: ContractError,
  session: DemoSession,
) => isLie(account, session) && code === LIE_CODE;

/** The reason of a refusal, for the list of results. */
function refusalText(
  account: Account,
  refusal: ContractError,
  session: DemoSession,
): string {
  const reason = `${refusal.name} (${refusal.code})`;
  return isProof(account, refusal, session) ? reason : `${reason}, unexpected`;
}

/** Says what a refusal on testnet proves. */
function sayRefusal(
  account: Account,
  refusal: ContractError,
  { error, hash }: { error: unknown; hash: string },
  session: DemoSession,
): void {
  const message = payMessage(account);
  const { text } = explain(error);
  if (isProof(account, refusal, session)) {
    say(message, `${text} The proof is a failed transaction.`, "success");
    return;
  }
  say(
    message,
    `Unexpected failure, which proves nothing: it is not the refusal expected for this lie. ${text}`,
    "error",
    `${refusal.name} (${refusal.code}), ${account}, ${session.mode}, ${hash}`,
  );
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

  const prepareFor = async (account: Account) => {
    const message = payMessage(account);
    const since = Date.now();
    say(message, "");
    try {
      session.refuseReplaced();
      const payer = Keypair.fromSecret(session.own.payerSecret);
      await settleResults(session);
      if (!session.demo.stranger && session.mode !== "healthy") {
        say(message, "First attack: opening the stranger's test account…");
        await openStranger(session.own, session.demo, () => session.save());
        renderAccounts(session);
        renderMode(session);
      }
      const call = await prepare(account, session);
      if (!call) {
        say(message, pendingText(account), "error");
        return;
      }
      ready[account] = { call, payer, since };
      payButton(account).textContent = OPEN[account];
      say(message, readyText(account, session.mode));
    } catch (error) {
      sayPaymentFailure(account, error);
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
