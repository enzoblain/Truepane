/** Asks for one approval at a time, and never for a payment sent before. */
import { Keypair } from "@stellar/stellar-sdk/base";
import { WalletError } from "../../wallet/errors";
import { APPROVAL_LIFE } from "../../wallet/payee";
import { refuseTwin, type SentBefore, sentBefore } from "../../wallet/sent";
import {
  addActivity,
  forgetActivity,
  saveWallet,
  syncActivity,
} from "../../wallet/store";
import { say, whileBusy } from "../dom";
import { explain } from "../messages";
import { type Approval, review } from "../review";
import { renderActivity } from "./activity";
import type { WalletSession } from "./session";

/** What a form asks the person to approve. */
export type Request = Pick<
  Approval,
  "title" | "success" | "label" | "call" | "check"
> & {
  /** Which payment it is, so that it is not sent twice by mistake. */
  payment?: string | undefined;
  /** Runs after the transaction succeeded. */
  onDone?: () => void;
  /** Takes the focus at the end, when the button is gone. */
  heading?: HTMLElement;
};

/** Prepares an approval, or says next to the button why it is refused. */
export type Ask = (
  button: HTMLButtonElement,
  message: HTMLElement,
  request: Request,
) => Promise<void>;

/** What an approval needs to read again on testnet. */
interface Reads {
  /** Reads the wallet again, once a result is known. */
  refresh: () => Promise<void>;
  /** Looks up the transactions whose result is unknown. */
  settleSent: () => Promise<void>;
}

/** Tells the person why the same payment is not asked for now. */
function sentBeforeText({ reason, sent }: SentBefore): string {
  const time = new Date(sent.at).toLocaleTimeString();
  switch (reason) {
    case "pending": {
      const minutes = Math.ceil(APPROVAL_LIFE / 60) + 1;
      return `This same payment was sent at ${time} and may still arrive. If it does not, you can send it again about ${minutes} minutes after that time. Nothing new was sent.`;
    }
    case "arrived":
      return `This same payment, sent at ${time}, has arrived. Nothing new was sent.`;
    case "lost":
      return `This same payment was sent on ${new Date(sent.at).toLocaleString()}, too long ago to check here, and it may have arrived. Open it in the list of transactions first. If it did not arrive, review the payment again.`;
  }
}

/** Whether the page removed or hid a button, which then takes no focus. */
const isGone = (button: HTMLElement) =>
  !button.isConnected || button.closest("[hidden]") !== null;

/** Opens the review of a request, unless the same payment was sent before. */
async function openReview(
  session: WalletSession,
  button: HTMLElement,
  message: HTMLElement,
  { onDone, payment, heading, ...request }: Request,
  { refresh, settleSent }: Reads,
): Promise<void> {
  const { awaited } = session;
  const { own } = session.page;
  if (!own) return;
  const refuseReplaced = () => {
    if (session.isReplaced()) {
      throw new WalletError({ kind: "wallet-replaced" });
    }
  };
  refuseReplaced();
  const before = await sentBefore(
    own,
    payment,
    (activity) => awaited.arrived(activity),
    settleSent,
  );
  if (before) {
    renderActivity(session);
    say(message, sentBeforeText(before), "error");
    if (before.reason === "arrived") {
      awaited.told(before.sent);
      // The form must not offer it again.
      onDone?.();
    }
    return;
  }
  const started = Date.now();
  await review({
    ...request,
    onClosed: () => {
      if (isGone(button)) heading?.focus();
    },
    walletId: own.wallet,
    payer: Keypair.fromSecret(own.payerSecret),
    credentialId: own.credential.id,
    refuseReplaced,
    refuseTwin: () => {
      syncActivity(own);
      refuseTwin(own.activity, payment, started);
    },
    record: (activity) => {
      addActivity(own, activity);
      const problem = saveWallet(own);
      // It will not be sent, so nothing may take it for a payment on its way.
      if (problem) forgetActivity(own, activity.hash);
      renderActivity(session);
      if (problem) throw new WalletError({ kind: problem });
    },
    conclude: (activity) => {
      syncActivity(own);
      addActivity(own, activity);
      // The review says how it ended.
      awaited.told(activity);
      saveWallet(own);
      renderActivity(session);
      if (activity.result === "done") onDone?.();
      refresh();
    },
    forget: (hash) => {
      forgetActivity(own, hash);
      renderActivity(session);
    },
  });
}

/** Returns the function that every form of the page asks through. */
export function createAsk(session: WalletSession, reads: Reads): Ask {
  /** One approval at a time: a second would replace the lines being read. */
  let asking = false;
  return async (button, message, request) => {
    if (asking) {
      say(message, "Another check is running. Wait for it to finish.");
      return;
    }
    asking = true;
    try {
      await whileBusy(button, "Checking…", async () => {
        if (!session.page.own) return;
        say(message, "");
        try {
          await openReview(session, button, message, request, reads);
        } catch (error) {
          const { text, details } = explain(error);
          say(message, text, "error", details);
        }
      });
    } finally {
      asking = false;
    }
  };
}
