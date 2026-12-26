// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { $ } from "../src/ui/test-page";
import { paymentKey } from "../src/wallet/sent";
import { type Activity, loadWallet, saveWallet } from "../src/wallet/store";
import type { Account } from "./session";
import { loadDemo, saveDemo } from "./store";
import {
  authorization,
  chain,
  choose,
  click,
  HASH,
  open,
  otherTabRemoves,
  own,
  plain,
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

  it.each(["unknown", "done"] as const)(
    `asks nothing when ${sender} just sent the same payment, ${account}: %s`,
    async (result) => {
      await open();
      await click(`${account}-pay`);
      send(samePayment({ result }));
      await click(`${account}-pay`);
      expect(ask).not.toHaveBeenCalled();
      expect(authorization.submitCall).not.toHaveBeenCalled();
      expect(message()).toContain(
        "another tab, of this demo or of your wallet",
      );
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
    expect(message()).toContain("another tab, of this demo or of your wallet");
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
