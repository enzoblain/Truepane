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
  // Six seconds of silence, then a pause of one second.
  await vi.advanceTimersByTimeAsync(6_999);
  expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await expect(read).resolves.toBe("answer");
  expect(ask).toHaveBeenCalledTimes(2);
});

it("does not ask twice when the answer comes just in time", async () => {
  const ask = vi.fn(
    () => new Promise((resolve) => setTimeout(resolve, 5_999, "answer")),
  );
  const read = request(ask);
  await vi.runAllTimersAsync();
  await expect(read).resolves.toBe("answer");
  expect(ask).toHaveBeenCalledTimes(1);
});

it("waits 20 seconds for the second answer, not longer", async () => {
  const ask = vi.fn(() => new Promise(() => {}));
  const failed = vi.fn();
  request(ask).catch(failed);
  await vi.advanceTimersByTimeAsync(7_000 + 19_999);
  expect(failed).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(failed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      failure: { kind: "network" },
      details: "Error: No answer in 20 seconds",
    }),
  );
});

it("pauses one second after a quick failure", async () => {
  const ask = vi
    .fn()
    .mockRejectedValueOnce(new Error("429"))
    .mockResolvedValueOnce("answer");
  const read = request(ask);
  await vi.advanceTimersByTimeAsync(999);
  expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await expect(read).resolves.toBe("answer");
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
