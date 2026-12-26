import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { request } from "./rpc";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("asks a slow question again, alone, and takes the first answer", async () => {
  const ask = vi
    .fn()
    .mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValueOnce("answer");
  const read = request(ask);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3_000);
  await expect(read).resolves.toBe("answer");
  expect(ask).toHaveBeenCalledTimes(2);
});

it("gives up after the second failure", async () => {
  const ask = vi.fn().mockRejectedValue(new Error("429"));
  const read = expect(request(ask)).rejects.toMatchObject({
    failure: { kind: "network" },
    details: "Error: 429",
  });
  await vi.runAllTimersAsync();
  await read;
  expect(ask).toHaveBeenCalledTimes(2);
});
