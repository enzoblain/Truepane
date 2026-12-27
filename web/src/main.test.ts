// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { $, contract, showPage } from "./ui/test-page";
import { newWallet } from "./wallet/setup";
import { type SavedWallet, saveNewWallet } from "./wallet/store";

/** The real page; only the browser and testnet are fake. */
const spc = vi.hoisted(() => ({ checkSupport: vi.fn() }));
const chain = vi.hoisted(() => ({ lookUp: vi.fn(), readWallet: vi.fn() }));
vi.mock("./spc/browser", () => spc);
vi.mock("./wallet/chain", () => chain);

const OWN = contract(1);
const OTHER = contract(2);
const NO_DIALOG = { ok: false, message: "No dialog here.", details: "why" };

/** Opens the address as a new tab would. */
async function open(search = ""): Promise<void> {
  history.replaceState(null, "", `/${search}`);
  showPage("index.html");
  await import("./main");
  await new Promise((resolve) => setTimeout(resolve, 5));
}

/** Stores a wallet in this browser, finished when it has an address. */
function store(wallet?: string): void {
  const saved: SavedWallet = newWallet({
    id: "id",
    publicKeySpki: "",
    registeredAt: "",
  });
  saveNewWallet(wallet ? { ...saved, wallet } : saved);
}

/** Which page is shown, for which wallet, and whether it can pay. */
const shown = () => ({
  start: !$("start").hidden,
  wallet: $("wallet").hidden ? null : $("wallet-id").textContent,
  onlyLooking: $("wallet-note").textContent.includes("looking at this wallet"),
});

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  spc.checkSupport.mockResolvedValue({ ok: true });
  chain.readWallet.mockImplementation(async (id) => ({
    id,
    ledgerTime: 1,
    tokens: [],
    contacts: [],
    contactDelay: 60,
    recoveryAddress: contract(3),
    recoveryDelay: 60,
    recovery: null,
  }));
});

it("starts with the creation of a wallet", async () => {
  await open();
  expect(shown()).toEqual({ start: true, wallet: null, onlyLooking: false });
  expect($("create-form").hidden).toBe(false);
  expect($("support").textContent).toBe("");
});

it("resumes a creation that stopped before the wallet existed", async () => {
  store();
  await open();
  expect(shown()).toEqual({ start: true, wallet: null, onlyLooking: false });
  expect($("create").textContent).toBe("Resume creation");
});

it.each([
  ["without an address", ""],
  ["when the address names it", `?wallet=${OWN}`],
])("opens the wallet of this browser as its owner, %s", async (_, search) => {
  store(OWN);
  await open(search);
  expect(shown()).toEqual({ start: false, wallet: OWN, onlyLooking: false });
});

it("only shows another wallet named in the address", async () => {
  store(OWN);
  await open(`?wallet=${OTHER}`);
  expect(shown()).toEqual({ start: false, wallet: OTHER, onlyLooking: true });
});

it("opens no wallet when the address names none, even with one saved", async () => {
  store(OWN);
  await open("?wallet=");
  expect($("wallet-title").textContent).toBe("Wallet not found");
  expect(chain.readWallet).not.toHaveBeenCalled();
});

it("says why it cannot create a wallet in an unsupported browser", async () => {
  spc.checkSupport.mockResolvedValue(NO_DIALOG);
  await open();
  expect($("support").dataset.tone).toBe("error");
  expect($("support").textContent).toContain(
    "No dialog here. You can still look at a wallet below.",
  );
  expect($("support").querySelector("button")).not.toBeNull();
  expect($("create-form").hidden).toBe(true);
  expect($("look-form").hidden).toBe(false);
});

it("does not call an unsupported browser an error", async () => {
  spc.checkSupport.mockResolvedValue({ ok: false, message: "No dialog here." });
  await open();
  expect($("support").dataset.tone).toBe("neutral");
  expect($("support").textContent).toContain("No dialog here.");
  expect($("support").querySelector("button")).toBeNull();
});

it("still opens a saved wallet in an unsupported browser", async () => {
  spc.checkSupport.mockResolvedValue(NO_DIALOG);
  store(OWN);
  await open();
  expect(shown()).toEqual({ start: false, wallet: OWN, onlyLooking: false });
  expect($("wallet-note").textContent).toContain("No dialog here.");
});
