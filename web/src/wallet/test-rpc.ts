/** A testnet RPC whose every answer is chosen by the test. */
import { vi } from "vitest";

/** Fails when the test did not choose an answer, now or after a reset. */
const unexpected = (method: string) =>
  vi.fn(async () => {
    throw new Error(`Unexpected call to ${method}`);
  }) as ReturnType<typeof vi.fn>;

/** The methods that the app calls. */
export const server = {
  getAccount: unexpected("getAccount"),
  getAccountEntry: unexpected("getAccountEntry"),
  getLatestLedger: unexpected("getLatestLedger"),
  getLedgerEntries: unexpected("getLedgerEntries"),
  getTransaction: unexpected("getTransaction"),
  pollTransaction: unexpected("pollTransaction"),
  sendTransaction: unexpected("sendTransaction"),
  simulateTransaction: unexpected("simulateTransaction"),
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
