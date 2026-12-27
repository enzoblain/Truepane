// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { $ } from "../src/ui/test-page";
import { paymentKey } from "../src/wallet/sent";
import { type Activity, loadWallet, saveWallet } from "../src/wallet/store";
import { installLocks } from "../src/wallet/test-locks";
import type { Account } from "./session";
import { type Demo, loadDemo, saveDemo } from "./store";
import {
  authorization,
  chain,
  choose,
  click,
  HASH,
  open,
  otherTabRemoves,
  own,
  PLAIN,
  plain,
  STRANGER,
  spc,
  startAgain,
  WALLET,
} from "./test-demo";

const OTHER_HASH = "ef".repeat(32);
/** What shows each account's signature request: a dialog or a prompt. */
const asks = { truepane: spc.openDialog, plain: plain.openPrompt } as const;

/** The payment prepared last here, as another tab would record it. */
function samePayment(changes: Partial<Activity> = {}): Activity {
  const call = authorization.prepareCall.mock.lastCall?.[1];
  return {
    label: "From another tab",
    hash: OTHER_HASH,
    at: new Date().toISOString(),
    result: "unknown",
    expires: 160,
    payment: paymentKey(call) as string,
    ...changes,
  };
}

/** Another tab of the demo records a payment. */
function otherDemoSends(account: Account, activity: Activity): void {
  const demo = loadDemo(WALLET);
  saveDemo(own, {
    ...demo,
    results: [{ ...activity, account }, ...demo.results],
  });
}

/** The wallet page, in another tab, records a payment. */
function walletPageSends(activity: Activity): void {
  const saved = loadWallet();
  if (!saved) throw new Error("No wallet");
  saveWallet({ ...saved, activity: [activity, ...saved.activity] });
}

/** The three places where the same payment can come from. */
const senders = [
  [
    "truepane",
    "the demo",
    (sent: Activity) => otherDemoSends("truepane", sent),
  ],
  ["plain", "the demo", (sent: Activity) => otherDemoSends("plain", sent)],
  ["truepane", "the wallet page", walletPageSends],
] as const;

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  startAgain();
  chain.lookUp.mockResolvedValue({
    status: "NOT_FOUND",
    latestLedger: 150,
    oldestLedger: 1,
  });
});

for (const [account, sender, send] of senders) {
  const ask = asks[account];
  const message = () => $(`${account}-message`).textContent;
  // The wallet page cannot pay from the ordinary account.
  const tab =
    account === "truepane"
      ? "another tab, of this demo or of your wallet"
      : "another tab of this demo.";

  it.each(["unknown", "done"] as const)(
    `asks nothing when ${sender} just sent the same payment, ${account}: %s`,
    async (result) => {
      await open();
      await click(`${account}-pay`);
      send(samePayment({ result }));
      await click(`${account}-pay`);
      expect(ask).not.toHaveBeenCalled();
      expect(authorization.submitCall).not.toHaveBeenCalled();
      expect(message()).toContain(tab);
      expect($(`${account}-pay`).textContent).toBe("Pay 5.00 USD to Karim");
    },
  );

  it(`sends nothing when ${sender} was faster during the dialog, ${account}`, async () => {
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
    ask.mockImplementation(async () => {
      send(samePayment());
      return { assertion: {} };
    });
    await click(`${account}-pay`);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(sent).not.toHaveBeenCalled();
    expect(message()).toContain(tab);
    // Only what the other tab recorded is kept.
    const kept = [
      ...loadDemo(WALLET).results,
      ...(loadWallet()?.activity ?? []),
    ];
    expect(kept.map(({ hash }) => hash)).toEqual([OTHER_HASH]);
  });

  it(`does not prepare again what ${sender} may still deliver, ${account}`, async () => {
    await open();
    await click(`${account}-pay`);
    send(samePayment());
    await click(`${account}-pay`);
    await click(`${account}-pay`);
    expect(authorization.prepareCall).toHaveBeenCalledTimes(1);
    expect(message()).toContain("may still arrive");
    expect(message()?.includes("wallet page")).toBe(account === "truepane");
  });

  it(`still pays when ${sender} sent another payment, or this one before, ${account}`, async () => {
    await open();
    await click(`${account}-pay`);
    const before = new Date(Date.now() - 60_000).toISOString();
    send(samePayment({ result: "done", at: before }));
    send(samePayment({ hash: "ab".repeat(32), payment: "other" }));
    await click(`${account}-pay`);
    expect(authorization.submitCall).toHaveBeenCalledTimes(1);
    expect(message()).toContain("Paid 5.00 USD");
  });
}

it("lists what the other tab sent", async () => {
  await open();
  await click("plain-pay");
  otherDemoSends("plain", samePayment());
  await click("plain-pay");
  expect($("results").textContent).toContain("From another tab");
});

it("does not mix the payments of the two accounts", async () => {
  await open();
  await click("plain-pay");
  otherDemoSends("truepane", samePayment());
  walletPageSends(samePayment());
  await click("plain-pay");
  expect(authorization.submitCall).toHaveBeenCalledTimes(1);
});

