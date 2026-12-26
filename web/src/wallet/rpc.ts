/** The connection to testnet: how long to wait for it, and when to ask again. */
import { Server } from "@stellar/stellar-sdk/rpc";
import { WalletError } from "./errors";
import { RPC_URL } from "./network";

export const server = new Server(RPC_URL);
/** Longest wait for one answer, in milliseconds. */
export const REQUEST_MS = 20_000;
/** After this, the same question is asked a second time. */
const SLOW_MS = 6_000;
/** Pause after a quick failure, such as too many requests. */
const PAUSE_MS = 1_000;

/** The RPC client throws plain objects as well as errors. */
export function describe(error: unknown): string {
  if (error instanceof AggregateError) return describe(error.errors.at(-1));
  return error instanceof Error ? String(error) : JSON.stringify(error);
}

/** Gives up on an answer that does not come. */
export function within<T>(
  milliseconds: number,
  answer: Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`No answer in ${milliseconds / 1000} seconds`)),
      milliseconds,
    );
  });
  return Promise.race([answer, silence]).finally(() => clearTimeout(timer));
}

/** Waits, in milliseconds. */
export const pause = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Asks testnet something that changes nothing there. A question that is slow or
 * fails is asked once more on its own, and the first answer wins: testnet can
 * take 15 seconds for one request out of many.
 */
export async function request<T>(run: () => Promise<T>): Promise<T> {
  const first = run();
  try {
    return await within(SLOW_MS, first);
  } catch {
    // Asked again below.
  }
  try {
    await Promise.race([pause(PAUSE_MS), first.catch(() => pause(PAUSE_MS))]);
    return await within(REQUEST_MS, Promise.any([first, run()]));
  } catch (error) {
    throw new WalletError({ kind: "network" }, describe(error));
  }
}
