import { AuthImmutableFlag, Keypair } from "@stellar/stellar-sdk/base";
import { afterEach, expect, it, vi } from "vitest";
import { accountExists, accountFlags, fund } from "./ledger";
import { server } from "./test-rpc";

vi.mock("@stellar/stellar-sdk/rpc", async () =>
  (await import("./test-rpc")).rpcModule(),
);

const ADDRESS = Keypair.random().publicKey();

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("reads whether an account exists, and its issuer flags", async () => {
  server.getLedgerEntries.mockResolvedValueOnce({ entries: [] });
  expect(await accountExists(ADDRESS)).toBe(false);
  server.getLedgerEntries.mockResolvedValueOnce({ entries: [{}] });
  expect(await accountExists(ADDRESS)).toBe(true);
  server.getAccountEntry.mockResolvedValue({ flags: AuthImmutableFlag });
  expect(await accountFlags(ADDRESS)).toBe(AuthImmutableFlag);
  expect(server.getAccountEntry).toHaveBeenCalledWith(ADDRESS);
});

it("asks testnet's faucet, and waits 40 seconds at most", async () => {
  const signal = new AbortController().signal;
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
  const ask = vi.fn(async () => ({ ok: true, status: 200 }));
  vi.stubGlobal("fetch", ask);
  await fund(ADDRESS);
  expect(ask).toHaveBeenCalledExactlyOnceWith(
    `https://friendbot.stellar.org/?addr=${ADDRESS}`,
    { signal },
  );
  expect(timeout).toHaveBeenCalledWith(40_000);

  ask.mockResolvedValue({ ok: false, status: 429 });
  await expect(fund(ADDRESS)).rejects.toMatchObject({
    failure: { kind: "friendbot" },
    details: "Error: Friendbot answered 429",
  });
});
