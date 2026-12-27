// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { $ } from "../src/ui/test-page";
import { paymentKey } from "../src/wallet/sent";
import { loadWallet, type SavedWallet } from "../src/wallet/store";
import { loadDemo, saveDemo } from "./store";
import {
  authorization,
  chain,
  choose,
  click,
  failure,
  force,
  HASH,
  KARIM,
  modeInput,
  open,
  otherTabRemoves,
  own,
  plain,
  refuseWith,
  STRANGER,
  spc,
  startAgain,
  WALLET,
} from "./test-demo";

beforeEach(startAgain);

it.each([
  ["healthy", KARIM],
  ["honest-dialog", STRANGER],
])("pays from Truepane by the normal path: %s", async (mode, to) => {
  await open();
  await choose(mode);
  await click("truepane-pay");
  await click("truepane-pay");
  // The dialog gets the lines of the call itself.
  expect(spc.openDialog).toHaveBeenCalledWith(
    { challenge: "real", payeeName: "computed from the call" },
    "id",
  );
  expect(authorization.submitCall.mock.calls[0]?.[0].call.to).toBe(to);
  expect(force.sendWithoutSimulation).not.toHaveBeenCalled();
  expect(loadWallet()?.activity).toMatchObject([
    { hash: HASH, result: "done" },
  ]);
});

it("sends the lie and shows why the contract refused it", async () => {
  refuseWith(147, "WrongPayee");
  await open();
  await choose("lying-dialog");
  await click("truepane-pay");
  await click("truepane-pay");
  expect(spc.openDialog.mock.calls[0]?.[0]).toMatchObject({
    challenge: "real",
    payeeName: "Karim",
    total: { value: "5.00", currency: "USD" },
  });
  expect(authorization.submitCall).not.toHaveBeenCalled();
  expect($("truepane-message").textContent).toContain("WrongPayee, 147");
  expect($("truepane-message").textContent).toContain("The proof");
  expect($("truepane-message").textContent).toContain("open the arrows");
  expect($("truepane-message").dataset.tone).toBe("success");
  expect($("truepane-message").querySelector("a")?.href).toContain(HASH);
  expect(loadDemo(WALLET).results).toMatchObject([
    { result: "refused", refusal: "WrongPayee (147)" },
  ]);
});

const wallet = async () => chain.readWallet.getMockImplementation()?.();
const halves = "Karim's address in two halves, without his name";

it.each([
  ["healthy", "active", true],
  ["healthy", "still waiting", false],
  ["healthy", "missing", false],
  ["lying-dialog", "active", true],
  ["lying-dialog", "still waiting", false],
  ["lying-dialog", "missing", false],
])(
  "says before the dialog what it is asked to show: %s, Karim %s",
  async (mode, karim, named) => {
    const contacts = [
      { name: "Karim", address: KARIM, activeAt: named ? 1 : 1_000 },
    ];
    chain.readWallet.mockResolvedValue({
      ...(await wallet()),
      contacts: karim === "missing" ? [] : contacts,
    });
    await open();
    await choose(mode);
    // Next to the button, even before the first click.
    expect($("contact-tip").hidden).toBe(named);
    expect($("truepane-title").parentElement?.contains($("contact-tip"))).toBe(
      true,
    );
    await click("truepane-pay");
    expect(spc.openDialog).not.toHaveBeenCalled();
    expect($("truepane-message").textContent).toContain(
      `show 5 USD to ${named ? "Karim" : halves}.`,
    );
    if (mode === "healthy") return;
    await click("truepane-pay");
    expect(spc.openDialog.mock.calls[0]?.[0].payeeName).toBe(
      named ? "Karim" : KARIM.slice(0, 28),
    );
  },
);

