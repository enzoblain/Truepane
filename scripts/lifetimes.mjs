/**
 * Reads until when the contracts cited in docs/testnet.md stay on testnet, and
 * extends them with `--extend`. See README.md.
 *
 * Exit code: 0 when everything is live, 1 when something is missing or expired,
 * 2 when testnet did not answer.
 */
import { lifetimes } from "./src/lifetimes.mjs";

await lifetimes(process.argv.slice(2));
