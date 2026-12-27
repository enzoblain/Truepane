/** The contacts: their list, and the form that adds one. */
import { addressProblem, cleanAddress } from "../../wallet/address";
import type { WalletState } from "../../wallet/chain";
import type { Contact } from "../../wallet/display";
import { nameProblem } from "../../wallet/names";
import { create, find } from "../dom";
import { afterFilling, checkField, firstWrong, keepDraft } from "../fields";
import type { Ask } from "./approval";
import type { WalletSession } from "./session";
import { duration, waitText } from "./time";

/** What the rest of the page asks of the contacts. */
export interface Contacts {
  render: (wallet: WalletState) => void;
  /** Updates the countdowns, once a second. */
  renderDelays: () => void;
  /** Brings back what was typed before a reload. */
  restoreDraft: () => void;
}

function contactRow({ name, address }: Contact): HTMLLIElement {
  const row = create(
    "li",
    {},
    create(
      "div",
      {},
      create("strong", {}, name),
      create("span", { className: "hint contact-state" }),
      create("div", { className: "address" }, address),
    ),
  );
  row.dataset.address = address;
  return row;
}

function removeButton(contact: Contact, ask: Ask): HTMLButtonElement {
  const { name, address } = contact;
  const button = create(
    "button",
    { type: "button", className: "secondary" },
    "Remove",
  );
  button.setAttribute("aria-label", `Remove contact ${name}`);
  button.addEventListener("click", () =>
    ask(button, find("#contacts-message"), {
      title: `Remove contact ${name}`,
      heading: find("#contacts-title"),
      success: `${name} is removed. Payments to this address show it in full again.`,
      label: `Remove contact ${name}`,
      call: ({ revision }) => ({
        kind: "remove-contact",
        name,
        address,
        revision,
      }),
    }),
  );
  return button;
}

function renderList(
  { contacts }: WalletState,
  canApprove: boolean,
  ask: Ask,
): void {
  find("#contacts-empty").hidden = contacts.length > 0;
  const list = find("#contacts");
  list.hidden = contacts.length === 0;
  const key = JSON.stringify([contacts, canApprove]);
  // Rebuilding the rows would take the focus away from their buttons.
  if (list.dataset.contacts === key) return;
  list.dataset.contacts = key;
  list.replaceChildren(
    ...contacts.map((contact) => {
      const row = contactRow(contact);
      if (canApprove) row.append(removeButton(contact, ask));
      return row;
    }),
  );
}

/** Connects the contacts to a wallet. */
export function createContacts(session: WalletSession, ask: Ask): Contacts {
  const form = find<HTMLFormElement>("#contact-form");
  const nameField = find<HTMLInputElement>("#contact-name");
  const addressField = find<HTMLInputElement>("#contact-address");
  const reviewButton = find<HTMLButtonElement>("#contact-review");
  let clearDraft: (() => void) | null = null;

  const checkName = checkField(nameField, () =>
    nameProblem(
      nameField.value.trim(),
      session.state?.contacts.map(({ name }) => name) ?? [],
    ),
  );
  const checkAddress = checkField(addressField, () => {
    const address = cleanAddress(addressField.value);
    const known = session.state?.contacts.find(
      (other) => other.address === address,
    );
    return (
      addressProblem(address, session.page.id) ??
      (known ? `This address is already your contact ${known.name}.` : null)
    );
  });

  const submit = () => {
    const wrong = firstWrong([
      [nameField, checkName],
      [addressField, checkAddress],
    ]);
    if (wrong) {
      wrong.focus();
      return;
    }
    const name = nameField.value.trim();
    const address = cleanAddress(addressField.value);
    const delay = duration(session.state?.contactDelay ?? 0);
    ask(reviewButton, find("#contact-message"), {
      title: `Add contact ${name}`,
      success: `${name} is added and can be paid by name in ${delay}.`,
      label: `Add contact ${name}`,
      call: ({ revision }) => ({
        kind: "add-contact",
        name,
        address,
        revision,
      }),
      onDone: () => {
        clearDraft?.();
        nameField.value = "";
        addressField.value = "";
      },
    });
  };

  const fillExample = () => {
    nameField.value = "Karim";
    addressField.value = session.page.own?.karim ?? "";
    afterFilling(form, [nameField, addressField]);
    reviewButton.focus();
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  find("#contact-example").addEventListener("click", fillExample);

  return {
    render: (wallet) => {
      find("#contact-delay").textContent = duration(wallet.contactDelay);
      form.hidden = !session.canApprove();
      renderList(wallet, session.canApprove(), ask);
    },
    renderDelays: () => {
      for (const contact of session.state?.contacts ?? []) {
        const status = document.querySelector(
          `#contacts [data-address="${contact.address}"] .contact-state`,
        );
        const left = session.secondsLeft(contact);
        if (status) {
          status.textContent =
            left > 0 ? `Pending: active ${waitText(left)}` : "Active";
        }
      }
    },
    restoreDraft: () => {
      clearDraft ??= keepDraft(form, `truepane.contact.${session.page.id}`);
    },
  };
}
