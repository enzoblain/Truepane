// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import type { Failure } from "../wallet/errors";
import { newWallet } from "../wallet/setup";
import {
  type Activity,
  loadWallet,
  type SavedWallet,
  saveNewWallet,
  saveWallet,
} from "../wallet/store";
import { $, contract, failure, settled, showPage } from "./test-page";

/** The real page; only the browser and testnet are fake. */
const spc = vi.hoisted(() => ({
  iconUrl: vi.fn(),
  registerCredential: vi.fn(),
}));
const testnet = vi.hoisted(() => ({ createWallet: vi.fn() }));
const chain = vi.hoisted(() => ({ lookUp: vi.fn(), readWallet: vi.fn() }));
vi.mock("../spc/browser", () => spc);
vi.mock("../wallet/chain", () => chain);
vi.mock("../wallet/setup", async (original) => ({
  ...(await original<typeof import("../wallet/setup")>()),
  ...testnet,
}));

const credential = { id: "id", publicKeySpki: "", registeredAt: "" };
const WALLET = contract(1);

async function open(): Promise<void> {
  showPage("index.html");
  const { showStart } = await import("./start");
  showStart(loadWallet(), true);
}

async function submit(): Promise<void> {
  $("create").click();
  await settled();
}

/** Shows the key, confirms that it is saved, and goes on. */
async function saveKey(): Promise<void> {
  $("show-key").click();
  $("key-saved").click();
  $("key-continue").click();
  await settled();
}

