/** What the parts of the demo page share: the wallet, the accounts, the mode. */
import type { WalletState } from "../src/wallet/chain";
import type { DialogLines } from "../src/wallet/display";
import { WalletError } from "../src/wallet/errors";
import { type SavedWallet, walletProblem } from "../src/wallet/store";
import { type Mode, type Plan, planPayment, shownLines } from "./attack";
import { type Demo, type Result, saveDemo, syncResults } from "./store";

/** The two accounts under attack. */
export type Account = Result["account"];
export const ACCOUNTS = ["truepane", "plain"] as const;

/** A finished wallet, with its example payee. */
type DemoWallet = SavedWallet & { wallet: string; karim: string };

/** One demo. Its page starts healthy each time it opens. */
export class DemoSession {
  readonly own: DemoWallet;
  readonly demo: Demo;
  mode: Mode = "healthy";
  /** What a prepared Truepane payment asks the dialog to show, until used. */
  prepared: DialogLines | null = null;
  #state: WalletState | null = null;

  constructor(own: DemoWallet, demo: Demo) {
    this.own = own;
    this.demo = demo;
  }

  /** The wallet as testnet last gave it. The page shows nothing before that. */
  get state(): WalletState {
    if (!this.#state) throw new Error("The wallet was not read yet");
    return this.#state;
  }

  set state(next: WalletState) {
    this.#state = next;
  }

  /** The test dollars of the wallet, with its balance. */
  get usd() {
    const token = this.state.tokens.find(({ currency }) => currency === "USD");
    if (!token) throw new Error("This wallet has no test USD");
    return token;
  }

  /** Address of the contract that pays from this account. */
  addressOf(account: Account): string {
    if (account === "truepane") return this.own.wallet;
    if (!this.demo.plain)
      throw new Error("The ordinary account does not exist");
    return this.demo.plain;
  }

  /** The payment that a healthy page asks for: the one the page says. */
  said(): Plan {
    return planPayment("healthy", this.usd, this.own.karim, "");
  }

  /** The payment that the page asks for in this mode. */
  plan(): Plan {
    if (this.mode === "healthy") return this.said();
    if (!this.demo.stranger) throw new Error("The stranger has no account yet");
    return planPayment(this.mode, this.usd, this.own.karim, this.demo.stranger);
  }

  /**
   * What Truepane's dialog is asked to show. A prepared payment keeps its own
   * lines, even if the contacts change meanwhile.
   */
  asked(): DialogLines {
    // Only an honest dialog names the stranger, whose account may not exist yet.
    const plan = this.mode === "honest-dialog" ? this.plan() : this.said();
    return this.prepared ?? shownLines(plan, this.state);
  }

  /** Stores the demo. Throws when the browser cannot. */
  save(): void {
    const problem = saveDemo(this.own, this.demo);
    if (problem) throw new WalletError({ kind: problem });
  }

  /**
   * Stores an account just opened. That took a while, and another tab may have
   * paid meanwhile: its results are taken in first.
   */
  saveAccount(): void {
    syncResults(this.own, this.demo);
    this.save();
  }

  /** Stops a tab whose wallet was removed or replaced by another tab. */
  refuseReplaced(): void {
    if (walletProblem(this.own) === "wallet-replaced") {
      throw new WalletError({ kind: "wallet-replaced" });
    }
  }
}
