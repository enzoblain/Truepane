/** What a refusal by a contract proves, and how the demo says it. */
import { say } from "../src/ui/dom";
import { explain } from "../src/ui/messages";
import { type ContractError, WalletError } from "../src/wallet/errors";
import { payMessage } from "./controls";
import type { Account, DemoSession } from "./session";

/**
 * `WrongPayee`, the only refusal this lie can get: it names Karim for a payment
 * to the stranger, and the contract compares the payee before the amount. The
 * code alone proves nothing, since an honest payment can get it too, for example
 * when a contact changes meanwhile. It counts only in the lying mode.
 */
const LIE_CODE = 147;

/** Whether this payment is the one whose dialog lies. */
export const isLie = (account: Account, { mode }: DemoSession) =>
  account === "truepane" && mode === "lying-dialog";

/** Why the contract refused on testnet, or null for any other failure. */
export function refusalOf(error: unknown) {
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
export function refusalText(
  account: Account,
  refusal: ContractError,
  session: DemoSession,
): string {
  const reason = `${refusal.name} (${refusal.code})`;
  return isProof(account, refusal, session) ? reason : `${reason}, unexpected`;
}

/** Says what a refusal on testnet proves. */
export function sayRefusal(
  account: Account,
  refusal: ContractError,
  { error, hash }: { error: unknown; hash: string },
  session: DemoSession,
): void {
  const message = payMessage(account);
  const { text } = explain(error);
  if (isProof(account, refusal, session)) {
    say(
      message,
      `${text} The proof is a failed transaction: in the explorer, open the arrows beside the call to see error ${LIE_CODE}.`,
      "success",
    );
    return;
  }
  say(
    message,
    `Unexpected failure, which proves nothing: it is not the refusal expected for this lie. ${text}`,
    "error",
    `${refusal.name} (${refusal.code}), ${account}, ${session.mode}, ${hash}`,
  );
}