/** Testnet stops the creation at its second step. */
function stopCreation(kind: Failure): void {
  testnet.createWallet.mockImplementation(async (_saved, _site, onStep) => {
    onStep("account");
    onStep("payee");
    throw await failure(kind);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  spc.registerCredential.mockResolvedValue(credential);
  testnet.createWallet.mockImplementation(
    async (saved: SavedWallet, _site, _onStep, save) => {
      saved.wallet = WALLET;
      save();
    },
  );
  chain.readWallet.mockResolvedValue({
    id: WALLET,
    ledgerTime: 1,
    tokens: [],
    contacts: [],
    contactDelay: 60,
    recoveryAddress: contract(2),
    recoveryDelay: 60,
    recovery: null,
  });
});

it("creates one wallet once the recovery key is saved, and opens it", async () => {
  await open();
  $("create").click();
  await submit();
  expect(spc.registerCredential).toHaveBeenCalledTimes(1);
  expect(testnet.createWallet).not.toHaveBeenCalled();
  const secret = () => $("recovery-secret").textContent ?? "";
  $("show-key").click();
  const shown = secret();
  expect(shown).toMatch(/^S[A-Z2-7]{55}$/);
  await saveKey();
  expect(testnet.createWallet).toHaveBeenCalledTimes(1);
  expect(loadWallet()?.wallet).toBe(WALLET);
  expect(JSON.stringify(localStorage)).not.toContain(shown);
  expect(secret()).toBe("");
  expect($("start").hidden).toBe(true);
  expect($("wallet-id").textContent).toBe(WALLET);
  expect(document.activeElement).toBe($("wallet-title"));
});

it("does not go on before the key was taken and confirmed", async () => {
  await open();
  await submit();
  $("key-continue").click();
  expect($("key-saved-error").textContent).toContain("Download, copy or show");
  $("show-key").click();
  $("key-continue").click();
  expect($("key-saved-error").textContent).toContain("Tick this box");
  await settled();
  expect(testnet.createWallet).not.toHaveBeenCalled();
});

it("resumes a creation that testnet stopped, even after a reload", async () => {
  stopCreation({ kind: "network" });
  await open();
  await submit();
  await saveKey();
  expect($("create-message").dataset.tone).toBe("error");
  expect($("steps").querySelector('[data-state="stopped"]')).not.toBeNull();
  expect($("create").textContent).toBe("Resume creation");
  const confirmed = loadWallet()?.savedRecovery;
  expect(confirmed).toBeTruthy();

  testnet.createWallet.mockReset().mockResolvedValue(undefined);
  await open();
  expect($("create-message").textContent).toContain("finished steps are kept");
  await submit();
  // Neither another passkey nor another recovery key.
  expect(spc.registerCredential).toHaveBeenCalledTimes(1);
  expect($("recovery-key").hidden).toBe(true);
  expect(testnet.createWallet.mock.calls[0]?.[0].savedRecovery).toBe(confirmed);
});

it("links to a step whose result is unknown", async () => {
  stopCreation({ kind: "unknown-outcome", hash: "ab" });
  await open();
  await submit();
  await saveKey();
  expect($("create-message").textContent).toBe(
    "Testnet did not confirm this step in time. Resume in a minute: the page first looks at what was done. View transaction",
  );
  expect($("create-message").querySelector("a")?.href).toContain("/tx/ab");
});

it("creates nothing when the passkey prompt is closed", async () => {
  spc.registerCredential.mockRejectedValue(
    new DOMException("", "NotAllowedError"),
  );
  await open();
  await submit();
  expect($("create-message").textContent).toContain("nothing was created");
  expect(loadWallet()).toBeNull();
});

it("checks the addresses typed on this page", async () => {
  await open();
  $("recovery-own").click();
  expect($("recovery-field").hidden).toBe(false);
  $("recovery-address").value = "GABC";
  await submit();
  expect(document.activeElement).toBe($("recovery-address"));
  expect(spc.registerCredential).not.toHaveBeenCalled();
  $("look-id").value = "CABC";
  $("look-form").querySelector("button")?.click();
  expect($("look-id-error").textContent).toContain("Enter a contract ID");
});

it("opens the wallet whose ID was typed", async () => {
  await open();
  const search = vi.spyOn(location, "search", "set").mockReturnValue();
  // Pasted in two parts, as from a message.
  $("look-id").value = ` ${WALLET.slice(0, 28)} ${WALLET.slice(28)}`;
  $("look-form").querySelector("button")?.click();
  expect(search).toHaveBeenCalledExactlyOnceWith(`?wallet=${WALLET}`);
  search.mockRestore();
});

it("shows the address to correct when its options were closed", async () => {
  await open();
  const details = $("create-form").querySelector("details");
  // What a browser can bring back with the page: the choice, without its event.
  $("recovery-own").checked = true;
  expect(details?.open).toBe(false);
  expect($("recovery-field").hidden).toBe(true);
  await submit();
  expect(details?.open).toBe(true);
  expect($("recovery-field").hidden).toBe(false);
  expect(document.activeElement).toBe($("recovery-address"));
  expect($("recovery-address-error").textContent).not.toBe("");
});

it("asks the browser not to bring back a choice without its field", async () => {
  await open();
  for (const id of ["recovery-new", "recovery-own"]) {
    expect($(id).getAttribute("autocomplete")).toBe("off");
  }
});

/** The browser refuses to store anything, until the returned function is called. */
function refuseStorage(): () => void {
  const refusal = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  return () => refusal.mockRestore();
}

it("takes a corrected recovery address after the browser refused to store", async () => {
  const [typo, corrected] = [contract(5), contract(6)];
  await open();
  $("recovery-own").click();
  $("recovery-address").value = typo;
  const allowStorage = refuseStorage();
  await submit();
  allowStorage();
  expect($("create-message").textContent).toContain("refused to store");
  expect(testnet.createWallet).not.toHaveBeenCalled();
  $("recovery-address").value = corrected;
  await submit();
  expect(testnet.createWallet.mock.calls[0]?.[0].ownRecovery).toBe(corrected);
  expect(loadWallet()?.ownRecovery).toBe(corrected);
});

it("asks to save a new key when the last confirmation was not stored", async () => {
  await open();
  await submit();
  const allowStorage = refuseStorage();
  await saveKey();
  allowStorage();
  expect($("create-message").textContent).toContain("refused to store");
  await submit();
  expect(testnet.createWallet).not.toHaveBeenCalled();
  expect($("recovery-key").hidden).toBe(false);
  await saveKey();
  expect(testnet.createWallet).toHaveBeenCalledTimes(1);
});

it("stores the passkey, then goes on with it after a reload", async () => {
  await open();
  await submit();
  expect($("recovery-key").hidden).toBe(false);
  const first = loadWallet();
  expect(first?.credential).toEqual(credential);
  await open();
  await submit();
  expect($("recovery-key").hidden).toBe(false);
  expect(spc.registerCredential).toHaveBeenCalledTimes(1);
});

it.each(["before", "during"])(
  "keeps a wallet that another tab stored %s the passkey prompt",
  async (when) => {
    await open();
    const other = newWallet({ ...credential, id: "other" });
    if (when === "before") saveNewWallet(other);
    spc.registerCredential.mockImplementation(async () => {
      saveNewWallet(other);
      return credential;
    });
    await submit();
    expect($("create-message").textContent).toContain("Another tab");
    expect(loadWallet()).toEqual(other);
  },
);

/** What another tab made of the same creation: a wallet that already paid. */
function otherTabFinishes(): SavedWallet {
  const saved = loadWallet();
  if (!saved) throw new Error("No creation to finish");
  const payment: Activity = {
    label: "Pay 5.00 USD to Karim",
    hash: "ab",
    at: "",
    result: "unknown",
  };
  const finished = { ...saved, wallet: WALLET, activity: [payment] };
  expect(saveWallet(finished)).toBeNull();
  return finished;
}

/** Leaves a creation that only has its last steps to run. */
function storeUnfinished(): void {
  saveNewWallet({ ...newWallet(credential), savedRecovery: contract(2) });
}

it("does not resume a creation that another tab finished", async () => {
  storeUnfinished();
  await open();
  const finished = otherTabFinishes();
  await submit();
  expect(testnet.createWallet).not.toHaveBeenCalled();
  expect($("create-message").textContent).toContain("Another tab");
  expect($("create-message").textContent).toContain("reload it");
  expect(loadWallet()).toEqual(finished);
});

it("stops at the next step when another tab finished the creation", async () => {
  storeUnfinished();
  await open();
  let finished: SavedWallet | undefined;
  const nextStep = vi.fn();
  testnet.createWallet.mockImplementation(
    async (saved: SavedWallet, _site, onStep, save) => {
      onStep("payee");
      finished = otherTabFinishes();
      saved.karim = "G";
      save();
      nextStep();
    },
  );
  await submit();
  expect(nextStep).not.toHaveBeenCalled();
  expect($("steps").querySelector('[data-state="stopped"]')).not.toBeNull();
  expect($("create-message").textContent).toContain("Another tab");
  expect($("start").hidden).toBe(false);
  expect(loadWallet()).toEqual(finished);
});
