/** The payment form: what it asks to approve, and its draft. */
import { amountText } from "../../wallet/amount";
import type { WalletState } from "../../wallet/chain";
import { checkPayee } from "../../wallet/payee";
import { paymentKey } from "../../wallet/sent";
import type { Activity } from "../../wallet/store";
import { find, say } from "../dom";
import { keepDraft } from "../fields";
import type { Ask } from "./approval";
import { createPayFields } from "./pay-fields";
import type { WalletSession } from "./session";

/** What the rest of the page asks of the payment form. */
export interface PayForm {
  /** Fills the lists in from the wallet. */
  render: (wallet: WalletState) => void;
  /** Brings the draft back, once the lists it chooses from are filled. */
  restoreDraft: () => void;
  /**
   * Says that payments arrived. One that the form still holds is removed from
   * it, where a reload had brought it back.
   */
  sayArrived: (payments: readonly Activity[]) => void;
}

/** Connects the payment form to a wallet. */
export function createPayForm(session: WalletSession, ask: Ask): PayForm {
  const form = find<HTMLFormElement>("#pay-form");
  const reviewButton = find<HTMLButtonElement>("#pay-review");
  const message = find("#pay-message");
  const fields = createPayFields(form, session);
  let clearDraft: (() => void) | null = null;

  /** Empties the form, unless it now holds another payment. */
  const clearPayment = (key: string | undefined) => {
    const held = fields.read();
    if (!key || !held || paymentKey(held) !== key) return;
    clearDraft?.();
    fields.clear();
  };

  const submit = () => {
    const call = fields.check();
    if (!call) return;
    const { to, token, units } = call;
    const name = session.state?.contacts.find(
      (contact) => contact.address === to,
    )?.name;
    const payment = `${amountText(units, token.decimals)} ${token.currency} to ${name ?? "an address"}`;
    const key = paymentKey(call);
    ask(reviewButton, message, {
      title: `Pay ${payment}`,
      success: `Paid ${payment}.`,
      label: `Pay ${payment}`,
      call: () => call,
      check: (wallet) => checkPayee(to, wallet),
      payment: key,
      onDone: () => clearPayment(key),
    });
  };

  /** Fills the form with the demo's payment. */
  const fillExample = () => {
    const karim = session.page.own?.karim;
    const usd = session.state?.tokens.find(
      ({ currency }) => currency === "USD",
    );
    if (!karim || !usd) return;
    fields.fill({ to: karim, amount: "5.00", token: usd.address });
    reviewButton.focus();
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  find("#pay-example").addEventListener("click", fillExample);

  return {
    render: (wallet) => {
      find("#pay").hidden = !session.canApprove();
      fields.render(wallet);
    },
    restoreDraft: () => {
      if (clearDraft) return;
      const key = `truepane.pay.${session.page.id}`;
      clearDraft = keepDraft(form, key, fields.sayMissing);
      fields.showAddress();
    },
    sayArrived: (payments) => {
      for (const { payment } of payments) clearPayment(payment);
      const list = payments
        .map(
          ({ label, at }) =>
            `"${label}", sent at ${new Date(at).toLocaleTimeString()}`,
        )
        .join("; ");
      say(
        message,
        payments.length === 1
          ? `${list}, has arrived. Do not send it again.`
          : `These payments have arrived: ${list}. Do not send them again.`,
        "success",
      );
    },
  };
}
