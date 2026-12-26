import { afterEach, expect, it, vi } from "vitest";
import { whileNoOtherTabPays } from "./payment-lock";
import { installLocks, stubLocks } from "./test-locks";

afterEach(() => vi.unstubAllGlobals());

it("holds the lock until the payment ends, then frees it", async () => {
  const { held } = installLocks();
  let end = (_hash: string) => {};
  const paid = whileNoOtherTabPays(
    "A",
    () =>
      new Promise<string>((resolve) => {
        end = resolve;
      }),
  );
  // The lock must outlive the call that asked for it.
  await new Promise((resolve) => setTimeout(resolve));
  expect([...held]).toEqual(["truepane.payment.A"]);
  const second = vi.fn();
  await expect(whileNoOtherTabPays("A", second)).rejects.toMatchObject({
    failure: { kind: "payment-in-progress" },
  });
  expect(second).not.toHaveBeenCalled();
  end("hash");
  expect(await paid).toBe("hash");
  expect(held.size).toBe(0);
});

it("frees the lock when the payment fails, and says why", async () => {
  const { held } = installLocks();
  const closed = new DOMException("", "NotAllowedError");
  const pay = vi.fn().mockRejectedValue(closed);
  await expect(whileNoOtherTabPays("A", pay)).rejects.toBe(closed);
  expect(pay).toHaveBeenCalledTimes(1);
  expect(held.size).toBe(0);
});

it("does not block another account", async () => {
  const { otherTabPays } = installLocks();
  otherTabPays("A");
  expect(await whileNoOtherTabPays("B", async () => "hash")).toBe("hash");
});

it.each([
  ["missing", undefined],
  [
    "refused at once",
    {
      request: () => {
        throw new DOMException("", "SecurityError");
      },
    },
  ],
  [
    "refused later",
    { request: () => Promise.reject(new DOMException("", "SecurityError")) },
  ],
  [
    "lost during the payment",
    {
      request: async (
        _: string,
        __: object,
        run: (lock: object) => unknown,
      ) => {
        await run({});
        throw new DOMException("", "AbortError");
      },
    },
  ],
])("pays once when the locks are %s", async (_, locks) => {
  stubLocks(locks);
  const pay = vi.fn(async () => "hash");
  expect(await whileNoOtherTabPays("A", pay)).toBe("hash");
  expect(pay).toHaveBeenCalledTimes(1);
});
