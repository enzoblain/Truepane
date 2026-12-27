import { expect, it } from "vitest";
import { publicPoint } from "./public-key.mjs";

it("gives the point of a key as WebCrypto writes it alone", async () => {
  const { publicKey } = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const encoded = async (format: "spki" | "raw") =>
    new Uint8Array(await crypto.subtle.exportKey(format, publicKey));
  expect(publicPoint(await encoded("spki"))).toEqual(await encoded("raw"));
});
