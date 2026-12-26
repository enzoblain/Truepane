/** Removes the wallet from this browser, once confirmed in a dialog. */
import { forgetWallet } from "../../wallet/store";
import { find } from "../dom";
import type { WalletSession } from "./session";

/** Connects the buttons that remove the wallet, and their dialog. */
export function connectRemoval({ page: { own } }: WalletSession): void {
  const dialog = find<HTMLDialogElement>("#forget-dialog");
  const cancel = find("#forget-cancel");
  const askFirst = () => {
    find("#forget-text").textContent =
      `The contract stays on testnet, but its test funds can no longer be paid from anywhere${own?.ownRecovery ? " except through the recovery address" : " except with the recovery key and this wallet's address, if you saved both"}. This cannot be undone.`;
    dialog.showModal();
    cancel.focus();
  };
  find("#forget").addEventListener("click", askFirst);
  find("#forget-gone").addEventListener("click", askFirst);
  cancel.addEventListener("click", () => dialog.close());
  find("#forget-confirm").addEventListener("click", () => {
    if (own) forgetWallet(own);
    location.assign("./");
  });
}
