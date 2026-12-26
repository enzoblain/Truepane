// @vitest-environment happy-dom
import { Keypair } from "@stellar/stellar-sdk/base";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recoveryFile } from "../wallet/recovery-file";
import { RECOVERY_DELAY } from "../wallet/setup";
import { $, contract, showPage } from "./test-page";
import { duration } from "./wallet/time";

const WALLET = contract(1);
const key = Keypair.random();
const file = recoveryFile(WALLET, key);
const onSaved = vi.fn();

const settled = () => new Promise((resolve) => setTimeout(resolve));

/** Ticks "I saved it", then asks to go on. */
function confirm(): void {
  $("key-saved").click();
  $("key-continue").click();
}

beforeEach(async () => {
  onSaved.mockReset();
  showPage("index.html");
  const { showRecoveryKey } = await import("./recovery-key");
  showRecoveryKey(key, WALLET, onSaved);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("tells the real delay everywhere it is written", () => {
  expect(duration(RECOVERY_DELAY)).toBe("1 day");
  expect(file).toContain("after one day");
  expect($("recovery-key").textContent).toContain("after one day");
  expect($("create-form").textContent).toContain("one day to cancel");
});

it("downloads a file with the key and the address, then goes on", async () => {
  vi.useFakeTimers();
  const blobs: Blob[] = [];
  const revoke = vi.fn();
  vi.stubGlobal(
    "URL",
    Object.assign(class extends URL {}, {
      createObjectURL: (blob: Blob) => `blob:test/${blobs.push(blob)}`,
      revokeObjectURL: revoke,
    }),
  );
  const links: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    links.push(this);
  });

  $("download-key").click();
  expect(links.map(({ href, download }) => [href, download])).toEqual([
    ["blob:test/1", `truepane-recovery-${WALLET.slice(0, 6)}.txt`],
  ]);
  expect(await blobs[0]?.text()).toBe(file);
  expect($("key-message").textContent).toContain("Recovery file downloaded");
  // The browser still reads the file after the click.
  vi.advanceTimersByTime(5_000);
  expect(revoke).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:test/1");

  confirm();
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it("counts the key as copied only once the browser copied it", async () => {
  let finish = () => {};
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  $("copy-key").click();
  expect(copy).toHaveBeenCalledExactlyOnceWith(file);
  confirm();
  expect($("key-saved-error").textContent).toContain("Download, copy or show");
  expect(onSaved).not.toHaveBeenCalled();

  finish();
  await settled();
  expect($("key-message").textContent).toContain("address copied");
  expect($("recovery-shown").hidden).toBe(true);
  $("key-continue").click();
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it("shows the key instead when the browser refuses to copy", async () => {
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
    new DOMException("Refused"),
  );
  $("copy-key").click();
  await settled();
  expect($("key-message").dataset.tone).toBe("error");
  expect($("key-message").textContent).toContain("refused to copy");
  expect($("recovery-shown").hidden).toBe(false);
  expect($("recovery-secret").textContent).toBe(key.secret());
  expect($("recovery-wallet").textContent).toBe(WALLET);

  // Seen on screen, it can be saved by hand, but this must still be confirmed.
  $("key-continue").click();
  expect($("key-saved-error").textContent).toContain("Tick this box");
  expect(onSaved).not.toHaveBeenCalled();
  confirm();
  expect(onSaved).toHaveBeenCalledTimes(1);
});
