/**
 * How an approved call leaves this browser, from the wallet page as from the
 * demo. The order of the steps is what prevents a second payment.
 */
import type { OwnerCall } from "./calls";
import { WalletError, wasNotTaken } from "./errors";
import { whileNoOtherTabPays } from "./payment-lock";
import { aboutToSend } from "./sent";
import type { Activity } from "./store";

/** What keeps a page from sending twice. */
export interface SendGuards {
  /** Throws when another tab removed or replaced the wallet. */
  refuseReplaced: () => void;
  /** Throws when another tab sent the same payment. Runs twice. */
  refuseTwin: () => void;
  /** Stores the transaction with an unknown result, or throws. */
  record: (sent: Activity) => void;
  /** Stores its result. `error` says why it was refused. */
  conclude: (sent: Activity, error?: unknown) => void;
  /** Removes a transaction that the network did not take. */
  forget: (hash: string) => void;
}

/** What {@link sendOnce} needs from a page. */
export interface SendSteps<Signed> extends SendGuards {
  /** Address of the paying contract, or null for a call that is no payment. */
  payingFrom: string | null;
  /** Asks the person. It must open the prompt at once, right after a click. */
  sign: () => Promise<Signed>;
  /** Sends, once `beforeSend` took the hash. If that throws, nothing leaves. */
  send: (signed: Signed, beforeSend: (hash: string) => void) => Promise<string>;
}

/** How it ended. `unsent`: it did not reach testnet, and never will. */
export type Ending =
  | { outcome: "done"; hash: string }
  | { outcome: "unsent"; error: unknown }
  | { outcome: "refused" | "unknown"; hash: string; error: unknown };

/**
 * Asks for the approval of a call and sends it, unless the same payment left
 * from another tab. A failure is returned, not thrown.
 *
 * @param label name of the transaction in the lists
 * @param prepared the call, with the last ledger at which it can arrive
 */
export async function sendOnce<Signed>(
  label: string,
  prepared: { call: OwnerCall; expires: number },
  steps: SendSteps<Signed>,
): Promise<Ending> {
  let sent: Activity | null = null;
  const askAndSend = async () => {
    steps.refuseReplaced();
    steps.refuseTwin();
    const signed = await steps.sign();
    return steps.send(signed, (hash) => {
      // The last moment before sending: another tab may have been faster.
      steps.refuseTwin();
      const activity = aboutToSend(label, hash, prepared);
      steps.record(activity);
      sent = activity;
    });
  };
  try {
    // Only payments wait for each other: a dialog left open in another tab must
    // not stop someone from cancelling a recovery.
    const hash = await (steps.payingFrom === null
      ? askAndSend()
      : whileNoOtherTabPays(steps.payingFrom, askAndSend));
    saveResult(steps, sent, "done");
    return { outcome: "done", hash };
  } catch (error) {
    return endingOf(error, sent, steps);
  }
}

/** Decides what a failure proves, and stores it. */
function endingOf(
  error: unknown,
  sent: Activity | null,
  guards: SendGuards,
): Ending {
  if (!sent) return { outcome: "unsent", error };
  const { hash } = sent;
  if (wasNotTaken(error)) {
    guards.forget(hash);
    return { outcome: "unsent", error };
  }
  if (
    !(error instanceof WalletError) ||
    error.failure.kind === "unknown-outcome"
  ) {
    // It stays unknown in the browser, and is looked up later.
    return { outcome: "unknown", hash, error };
  }
  saveResult(guards, sent, "refused", error);
  return { outcome: "refused", hash, error };
}

function saveResult(
  guards: SendGuards,
  sent: Activity | null,
  result: "done" | "refused",
  error?: unknown,
): void {
  if (!sent) return;
  try {
    guards.conclude({ ...sent, result }, error);
  } catch {
    // It was sent, so what happened matters more than this. The stored result
    // stays unknown and is looked up later.
  }
}
