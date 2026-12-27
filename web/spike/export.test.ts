// @vitest-environment happy-dom
/** The file of the dialog test page, when nobody opened a dialog. */
import { afterEach, expect, it, vi } from "vitest";
import { $, recordDownloads, showPage } from "../src/ui/test-page";

vi.mock("../src/spc/browser", () => ({
  checkSupport: async () => ({ ok: true }),
  iconUrl: () => "https://w.example/instrument.png",
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("leaves the browser a minute to read the file it downloads", async () => {
  showPage("spike/index.html");
  await import("./main");
  const { blobs, links, revoke } = recordDownloads();
  vi.useFakeTimers();
  $("download").click();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(links).toEqual([
    { href: "blob:test/1", download: "dialog-samples.json" },
  ]);
  expect(blobs[0]?.type).toBe("application/json");
  expect(JSON.parse((await blobs[0]?.text()) ?? "")).toMatchObject({
    format: "truepane-dialog-samples/1",
    samples: [],
  });
  expect($("export-message").textContent).toContain("sent to your downloads");
  expect(revoke).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:test/1");
});
