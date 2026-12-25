// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { Keypair, StrKey } from "@stellar/stellar-sdk/base";
import { beforeEach, expect, it, vi } from "vitest";
import type { Failure } from "../src/wallet/errors";
import {
  forgetWallet,
  loadWallet,
  type SavedWallet,
  saveNewWallet,
} from "../src/wallet/store";
import { loadDemo, saveDemo } from "./store";

/** The real page; only the browser and testnet are fake. */
const chain = vi.hoisted(() => ({
  balance: vi.fn(),
  lookUp: vi.fn(),
  readWallet: vi.fn(),
}));
const spc = vi.hoisted(() => ({ checkSupport: vi.fn(), openDialog: vi.fn() }));
const authorization = vi.hoisted(() => ({
  isFresh: () => true,
  prepareCall: vi.fn(),
  submitCall: vi.fn(),
}));
const force = vi.hoisted(() => ({ sendWithoutSimulation: vi.fn() }));
const plain = vi.hoisted(() => ({
  openPrompt: vi.fn(),
  openStranger: vi.fn(),
  refill: vi.fn(),
  setUp: vi.fn(),
}));
vi.mock("../src/wallet/chain", () => chain);
vi.mock("../src/spc/browser", () => spc);
vi.mock("../src/wallet/authorization", () => authorization);
vi.mock("./force", () => force);
vi.mock("./plain", () => plain);

const html = readFileSync(`${import.meta.dirname}/index.html`, "utf8");
const contract = (byte: number) =>
  StrKey.encodeContract(new Uint8Array(32).fill(byte));
const WALLET = contract(1);
const PLAIN = contract(4);
const KARIM = Keypair.random().publicKey();
const STRANGER = Keypair.random().publicKey();
const HASH = "cd".repeat(32);
const credential = { id: "id", publicKeySpki: "", registeredAt: "" };

/** The page's own class: each test loads the modules again. */
async function failure(kind: Failure) {
  const { WalletError } = await import("../src/wallet/errors");
  return new WalletError(kind);
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
const modeInput = (mode: string) =>
  document.querySelector(`input[value="${mode}"]`) as HTMLInputElement;

let own: SavedWallet;

/** What another tab does: remove this wallet, and maybe store another one. */
function otherTabRemoves(replaced: boolean): SavedWallet | null {
  forgetWallet(own);
  if (!replaced) return null;
  const other = {
    ...own,
    wallet: contract(9),
    payerSecret: Keypair.random().secret(),
  };
  saveNewWallet(other);
  return other;
}

/** The network refuses what is sent, with this error. */
function refuseWith(code: number, name: string): void {
  const refuse = async (...args: unknown[]) => {
    (args.at(-1) as (hash: string) => void)(HASH);
    throw await failure({
      kind: "refused",
      error: { code, name },
      hash: HASH,
    });
  };
  force.sendWithoutSimulation.mockImplementation(refuse);
  authorization.submitCall.mockImplementation(refuse);
}

async function open(): Promise<void> {
  document.body.innerHTML = html.slice(
    html.indexOf("<body>") + 6,
    html.indexOf('<script type="module"'),
  );
  vi.resetModules();
  await import("./main");
  await settled();
}
async function click(id: string): Promise<void> {
  $(id).click();
  await settled();
}
async function choose(mode: string): Promise<void> {
  modeInput(mode).click();
  await settled();
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  own = {
    wallet: WALLET,
    karim: KARIM,
    credential,
    payerSecret: Keypair.random().secret(),
    salt: "salt",
    activity: [],
  };
  saveNewWallet(own);
  saveDemo(own, {
    wallet: WALLET,
    stranger: STRANGER,
    credential: { ...credential, id: "ordinary" },
    plain: PLAIN,
    results: [],
  });
  spc.checkSupport.mockResolvedValue({ ok: true });
  spc.openDialog.mockResolvedValue({ assertion: {} });
  plain.openPrompt.mockResolvedValue({});
  chain.balance.mockResolvedValue(10_000_000_000n);
  chain.readWallet.mockResolvedValue({
    id: WALLET,
    ledgerTime: 100,
    site: { origin: "https://w.example", rpId: "w.example", icon: "i" },
    tokens: [
      {
        address: contract(2),
        currency: "USD",
        decimals: 7,
        balance: 10_000_000_000n,
      },
    ],
    contacts: [{ name: "Karim", address: KARIM, activeAt: 1 }],
  });
  authorization.prepareCall.mockImplementation(async (_, call) => ({
    call,
    expires: 160,
    requested: { challenge: "real", payeeName: "computed from the call" },
  }));
  authorization.submitCall.mockImplementation(
    async (_call, _assertion, _payer, beforeSend) => {
      beforeSend(HASH);
      return HASH;
    },
  );
});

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
});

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
  expect($("truepane-message").dataset.tone).toBe("success");
  expect($("truepane-message").querySelector("a")?.href).toContain(HASH);
  expect(loadDemo(WALLET).results).toMatchObject([
    { result: "refused", refusal: "WrongPayee (147)" },
  ]);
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
