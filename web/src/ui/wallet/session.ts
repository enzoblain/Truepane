/** The wallet on the page: what this browser holds, and what testnet last said. */
import type { Support } from "../../spc/browser";
import type { WalletState } from "../../wallet/chain";
import type { Contact } from "../../wallet/display";
import { type SavedWallet, walletProblem } from "../../wallet/store";
import { Awaited } from "./awaited";

/** What the page needs to show a wallet. */
export interface WalletPage {
  id: string;
  /** The wallet as saved here, or null when it is only looked at. */
  own: (SavedWallet & { wallet: string }) | null;
  support: Support;
}

/** One wallet, shared by the parts of its page. */
export class WalletSession {
  readonly page: WalletPage;
  /** The payments whose arrival is still to announce. */
  readonly awaited: Awaited;
  /** The last state read, or null before the first one. */
  state: WalletState | null = null;
  /** Browser time when `state` was read, in milliseconds. */
  readAt = 0;

  constructor(page: WalletPage) {
    this.page = page;
    this.awaited = new Awaited(page.id);
  }

  /** Whether the person can approve something for this wallet here. */
  canApprove(): boolean {
    return this.page.own !== null && this.page.support.ok;
  }

  /** Whether another tab removed this wallet, or stored another one. */
  isReplaced(): boolean {
    const { own } = this.page;
    return own !== null && walletProblem(own) === "wallet-replaced";
  }

  /** Keeps a new state, read just now. */
  update(state: WalletState): void {
    this.state = state;
    this.readAt = Date.now();
  }

  /** Ledger time now, estimated from the last read. In seconds. */
  ledgerNow(): number {
    return (this.state?.ledgerTime ?? 0) + (Date.now() - this.readAt) / 1000;
  }

  /** Seconds before a contact is shown by name, by the last ledger read. */
  secondsLeft(contact: Contact): number {
    if (!this.state || contact.activeAt <= this.state.ledgerTime) return 0;
    return Math.max(1, Math.ceil(contact.activeAt - this.ledgerNow()));
  }
}