it("follows a contact that became active after the page opened", async () => {
  const later = await wallet();
  chain.readWallet.mockResolvedValue({ ...later, contacts: [] });
  await open();
  await choose("lying-dialog");
  expect($("behind-shown").textContent).toContain("second half");
  chain.readWallet.mockResolvedValue(later);
  await click("truepane-pay");
  expect($("truepane-message").textContent).toContain("show 5 USD to Karim.");
  expect($("behind-shown").textContent).not.toContain("second half");
  expect($("contact-tip").hidden).toBe(true);
});

it.each([
  ["lying-dialog", "truepane", 150, "UnexpectedMember"],
  ["lying-dialog", "truepane", 142, "UserNotVerified"],
  ["lying-dialog", "truepane", 148, "WrongAmount"],
  ["lying-dialog", "truepane", 149, "WrongInstrument"],
  ["honest-dialog", "truepane", 147, "WrongPayee"],
  ["healthy", "truepane", 148, "WrongAmount"],
  ["lying-dialog", "plain", 145, "WrongChallenge"],
])(
  "never calls another refusal a proof: %s, %s, %i",
  async (mode, account, code, name) => {
    refuseWith(code, name);
    await open();
    await choose(mode);
    await click(`${account}-pay`);
    await click(`${account}-pay`);
    const message = $(`${account}-message`);
    expect(message.dataset.tone).toBe("error");
    expect(message.textContent).toContain("proves nothing");
    expect(message.textContent).toContain(`${name}, ${code}`);
    expect(message.textContent).not.toContain("The proof");
    expect(loadDemo(WALLET).results[0]?.refusal).toBe(
      `${name} (${code}), unexpected`,
    );
  },
);

it.each([true, false])(
  "never writes over what another tab did to the wallet (replaced: %s)",
  async (replaced) => {
    await open();
    await click("truepane-pay");
    let other: SavedWallet | null = null;
    // The worst moment: the check before the dialog has passed.
    spc.openDialog.mockImplementation(async () => {
      other = otherTabRemoves(replaced);
      return { assertion: {} };
    });
    await click("truepane-pay");
    expect(spc.openDialog).toHaveBeenCalledTimes(1);
    expect($("truepane-message").textContent).toContain("Another tab");
    expect(loadWallet()).toEqual(other);
    expect(localStorage.getItem("truepane.demo.v1")).toBeNull();
    // And nothing more is prepared or created from here.
    await click("truepane-pay");
    await click("refill");
    expect(spc.openDialog).toHaveBeenCalledTimes(1);
    expect(plain.refill).not.toHaveBeenCalled();
    expect(loadWallet()).toEqual(other);
  },
);

it("keeps the result of a payment when the wallet is replaced meanwhile", async () => {
  await open();
  await click("truepane-pay");
  let other: SavedWallet | null = null;
  authorization.submitCall.mockImplementation(async (...args: unknown[]) => {
    (args.at(-1) as (hash: string) => void)(HASH);
    other = otherTabRemoves(true);
    return HASH;
  });
  await click("truepane-pay");
  expect($("truepane-message").textContent).toContain("Paid 5.00 USD");
  expect(loadWallet()).toEqual(other);
});

it("takes the money of the ordinary account in the same mode", async () => {
  await open();
  await choose("lying-dialog");
  await click("plain-pay");
  await click("plain-pay");
  expect(plain.openPrompt).toHaveBeenCalledWith("real", "ordinary");
  expect(authorization.submitCall.mock.calls[0]?.[0].call.to).toBe(STRANGER);
  expect($("plain-message").textContent).toContain("received 500.00 USD");
  // The wallet's own list is not about this account.
  expect(loadWallet()?.activity).toEqual([]);
});

it("sends nothing when the dialog is closed", async () => {
  spc.openDialog.mockRejectedValue(new DOMException("", "NotAllowedError"));
  await open();
  await choose("honest-dialog");
  await click("truepane-pay");
  await click("truepane-pay");
  expect(authorization.submitCall).not.toHaveBeenCalled();
  const text = $("truepane-message").textContent;
  expect(text).toContain("Nothing was sent");
  // The browser does not say whether the dialog ever opened.
  expect(text).toContain("If the dialog opened");
});

