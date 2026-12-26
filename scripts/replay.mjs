/**
 * Replays honest payments and lies against a new wallet on Stellar testnet, for
 * people who cannot open the browser's payment dialog. See README.md.
 *
 * Exit code: 0 when every case behaves as expected, 1 when one does not or the
 * script has a bug, 2 when only testnet kept it from finishing.
 */
import { replay } from "./src/replay.mjs";

await replay(process.argv.slice(2));
