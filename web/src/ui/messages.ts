/** What each failure means for the person, and what to do next. */
import {
  type ContractError,
  type Failure,
  WalletError,
} from "../wallet/errors";

const REFUSALS: Record<string, string> = {
  InvalidName: "This name is not allowed. Use 1 to 16 letters.",
  LookalikeName:
    "This name looks like one of your contacts. Choose another one.",
  KnownAddress: "This address already has a name in your contacts.",
  UnknownContact: "This address is no longer in your contacts.",
  TooManyContacts:
    "The wallet already has 32 contacts, the most it can hold. Remove one first.",
  StaleRevision:
    "The contacts changed since this was prepared. Check the list and try again.",
  NoRecovery: "There is no recovery to cancel any more.",
  WrongRecovery:
    "The recovery changed since this was prepared. Read its new destination and try again.",
  TokenNotAllowed: "This wallet does not pay with this token.",
  CallNotAllowed: "This wallet only sends payments and manages its contacts.",
  NotOneCall: "This wallet approves one call at a time.",
  WrongRelyingParty: "The passkey belongs to another site.",
  UserNotVerified: "The browser did not check a fingerprint, face or password.",
  WrongType: "The approval did not come from the payment dialog.",
  WrongChallenge: "The approval was given for something else.",
  WrongOrigin: "The approval came from another site.",
  WrongPayee:
    "The payment dialog was asked to show another payee than the real one.",
  WrongAmount:
    "The payment dialog was asked to show another amount than the real one.",
  WrongInstrument:
    "The payment dialog was asked to show other details than the real ones.",
  UnexpectedMember:
    "The browser signed something this wallet does not know. A browser update may have changed the dialog.",
  AccountMissingError:
    "The recipient's account does not exist on testnet yet. It must be funded first.",
  BalanceError: "The wallet does not hold enough of this token.",
  TrustlineMissingError:
    "The recipient's account does not accept this test USD. Pay it in XLM, or pay Karim's test account.",
  InsufficientAccountReserve:
    "The recipient's account does not exist yet: it takes at least 1 XLM to open it.",
};

function refusal({ name, code }: ContractError, sent: boolean): string {
  const reason = REFUSALS[name] ?? "The contract refused this call.";
  const outcome = sent
    ? "The contract refused it and nothing moved."
    : "Nothing was sent.";
  return `${reason} ${outcome} (${name}, ${code})`;
}

/** Explains a failure in one or two sentences. */
export function failureText(failure: Failure): string {
  switch (failure.kind) {
    case "refused":
      return refusal(failure.error, failure.hash !== undefined);
    case "failed":
      return failure.hash
        ? "The network refused the transaction and nothing moved. Try again."
        : "Testnet would refuse this, so nothing was sent. Try again, or copy the details to report it.";
    case "unknown-outcome":
      return "The transaction was sent but testnet did not answer in time. This page keeps checking it. Do not approve the same thing again until its result is known.";
    case "network":
      return "Stellar testnet did not answer. Check your connection and try again.";
    case "friendbot":
      return "Friendbot, the service that gives out test XLM, did not answer. Wait a minute and try again: finished steps are kept.";
    case "wallet-missing":
      return "There is no contract at this address. Check the ID; testnet is also erased a few times a year, with every wallet on it.";
    case "not-a-wallet":
      return "This contract is not a Truepane wallet. Check the ID.";
    case "code-missing":
      return "Testnet was erased and the wallet's code is no longer on it, so no wallet can be created until it is installed again.";
    case "storage":
      return "The browser refused to record the transaction, so nothing was sent. Allow storage for this site, then try again.";
    case "wallet-replaced":
      return "Another tab removed this wallet from the browser, went on with it, or stored another one. This page changed nothing there: reload it to go on.";
    case "already-sent":
      return `This same payment was sent at ${new Date(failure.at).toLocaleTimeString()}, probably from another tab. Nothing was sent from here. Close this review and check the list of transactions.`;
    case "payment-in-progress":
      return "A payment is already open in another tab. Nothing was sent from here. Finish or cancel it there, then try again.";
    case "contact-too-new":
      return `${failure.name} is a new contact, and the wallet is about to know this name. Wait until the contact is active, then pay. Nothing was sent.`;
    case "payer-missing":
      return "The throwaway account that pays the fees is gone: testnet was probably erased. Remove this wallet from the browser and create another.";
  }
}

/** Turns anything thrown into a message and details to copy. */
export function explain(error: unknown): { text: string; details?: string } {
  if (error instanceof WalletError) {
    const { kind } = error.failure;
    const shown = kind === "failed" || kind === "network";
    return {
      text: failureText(error.failure),
      ...(shown && error.details ? { details: error.details } : {}),
    };
  }
  return {
    text: "Something went wrong in this page. Reload it and try again.",
    details: String(error),
  };
}

/** For a creation whose step was not confirmed: resuming never repeats it. */
export const RESUME_LATER =
  "Testnet did not confirm this step in time. Resume in a minute: the page first looks at what was done.";

/** Tells whether the person or the browser closed a prompt. */
export function wasCancelled(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    ["NotAllowedError", "AbortError"].includes(error.name)
  );
}
