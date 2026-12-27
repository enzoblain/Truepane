// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { beforeEach, expect, it } from "vitest";
import { $, settled } from "../src/ui/test-page";
import { loadDemo, saveDemo } from "./store";
import {
  authorization,
  chain,
  choose,
  click,
  credential,
  failure,
  HASH,
  modeInput,
  open,
  own,
  PLAIN,
  plain,
  refuseWith,
  STRANGER,
  spc,
  startAgain,
  WALLET,
} from "./test-demo";

beforeEach(startAgain);

it("starts healthy, and again after a reload", async () => {
  await open();
  expect(modeInput("healthy").checked).toBe(true);
  expect($("hacked").hidden).toBe(true);
  await choose("lying-dialog");
  expect($("hacked").hidden).toBe(false);
  expect($("hacked-text").textContent).toContain("hacked");
  await open();
  expect(modeInput("healthy").checked).toBe(true);
  expect($("hacked").hidden).toBe(true);
});

it("restores the page from the banner", async () => {
  await open();
  await choose("honest-dialog");
  expect($("behind-paid").textContent).toContain("500.00 USD");
  await click("restore");
  expect($("hacked").hidden).toBe(true);
  expect($("behind-paid").textContent).toBe("5.00 USD to Karim");
  // The button is gone with the banner.
  expect(document.activeElement).toBe(modeInput("healthy"));
});

it("keeps the ordinary account that another tab created", async () => {
  localStorage.removeItem("truepane.demo.v1");
  await open();
  const theirs = { ...credential, id: "theirs" };
  saveDemo(own, {
    wallet: WALLET,
    credential: theirs,
    plain: PLAIN,
    results: [],
  });
  await click("truepane-pay");
  await click("truepane-pay");
  expect(loadDemo(WALLET)).toMatchObject({
    credential: theirs,
    plain: PLAIN,
    results: [{ hash: HASH }],
  });
});

it("attacks Truepane before the ordinary account exists", async () => {
  localStorage.removeItem("truepane.demo.v1");
  plain.openStranger.mockImplementation(async (_own, demo, save) => {
    demo.stranger = STRANGER;
    save();
  });
  refuseWith(147, "WrongPayee");
  await open();
  await choose("honest-dialog");
  expect($("behind-shown").textContent).toContain("The stranger's address");
  await choose("lying-dialog");
  await click("truepane-pay");
  await click("truepane-pay");
  expect(authorization.prepareCall.mock.calls[0]?.[1].to).toBe(STRANGER);
  expect($("truepane-message").dataset.tone).toBe("success");
  expect(plain.setUp).not.toHaveBeenCalled();
  // The second passkey is explained next to the button that asks for it.
  expect($("plain-ready").hidden).toBe(true);
  expect($("plain-setup").textContent).toContain("second passkey");
});

it("shows the ordinary account once it is created", async () => {
  localStorage.removeItem("truepane.demo.v1");
  plain.setUp.mockImplementation(async (_own, demo, _onStep, save) => {
    demo.credential = credential;
    demo.plain = PLAIN;
    save();
  });
  await open();
  await click("create-plain");
  expect($("plain-setup").hidden).toBe(true);
  expect($("plain-pay").textContent).toBe("Pay 5.00 USD to Karim");
  expect(document.activeElement).toBe($("plain-title"));
});

it("shows the recorded run to a browser without the dialog", async () => {
  spc.checkSupport.mockResolvedValue({ ok: false, message: "No dialog" });
  await open();
  expect($("demo").hidden).toBe(true);
  expect($("demo-leave").hidden).toBe(true);
  const recorded = $("demo-recorded");
  expect(recorded.hidden).toBe(false);
  // Labelled as recorded, with its date, its approval and its origin.
  for (const text of [
    "Recorded run of 25 December 2026",
    "Not live",
    "automatic test mode",
    "http://localhost:5174",
    "Truepane: refused",
    "Ordinary account: 500 USD lost",
  ]) {
    expect(recorded.textContent).toContain(text);
  }
  expect($("recorded-refused").className).toBe("action");
  expect($("demo-message").dataset.tone).toBe("neutral");
  expect($("demo-message").querySelector("button")).toBeNull();
  expect(chain.readWallet).not.toHaveBeenCalled();
});

it("cites for the recorded run only transactions kept as evidence", async () => {
  await open();
  const evidence = readFileSync(
    `${import.meta.dirname}/../../docs/testnet.md`,
    "utf8",
  );
  const links = [
    ...document.querySelectorAll<HTMLAnchorElement>("#demo-recorded .action"),
  ].map((link) => link.getAttribute("href") ?? "");
  expect(links).toHaveLength(2);
  const [refused, stolen] = links.map((link) =>
    evidence.split("\n").find((row) => row.includes(link)),
  );
  expect(refused).toContain("`WrongPayee` (147)");
  expect(stolen).toContain("the theft works");
});

it("sends people without a wallet to create one", async () => {
  localStorage.clear();
  await open();
  expect($("demo-message").textContent).toContain("Create one first");
  expect($("demo-leave").hidden).toBe(false);
  expect($("demo-recorded").hidden).toBe(false);
  expect($("recorded-refused").classList).toContain("secondary");
  expect(chain.readWallet).not.toHaveBeenCalled();
});

