/** The recovery: its state, the alert when one is in progress, and its end. */
import type { WalletState } from "../../wallet/chain";
import { addressUrl } from "../../wallet/network";
import { externalLink, find } from "../dom";
import type { Ask } from "./approval";
import type { WalletSession } from "./session";
import { duration } from "./time";

function warning(
  { to, readyAt }: { to: string; readyAt: bigint },
  ledgerTime: number,
): string {
  const ready = Number(readyAt) <= ledgerTime;
  const time = new Date(Number(readyAt) * 1000).toLocaleString();
  return `The recovery address can move all the funds to ${to} ${ready ? "at any moment" : `from ${time}`}. If the owner did not ask for this, it must be cancelled.`;
}

/** Shows the recovery, and warns when one is in progress. */
export function renderRecovery(wallet: WalletState, canApprove: boolean): void {
  const { recovery, recoveryAddress, recoveryDelay, ledgerTime } = wallet;
  // Written only when it changes: a screen reader reads the alert each time.
  const text = recovery ? warning(recovery, ledgerTime) : "";
  const alertText = find("#recovery-alert-text");
  if (alertText.textContent !== text) alertText.textContent = text;
  find("#recovery-alert").hidden = !recovery;
  find("#cancel-recovery").hidden = !canApprove;
  find("#recovery-state").textContent = recovery
    ? "In progress, see the top of the page"
    : "None in progress";
  find("#recovery-delay").textContent = duration(recoveryDelay);
  find("#recovery-text").textContent =
    "If the passkey is lost, the recovery address can move the funds to another address. It must announce it first, then wait for the delay. It can do nothing else. The owner can cancel at any time, even after the delay, but what has already moved does not come back. This app only cancels a recovery: starting or finishing one takes the Stellar command line, and this wallet's address. Keep the address with the recovery key.";
  find("#recovery-link").replaceChildren(
    externalLink(addressUrl(recoveryAddress), recoveryAddress),
  );
}

/** Connects the button that cancels the recovery in progress. */
export function connectRecovery(session: WalletSession, ask: Ask): void {
  const button = find<HTMLButtonElement>("#cancel-recovery");
  button.addEventListener("click", () => {
    const recovery = session.state?.recovery;
    if (!recovery) return;
    ask(button, find("#cancel-message"), {
      title: "Cancel the recovery",
      heading: find("#recovery-title"),
      success: "The recovery is cancelled. The funds stay in this wallet.",
      label: "Cancel recovery",
      // The one that was read on the page, so that another is never cancelled
      // in its place: the contract refuses if it changed.
      call: () => ({ kind: "cancel-recovery", ...recovery }),
    });
  });
}
