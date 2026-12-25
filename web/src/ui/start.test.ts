// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { newWallet } from "../wallet/setup";
import { loadWallet, saveNewWallet } from "../wallet/store";

/** The real page; only the browser is fake, and nothing reaches testnet. */
const spc = vi.hoisted(() => ({
  iconUrl: vi.fn(),
  registerCredential: vi.fn(),
}));
vi.mock("../spc/browser", () => spc);

const html = readFileSync(`${import.meta.dirname}/../../index.html`, "utf8");
const credential = { id: "id", publicKeySpki: "", registeredAt: "" };
const $ = (id: string) => document.getElementById(id) as HTMLElement;

async function open(): Promise<void> {
  document.body.innerHTML = html.slice(
    html.indexOf("<body>") + 6,
    html.indexOf('<script type="module"'),
  );
  vi.resetModules();
  const { showStart } = await import("./start");
  showStart(loadWallet(), true);
}

async function submit(): Promise<void> {
  $("create").click();
  await new Promise((resolve) => setTimeout(resolve, 5));
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  spc.registerCredential.mockResolvedValue(credential);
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