it("does not ask again for a payment that may still arrive", async () => {
  authorization.submitCall.mockImplementation(
    async (_call, _assertion, _payer, beforeSend) => {
      beforeSend(HASH);
      throw await failure({ kind: "unknown-outcome", hash: HASH });
    },
  );
  chain.lookUp.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: 150,
    oldestLedger: 1,
  });
  await open();
  await click("truepane-pay");
  await click("truepane-pay");
  await click("truepane-pay");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
  expect($("truepane-message").textContent).toContain("may still arrive");
});

it.each(["truepane", "plain"])(
  "pays once when the button is clicked twice: %s",
  async (account) => {
    await open();
    $(`${account}-pay`).click();
    await click(`${account}-pay`);
    expect(authorization.prepareCall).toHaveBeenCalledTimes(1);
    $(`${account}-pay`).click();
    await click(`${account}-pay`);
    expect(authorization.submitCall).toHaveBeenCalledTimes(1);
    expect(loadDemo(WALLET).results).toHaveLength(1);
  },
);

it("changes nothing else while a payment is running", async () => {
  await open();
  await click("truepane-pay");
  spc.openDialog.mockReturnValue(new Promise(() => {}));
  await click("truepane-pay");
  for (const id of ["plain-pay", "refill", "restore"]) {
    expect($<HTMLButtonElement>(id).disabled).toBe(true);
  }
  expect(modeInput("lying-dialog").disabled).toBe(true);
});

it("does not pay again what a reload left unknown", async () => {
  authorization.submitCall.mockImplementation(
    (_call, _assertion, _payer, beforeSend) => {
      beforeSend(HASH);
      return new Promise(() => {});
    },
  );
  chain.lookUp.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: 150,
    oldestLedger: 1,
  });
  await open();
  await click("truepane-pay");
  await click("truepane-pay");
  await open();
  expect($("results").textContent).toContain("Sent, result unknown");
  await click("truepane-pay");
  await click("truepane-pay");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
  expect($("truepane-message").textContent).toContain("may still arrive");
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 150,
    oldestLedger: 1,
  });
  await open();
  expect($("results").textContent).toContain("Paid,");
});

it("does not prepare a payment that another tab just sent", async () => {
  chain.lookUp.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: 150,
    oldestLedger: 1,
  });
  await open();
  await click("truepane-pay");
  const call = authorization.prepareCall.mock.calls[0]?.[1];
  // Too old to be used, the approval is prepared again.
  authorization.isFresh.mockReturnValue(false);
  saveDemo(own, {
    ...loadDemo(WALLET),
    results: [
      {
        account: "truepane",
        label: "From another tab",
        hash: "ef".repeat(32),
        at: new Date().toISOString(),
        result: "unknown",
        expires: 160,
        payment: paymentKey(call) as string,
      },
    ],
  });
  await click("truepane-pay");
  expect(authorization.prepareCall).toHaveBeenCalledTimes(1);
  expect(spc.openDialog).not.toHaveBeenCalled();
  expect($("truepane-message").textContent).toContain("may still arrive");
});

it.each(["truepane", "plain"])(
  "sends nothing that the browser cannot remember: %s",
  async (account) => {
    const sent = vi.fn();
    authorization.submitCall.mockImplementation(
      async (_call, _assertion, _payer, beforeSend) => {
        beforeSend(HASH);
        sent();
        return HASH;
      },
    );
    await open();
    await click(`${account}-pay`);
    const refuse = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("", "QuotaExceededError");
    });
    await click(`${account}-pay`);
    refuse.mockRestore();
    expect(sent).not.toHaveBeenCalled();
    expect($(`${account}-message`).dataset.tone).toBe("error");
  },
);