it("pays again once its own payment is known to have arrived", async () => {
  await open();
  await click("truepane-pay");
  // The wallet's copy of a demo payment stays unknown until its page opens.
  walletPageSends(samePayment());
  otherDemoSends("truepane", samePayment());
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 150,
    oldestLedger: 1,
  });
  await open();
  await click("truepane-pay");
  await click("truepane-pay");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
  expect($("truepane-message").textContent).toContain("Paid 5.00 USD");
});

it("refuses the same attack from two tabs", async () => {
  await open();
  await choose("honest-dialog");
  await click("truepane-pay");
  otherDemoSends("truepane", samePayment());
  await click("truepane-pay");
  expect(spc.openDialog).not.toHaveBeenCalled();
});

it.each(["truepane", "plain"] as const)(
  "asks nothing once another tab replaced the wallet: %s",
  async (account) => {
    await open();
    await click(`${account}-pay`);
    otherTabRemoves(true);
    await click(`${account}-pay`);
    expect(asks[account]).not.toHaveBeenCalled();
    expect($(`${account}-message`).textContent).toContain("Another tab");
  },
);

it("prepares nothing once another tab replaced the wallet", async () => {
  await open();
  otherTabRemoves(true);
  await click("truepane-pay");
  expect(authorization.prepareCall).not.toHaveBeenCalled();
  expect($("truepane-message").textContent).toContain("Another tab");
});

it.each(["truepane", "plain"] as const)(
  "refuses a payment that arrived while this one was prepared: %s",
  async (account) => {
    await open();
    const prepare = authorization.prepareCall.getMockImplementation();
    authorization.prepareCall.mockImplementation(async (...args) => {
      const prepared = await prepare?.(...args);
      otherDemoSends(account, samePayment({ result: "done" }));
      // Long enough for the clock to move before the preparation ends.
      await new Promise((resolve) => setTimeout(resolve, 3));
      return prepared;
    });
    await click(`${account}-pay`);
    await click(`${account}-pay`);
    expect(asks[account]).not.toHaveBeenCalled();
  },
);

it("pays again after its settled entry left the list of results", async () => {
  await open();
  await click("truepane-pay");
  walletPageSends(samePayment());
  otherDemoSends("truepane", samePayment());
  chain.lookUp.mockResolvedValue({
    status: "SUCCESS",
    latestLedger: 150,
    oldestLedger: 1,
  });
  await open();
  expect(loadWallet()?.activity).toMatchObject([
    { hash: OTHER_HASH, result: "done" },
  ]);
  saveDemo(own, { ...loadDemo(WALLET), results: [] });
  await click("truepane-pay");
  await click("truepane-pay");
  expect(spc.openDialog).toHaveBeenCalledTimes(1);
});

const accounts = [
  ["truepane", WALLET, PLAIN],
  ["plain", PLAIN, WALLET],
] as const;

it.each(accounts)(
  "asks nothing while another tab pays from the same account: %s",
  async (account, address) => {
    const { held, otherTabPays } = installLocks();
    await open();
    await click(`${account}-pay`);
    otherTabPays(address);
    await click(`${account}-pay`);
    expect(asks[account]).not.toHaveBeenCalled();
    expect($(`${account}-message`).textContent).toContain(
      "already open in another tab",
    );
    held.clear();
    await click(`${account}-pay`);
    await click(`${account}-pay`);
    expect(authorization.submitCall).toHaveBeenCalledTimes(1);
  },
);

it.each(accounts)(
  "pays while another tab pays from the other account: %s",
  async (account, _, other) => {
    installLocks().otherTabPays(other);
    await open();
    await click(`${account}-pay`);
    await click(`${account}-pay`);
    expect(authorization.submitCall).toHaveBeenCalledTimes(1);
  },
);

it.each(accounts)(
  "frees the lock when the request is closed: %s",
  async (account) => {
    const { held } = installLocks();
    let during = 0;
    asks[account].mockImplementation(async () => {
      during = held.size;
      throw new DOMException("", "NotAllowedError");
    });
    await open();
    await click(`${account}-pay`);
    await click(`${account}-pay`);
    expect(during).toBe(1);
    expect(held.size).toBe(0);
  },
);

it.each([
  ["the stranger's account", "truepane-pay", "openStranger"],
  ["the ordinary account", "create-plain", "setUp"],
] as const)(
  "keeps what another tab sent while %s was opened here",
  async (_, button, step) => {
    localStorage.removeItem("truepane.demo.v1");
    await open();
    await choose("lying-dialog");
    plain[step].mockImplementation(async (...args: unknown[]) => {
      const demo = args[1] as Demo;
      otherDemoSends("truepane", {
        label: "From another tab",
        hash: OTHER_HASH,
        at: "",
        result: "unknown",
      });
      demo.stranger = STRANGER;
      (args.at(-1) as () => void)();
    });
    // What comes after would read the list again.
    chain.readWallet.mockRejectedValue(new Error("Stop here"));
    await click(button);
    expect(plain[step]).toHaveBeenCalledTimes(1);
    expect(loadDemo(WALLET)).toMatchObject({
      stranger: STRANGER,
      results: [{ hash: OTHER_HASH }],
    });
  },
);
