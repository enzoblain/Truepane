/** What the page says of itself in each mode: healthy, or hacked. */
import { create, find } from "../src/ui/dom";
import { isActive } from "../src/wallet/display";
import { shownLines } from "./attack";
import type { DemoSession } from "./session";

/** The lines Truepane's dialog is asked to show in this mode. */
function askedLines(session: DemoSession): string[] {
  const honest = session.mode === "honest-dialog";
  // The stranger's account is opened by the first attack.
  if (honest && !session.demo.stranger) {
    return ["USD 500.00", "The stranger's address, in two halves"];
  }
  const { payeeName, instrument, total } = shownLines(
    honest ? session.plan() : session.said(),
    session.state,
  );
  return [
    `${total.currency} ${total.value}`,
    payeeName,
    `${instrument.displayName}: ${instrument.details}`,
  ];
}

/** Whether Karim is an active contact, so that the dialog gets his name. */
export function isKarimNamed({ own, state }: DemoSession): boolean {
  const karim = state.contacts.find(({ address }) => address === own.karim);
  return Boolean(karim && isActive(karim, state.ledgerTime));
}

/** Shows what the dialog is asked to show, from the wallet as last read. */
export function renderShown(session: DemoSession): void {
  find("#behind-shown").replaceChildren(
    ...askedLines(session).map((line) => create("div", {}, line)),
  );
  find("#contact-tip").hidden =
    session.mode === "honest-dialog" || isKarimNamed(session);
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
