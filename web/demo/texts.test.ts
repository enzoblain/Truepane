// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { $, failure, showPage } from "../src/ui/test-page";

const BalanceError = { name: "BalanceError", code: 10 };

it.each([
  ["before sending", undefined, "so nothing was sent. Refill it below"],
  ["on testnet", "ab", "The contract refused it and nothing moved."],
])("says where an amount too high was refused: %s", async (_, hash, said) => {
  showPage("demo/index.html");
  const { sayFailure } = await import("./texts");
  const message = $("truepane-message");
  const refused = { kind: "refused", error: BalanceError } as const;
  sayFailure(message, await failure(hash ? { ...refused, hash } : refused));
  expect(message.textContent).toContain(said);
  expect(message.textContent?.includes("nothing was sent")).toBe(!hash);
  expect(message.dataset.tone).toBe("error");
});