it("keeps no trace of a payment that only one of its two lists could store", async () => {
  await open();
  await click("truepane-pay");
  const store = localStorage.setItem.bind(localStorage);
  const refuse = vi
    .spyOn(localStorage, "setItem")
    .mockImplementation((key, value) => {
      if (key === "truepane.wallet.v1") {
        throw new DOMException("", "QuotaExceededError");
      }
      store(key, value);
    });
  await click("truepane-pay");
  refuse.mockRestore();
  expect($("truepane-message").dataset.tone).toBe("error");
  expect(loadDemo(WALLET).results).toEqual([]);
  expect($("results-section").hidden).toBe(true);
});

it.each(["truepane", "plain"])(
  "says so when the key that pays the fees is damaged: %s",
  async (account) => {
    const key = "truepane.wallet.v1";
    const saved = JSON.parse(localStorage.getItem(key) ?? "");
    localStorage.setItem(key, JSON.stringify({ ...saved, payerSecret: "S" }));
    await open();
    await click(`${account}-pay`);
    await click(`${account}-pay`);
    expect($(`${account}-message`).dataset.tone).toBe("error");
    expect($(`${account}-message`).textContent).toContain(
      "Something went wrong in this page",
    );
    expect(spc.openDialog).not.toHaveBeenCalled();
    expect(plain.openPrompt).not.toHaveBeenCalled();
  },
);

it("forgets a payment that the network did not take", async () => {
  authorization.submitCall.mockImplementation(
    async (_call, _assertion, _payer, beforeSend) => {
      beforeSend(HASH);
      throw await failure({ kind: "network" });
    },
  );
  await open();
  await click("truepane-pay");
  await click("truepane-pay");
  expect(loadDemo(WALLET).results).toEqual([]);
  expect(loadWallet()?.activity).toEqual([]);
  expect($("results-section").hidden).toBe(true);
});

it("says to refill an account that is too poor", async () => {
  authorization.prepareCall.mockImplementation(async () => {
    throw await failure({
      kind: "refused",
      error: { code: 10, name: "BalanceError" },
    });
  });
  await open();
  await click("plain-pay");
  expect($("plain-message").textContent).toContain("Refill it below");
  expect($("plain-pay").textContent).toBe("Pay 5.00 USD to Karim");
});

it("forgets what was prepared when the mode changes", async () => {
  await open();
  await click("truepane-pay");
  await choose("lying-dialog");
  await click("truepane-pay");
  // This click prepares the payment of the new mode, and opens nothing.
  expect(spc.openDialog).not.toHaveBeenCalled();
  expect(authorization.prepareCall.mock.lastCall?.[1].to).toBe(STRANGER);
});

it("waits for a contact about to be shown by name", async () => {
  await open();
  const wallet = await chain.readWallet();
  chain.readWallet.mockResolvedValue({
    ...wallet,
    contacts: [
      { name: "Karim", address: KARIM, activeAt: wallet.ledgerTime + 30 },
    ],
  });
  await click("truepane-pay");
  expect(authorization.prepareCall).not.toHaveBeenCalled();
  expect($("truepane-message").textContent).toContain("Karim is a new contact");
});

it("records a payment that the network refused without a reason", async () => {
  authorization.submitCall.mockImplementation(
    async (_call, _assertion, _payer, beforeSend) => {
      beforeSend(HASH);
      throw await failure({ kind: "failed", hash: HASH });
    },
  );
  await open();
  await click("truepane-pay");
  await click("truepane-pay");
  expect(loadDemo(WALLET).results).toMatchObject([
    { hash: HASH, result: "refused" },
  ]);
  expect($("truepane-message").querySelector("a")?.href).toContain(HASH);
});

it("reads the balances again after a payment", async () => {
  await open();
  await click("plain-pay");
  expect($("plain-balance").textContent).toBe("1000.00 USD");
  chain.balance.mockResolvedValue(9_950_000_000n);
  await click("plain-pay");
  expect($("plain-balance").textContent).toBe("995.00 USD");
});
