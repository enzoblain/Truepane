/** A testnet RPC whose every answer is chosen by the test. */
import { vi } from "vitest";

/** The methods that the app calls. */
export const server = {
  getAccount: vi.fn(),
  getLatestLedger: vi.fn(),
  getLedgerEntries: vi.fn(),
  getTransaction: vi.fn(),
  pollTransaction: vi.fn(),
  sendTransaction: vi.fn(),
  simulateTransaction: vi.fn(),
};

/**
 * The SDK's RPC module, with {@link server} in place of its client. `vi.mock`
 * only works from the test file itself:
 *
 *   vi.mock("@stellar/stellar-sdk/rpc", async () =>
 *     (await import("./test-rpc")).rpcModule(),
 *   );
 */
export const rpcModule = async () => ({
  ...(await vi.importActual<typeof import("@stellar/stellar-sdk/rpc")>(
    "@stellar/stellar-sdk/rpc",
  )),
  Server: class {
    constructor() {
      Object.assign(this, server);
    }
  },
});
