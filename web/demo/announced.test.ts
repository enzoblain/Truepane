// @vitest-environment happy-dom
/** What the page says of the dialog, before it opens. */
import { beforeEach, expect, it } from "vitest";
import { $ } from "../src/ui/test-page";
import {
  authorization,
  chain,
  choose,
  click,
  KARIM,
  open,
  STRANGER,
  spc,
  startAgain,
} from "./test-demo";

beforeEach(startAgain);

/** The ledger time of the fake testnet is 100 seconds. */
const ACTIVE = 1;
/** As the app makes it: 60 seconds before a new contact is active. */
const PENDING = 160;

/** What testnet answers from now on. */
async function contactsAre(
  ...contacts: { name: string; address: string; activeAt: number }[]
): Promise<void> {
  const wallet = await chain.readWallet();
  chain.readWallet.mockResolvedValue({ ...wallet, contacts });
}

const message = () => $("truepane-message").textContent;
const section = () => $("behind-shown").textContent;
const asked = () => spc.openDialog.mock.calls[0]?.[0].payeeName;

it.each(["healthy", "lying-dialog"])(
  "says that Karim's address is asked for when he is no contact: %s",
  async (mode) => {
    await contactsAre();
    await open();
    await choose(mode);
    // Next to the button, even before the first click.
    expect($("contact-tip").hidden).toBe(false);
    expect($("contact-tip").closest(".panel")).toBe(
      $("truepane-pay").closest(".panel"),
    );
    await click("truepane-pay");
    expect(spc.openDialog).not.toHaveBeenCalled();
    expect(message()).toContain(
      "show 5 USD to Karim's address in two halves, without his name.",
    );
    expect(section()).toContain(KARIM.slice(0, 28));
  },
);

it.each([
  ["healthy", "Karim"],
  ["healthy", "Bob"],
  ["lying-dialog", "Karim"],
  ["lying-dialog", "Bob"],
])(
  "announces the name that the contact really has: %s, %s",
  async (mode, name) => {
    await contactsAre({ name, address: KARIM, activeAt: ACTIVE });
    await open();
    await choose(mode);
    expect($("contact-tip").hidden).toBe(true);
    await click("truepane-pay");
    expect(message()).toContain(`show 5 USD to ${name}.`);
    expect(section()).toContain(name);
    await click("truepane-pay");
    if (mode === "lying-dialog") expect(asked()).toBe(name);
  },
);

it("announces the name of a stranger who is a contact", async () => {
  await contactsAre({ name: "Zed", address: STRANGER, activeAt: ACTIVE });
  await open();
  await choose("honest-dialog");
  await click("truepane-pay");
  expect(message()).toContain(
    "show 500 USD to Zed, your contact at the stranger's address.",
  );
  expect(section()).toContain("Zed");
});

it("follows a contact that became active after the page opened", async () => {
  await contactsAre();
  await open();
  await choose("lying-dialog");
  expect(section()).toContain("second half");
  await contactsAre({ name: "Karim", address: KARIM, activeAt: ACTIVE });
  await click("truepane-pay");
  expect(message()).toContain("show 5 USD to Karim.");
  expect(section()).not.toContain("second half");
  expect($("contact-tip").hidden).toBe(true);
});

it("keeps announcing a prepared payment while the other account is prepared", async () => {
  await open();
  await choose("lying-dialog");
  await click("truepane-pay");
  const announced = [message(), section()];
  // Another tab removes Karim, then this page reads the wallet again.
  await contactsAre();
  await click("plain-pay");
  expect([message(), section()]).toEqual(announced);
  expect($("contact-tip").hidden).toBe(true);
  await click("truepane-pay");
  expect(asked()).toBe("Karim");
  // Used: the page describes the next payment.
  expect(section()).toContain(KARIM.slice(0, 28));
  expect($("contact-tip").hidden).toBe(false);
});

it("describes the next payment once the prepared one was cancelled", async () => {
  spc.openDialog.mockRejectedValue(new DOMException("", "NotAllowedError"));
  await open();
  await choose("lying-dialog");
  await click("truepane-pay");
  await contactsAre();
  await click("truepane-pay");
  expect(message()).toContain("Nothing was sent");
  expect(section()).toContain(KARIM.slice(0, 28));
});

it("forgets a prepared payment that expired when the other is prepared", async () => {
  await open();
  await choose("lying-dialog");
  await click("truepane-pay");
  await contactsAre();
  authorization.isFresh.mockReturnValue(false);
  await click("plain-pay");
  expect($("truepane-pay").textContent).toBe("Pay 5.00 USD to Karim");
  expect(message()).toBe("");
  expect(section()).toContain(KARIM.slice(0, 28));
});

it.each(["healthy", "lying-dialog"])(
  "says to wait for a contact that is not active yet: %s",
  async (mode) => {
    await contactsAre({ name: "Bob", address: KARIM, activeAt: PENDING });
    await open();
    await choose(mode);
    expect($("contact-tip").hidden).toBe(true);
    expect($("contact-wait").hidden).toBe(false);
    expect($("contact-wait").textContent).toContain("Bob is a new contact");
    expect($("contact-wait").textContent).toContain("Wait");
    expect(section()).toBe("Nothing: no dialog opens until Bob is active");
    await click("truepane-pay");
    expect(authorization.prepareCall).not.toHaveBeenCalled();
    expect(message()).toContain("Bob is a new contact");
    await contactsAre({ name: "Bob", address: KARIM, activeAt: ACTIVE });
    await click("truepane-pay");
    expect($("contact-wait").hidden).toBe(true);
    expect(message()).toContain("show 5 USD to Bob.");
  },
);

it("says to wait for a stranger who is a contact not active yet", async () => {
  await contactsAre({ name: "Zed", address: STRANGER, activeAt: PENDING });
  await open();
  await choose("honest-dialog");
  expect($("contact-wait").hidden).toBe(false);
  expect($("contact-wait").textContent).toContain("Zed is a new contact");
  expect(section()).toBe("Nothing: no dialog opens until Zed is active");
  await click("truepane-pay");
  expect(authorization.prepareCall).not.toHaveBeenCalled();
  expect(message()).toContain("Zed is a new contact");
  // The lie names Karim, so it does not wait for the stranger.
  await choose("lying-dialog");
  expect($("contact-wait").hidden).toBe(true);
  expect(section()).toContain(KARIM.slice(0, 28));
});

it("does not wait for Karim when the dialog names the stranger", async () => {
  await contactsAre({ name: "Karim", address: KARIM, activeAt: PENDING });
  await open();
  await choose("honest-dialog");
  expect($("contact-wait").hidden).toBe(true);
  expect(section()).toContain(STRANGER.slice(0, 28));
});

it("says to wait once a click finds a contact added elsewhere", async () => {
  await contactsAre();
  await open();
  await contactsAre({ name: "Karim", address: KARIM, activeAt: PENDING });
  await click("truepane-pay");
  expect($("contact-tip").hidden).toBe(true);
  expect($("contact-wait").hidden).toBe(false);
});