it("reads the wallet again when the first read failed", async () => {
  chain.readWallet.mockRejectedValueOnce(await failure({ kind: "network" }));
  await open();
  expect($("demo").hidden).toBe(true);
  expect($("demo-message").dataset.tone).toBe("error");
  expect($("demo-retry").hidden).toBe(false);
  let fail = () => {};
  const error = await failure({ kind: "network" });
  chain.readWallet.mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = () => reject(error);
    }),
  );
  $("retry").focus();
  await click("retry");
  // The button that has the focus stays until there is something to show.
  expect($("demo-retry").hidden).toBe(false);
  expect($("retry").textContent).toBe("Trying again…");
  expect($("demo-message").textContent).toContain("Reading your wallet");
  expect($("demo-message").dataset.tone).toBe("neutral");
  fail();
  await settled();
  expect($("demo-message").dataset.tone).toBe("error");
  expect(document.activeElement).toBe($("retry"));
  await click("retry");
  expect(document.activeElement).toBe($("mode-title"));
  expect($("demo").hidden).toBe(false);
  expect($("demo-retry").hidden).toBe(true);
  expect($("truepane-balance").textContent).toBe("1000.00 USD");
});

it("resumes the ordinary account that a reload interrupted", async () => {
  localStorage.removeItem("truepane.demo.v1");
  plain.setUp.mockImplementationOnce(async (_own, demo, _onStep, save) => {
    demo.credential = credential;
    save();
    throw await failure({ kind: "network" });
  });
  await open();
  await click("create-plain");
  expect($("setup-message").textContent).toContain("Finished steps are kept");
  expect($("create-plain").textContent).toBe("Resume creation");
  await open();
  expect($("create-plain").textContent).toBe("Resume creation");
  await click("create-plain");
  expect(plain.setUp.mock.calls[1]?.[1].credential).toEqual(credential);
});

it("refills both accounts, or says why it could not", async () => {
  await open();
  await click("refill");
  expect(plain.refill).toHaveBeenCalledWith(expect.anything(), PLAIN);
  expect($("refill-message").textContent).toContain("Both accounts hold");
  plain.refill.mockRejectedValue(await failure({ kind: "network" }));
  await click("refill");
  expect($("refill-message").dataset.tone).toBe("error");
});

it("keeps the mode locked when a payment button is clicked twice", async () => {
  await open();
  await click("truepane-pay");
  let arrive = () => {};
  authorization.submitCall.mockImplementation(async (...args: unknown[]) => {
    (args.at(-1) as (hash: string) => void)(HASH);
    await new Promise<void>((resolve) => {
      arrive = resolve;
    });
    return HASH;
  });
  await click("truepane-pay");
  await click("truepane-pay");
  for (const id of ["plain-pay", "refill", "create-plain", "restore"]) {
    expect($(id).disabled).toBe(true);
  }
  await choose("lying-dialog");
  expect(modeInput("healthy").checked).toBe(true);
  arrive();
  await settled();
  expect($("truepane-message").textContent).toContain("Paid 5.00 USD to Karim");
  expect($("refill").disabled).toBe(false);
  expect(authorization.submitCall).toHaveBeenCalledTimes(1);
});

/** Promises that only the results of payments keep. */
const LOOKED_UP_LATER = /looked up again|keeps checking/;

it.each([
  ["refill", "refill", "refill-message", "only what is still missing"],
  ["create-plain", "setUp", "setup-message", "first looks at what was done"],
] as const)(
  "promises no later check when the result of %s is unknown",
  async (button, action, message, next) => {
    localStorage.removeItem("truepane.demo.v1");
    await open();
    plain[action].mockRejectedValue(
      await failure({ kind: "unknown-outcome", hash: HASH }),
    );
    await click(button);
    expect($(message).textContent).not.toMatch(LOOKED_UP_LATER);
    expect($(message).textContent).toContain("in time");
    expect($(message).textContent).toContain(next);
    expect($(message).querySelector("a")?.href).toContain(HASH);
  },
);

it("says that no payment left when the stranger's account is uncertain", async () => {
  localStorage.removeItem("truepane.demo.v1");
  await open();
  plain.openStranger.mockRejectedValue(
    await failure({ kind: "unknown-outcome", hash: HASH }),
  );
  await choose("lying-dialog");
  await click("truepane-pay");
  const message = $("truepane-message");
  expect(message.textContent).not.toMatch(LOOKED_UP_LATER);
  expect(message.textContent).toContain("No payment was sent");
  expect(spc.openDialog).not.toHaveBeenCalled();
});

it("says that the ordinary account was cancelled when its prompt is closed", async () => {
  localStorage.removeItem("truepane.demo.v1");
  plain.setUp.mockRejectedValue(new DOMException("", "NotAllowedError"));
  await open();
  await click("create-plain");
  expect($("setup-message").textContent).toContain("nothing was created");
  expect($("setup-message").dataset.tone).toBe("error");
  expect($("setup-message").querySelector("button")).toBeNull();
  expect($("create-plain").textContent).toContain("Create ordinary account");
});
