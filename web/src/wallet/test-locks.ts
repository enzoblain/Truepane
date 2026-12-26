/** The browser's locks for tests, which happy-dom does not have. */
import { vi } from "vitest";

type Options = { ifAvailable?: boolean };
type Grant = (lock: { name: string } | null) => Promise<unknown>;

/** Gives this browser locks. Undo with `vi.unstubAllGlobals()`. */
export function installLocks() {
  const held = new Set<string>();
  const request = vi.fn(async (name: string, options: Options, run: Grant) => {
    if (options.ifAvailable && held.has(name)) return run(null);
    // Like the browser, waits for its turn when not told otherwise.
    while (held.has(name)) await new Promise((next) => setTimeout(next, 1));
    held.add(name);
    try {
      return await run({ name });
    } finally {
      held.delete(name);
    }
  });
  stubLocks({ request });
  return {
    held,
    /** Another tab starts paying from this account. */
    otherTabPays: (account: string) => held.add(`truepane.payment.${account}`),
  };
}

/** Replaces the browser's locks, for example with some that fail. */
export function stubLocks(locks: unknown): void {
  vi.stubGlobal(
    "navigator",
    Object.create(navigator, { locks: { value: locks } }),
  );
}
