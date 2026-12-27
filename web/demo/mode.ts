/** What the page says of itself in each mode: healthy, or hacked. */
import { create, find } from "../src/ui/dom";
import { isTooNew } from "../src/wallet/payee";
import { nameIn } from "./attack";
import type { DemoSession } from "./session";

/** What Truepane's dialog is asked to show, line by line. */
function askedLines(session: DemoSession): string[] {
  // The stranger's account is opened by the first attack.
  if (session.mode === "honest-dialog" && !session.demo.stranger) {
    return ["USD 500.00", "The stranger's address, in two halves"];
  }
  const { payeeName, instrument, total } = session.asked();
  return [
    `${total.currency} ${total.value}`,
    payeeName,
    `${instrument.displayName}: ${instrument.details}`,
  ];
}

/** Shows what the dialog is asked to show, and how to get Karim's name there. */
export function renderShown(session: DemoSession): void {
  const { mode, own, demo, state, prepared } = session;
  const honest = mode === "honest-dialog";
  // The payee that the dialog is asked to name, whoever is really paid.
  const payee = honest ? demo.stranger : own.karim;
  const contact = state.contacts.find(({ address }) => address === payee);
  // A payment prepared before does not wait for the contact.
  const waits =
    !prepared && contact && isTooNew(contact.activeAt - state.ledgerTime);
  const lines = waits
    ? [`Nothing: no dialog opens until ${contact.name} is active`]
    : askedLines(session);
  find("#behind-shown").replaceChildren(
    ...lines.map((line) => create("div", {}, line)),
  );
  find("#contact-wait").hidden = !waits;
  find("#contact-wait").textContent = waits
    ? `${contact.name} is a new contact, not active yet. Until then, the payment is refused before any dialog opens. Wait one minute, then pay.`
    : "";
  find("#contact-tip").hidden =
    honest || Boolean(waits) || nameIn(session.asked()) !== null;
}

/** Shows whether the page is hacked, and what really happens behind it. */
export function renderMode(session: DemoSession): void {
  const { mode } = session;
  const hacked = mode !== "healthy";
  // Shown first, so that the text is announced once the region exists.
  find("#hacked").hidden = !hacked;
  find("#hacked-text").textContent = !hacked
    ? ""
    : mode === "lying-dialog"
      ? "Demo: this page is hacked. It lies about the payment, and asks the payment dialog to lie too."
      : "Demo: this page is hacked. It lies about the payment.";
  document.title = `${hacked ? "Hacked (demo)" : "Hacked-page demo"} · Truepane`;

  find("#behind-paid").textContent = hacked
    ? "500.00 USD to a stranger"
    : "5.00 USD to Karim";
  renderShown(session);
}
