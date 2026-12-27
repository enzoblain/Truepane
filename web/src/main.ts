/** The entry page: chooses between a wallet and the start page. */
import { checkSupport } from "./spc/browser";
import { find, say } from "./ui/dom";
import { showStart } from "./ui/start";
import { showWallet } from "./ui/wallet/page";
import { loadWallet } from "./wallet/store";

/** Chooses the page: a wallet named in the address, the saved one, or none. */
async function start(): Promise<void> {
  const support = await checkSupport();
  const saved = loadWallet();
  const named = new URLSearchParams(location.search).get("wallet");
  const own = saved?.wallet ? { ...saved, wallet: saved.wallet } : null;
  if (named !== null && named !== own?.wallet) {
    showWallet({ id: named, own: null, support });
    return;
  }
  if (own) {
    showWallet({ id: own.wallet, own, support });
    return;
  }
  if (!support.ok) {
    say(
      find("#support"),
      `${support.message} You can still look at a wallet below.`,
      // An unsupported browser is not an error to report.
      support.details ? "error" : "neutral",
      support.details,
    );
  }
  showStart(saved, support.ok);
}

start();
