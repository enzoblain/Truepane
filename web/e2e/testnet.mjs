/**
 * Drives the real app on testnet: creates a wallet, adds Karim, waits for the
 * delay, pays him USD 5.00, goes through the hacked-page demo, then cancels a
 * recovery. It also reloads the page at the two worst moments: before the
 * recovery key is confirmed, and right after a payment is sent.
 *
 *   npm run e2e:testnet -- <path to a Chrome, Edge or Chromium binary> [page]
 *
 * `page` is the address of a published copy of the app, with its last slash.
 * Without it, the script serves this folder at http://localhost:5174/.
 *
 * AUTOMATIC APPROVAL: the browser signs with a virtual authenticator and its
 * own test mode accepts the payment dialog. The signed text and the signature
 * come from real browser code, but nobody saw a dialog or used a fingerprint.
 *
 * It starts a separate headless browser on a temporary profile, deleted at the
 * end. It never runs in CI: it needs testnet, Friendbot and a browser.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Address,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { Server } from "@stellar/stellar-sdk/rpc";
import { FRIENDBOT_URL, RPC_URL } from "../src/shared/network.mjs";

const PORT = 5174;
const DEBUG_PORT = 9392;
const LOCAL_PAGE = `http://localhost:${PORT}/`;
/** Longest wait for one answer of the browser. */
const ANSWER_MS = 10_000;
const TOTAL_MS = 12 * 60 * 1000;

const [browserPath, PAGE = LOCAL_PAGE] = process.argv.slice(2);
if (!browserPath) {
  console.error("Give the path to a Chrome, Edge or Chromium binary.");
  process.exit(2);
}

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Repeats a check until it gives a value.
 *
 * @template T
 * @param {string} label
 * @param {() => Promise<T>} check
 */
async function until(label, check, seconds = 90) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const value = await check().catch(() => null);
    if (value) return value;
    await sleep(300);
  }
  throw new Error(`Timed out: ${label}`);
}

/** Connects to the page, and returns what a person does and sees there. */
async function connect() {
  const target = await until("browser", async () => {
    const list = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
    /** @type {{ type: string, webSocketDebuggerUrl: string }[]} */
    const targets = await list.json();
    return targets.find(({ type }) => type === "page");
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  const waiting = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const answer = JSON.parse(data);
    waiting.get(answer.id)?.(answer);
  };
  /** @param {string} method */
  const send = async (method, params = {}) => {
    id += 1;
    const current = id;
    // A reload can lose an answer: without a limit, the script would wait for
    // it forever.
    /** @type {NodeJS.Timeout | undefined} */
    let timer;
    const answer = await new Promise((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${method}: no answer`)),
        ANSWER_MS,
      );
      waiting.set(current, resolve);
      socket.send(JSON.stringify({ id: current, method, params }));
    }).finally(() => {
      clearTimeout(timer);
      waiting.delete(current);
    });
    if (answer.error) throw new Error(`${method}: ${answer.error.message}`);
    return answer.result;
  };
  await send("WebAuthn.enable", { enableUI: false });
  await send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      ctap2Version: "ctap2_1",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  /**
   * Answers the next payment dialogs.
   * @param {"autoAccept" | "autoReject"} mode
   */
  const answerDialogs = (mode) => send("Page.setSPCTransactionMode", { mode });
  await answerDialogs("autoAccept");
  /** @param {string} expression */
  const inPage = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? "Page error");
    }
    return result.value;
  };
  /**
   * Runs code on one element.
   * @param {string} selector
   * @param {string} code what follows the element, such as `.click()`
   */
  const on = (selector, code) =>
    inPage(`document.querySelector(${JSON.stringify(selector)})${code}`);
  return {
    inPage,
    answerDialogs,
    /** @param {string} selector */
    text: (selector) => on(selector, ".innerText"),
    /** @param {string} selector */
    click: (selector) => on(selector, ".click()"),
    /**
     * Whether an element is visible. It fails when the page has no such
     * element, so that a wrong selector is never taken for a hidden one.
     * @param {string} selector
     */
    shown: (selector) => on(selector, ".checkVisibility()"),
    /** The review dialog opens once the transaction is prepared. */
    reviewOpens: () => until("review", () => on("#review", ".open")),
  };
}

/** @typedef {Awaited<ReturnType<typeof connect>>} Page */

/**
 * Starts a recovery with the key the page showed, as its holder would.
 *
 * @param {string} wallet
 * @param {string} secret
 */
async function startRecovery(wallet, secret) {
  const key = Keypair.fromSecret(secret);
  await fetch(`${FRIENDBOT_URL}/?addr=${key.publicKey()}`);
  const server = new Server(RPC_URL);
  const transaction = new TransactionBuilder(
    await server.getAccount(key.publicKey()),
    { fee: "10000", networkPassphrase: Networks.TESTNET },
  )
    .addOperation(
      Operation.invokeContractFunction({
        contract: wallet,
        function: "start_recovery",
        args: [Address.fromString(key.publicKey()).toScVal()],
      }),
    )
    .setTimeout(60)
    .build();
  const ready = await server.prepareTransaction(transaction);
  ready.sign(key);
  const { hash } = await server.sendTransaction(ready);
  const { status } = await server.pollTransaction(hash, { attempts: 60 });
  if (status !== "SUCCESS") throw new Error(`start_recovery: ${status}`);
  return hash;
}

/**
 * Goes through the hacked-page demo, from the wallet page and back. The dialog
 * is refused once, as a person who reads it would, then always accepted.
 *
 * @param {Page} page
 */
async function runDemo({ inPage, answerDialogs, text, click, shown }) {
  /**
   * Pays from one account and prints what the page says of it.
   *
   * @param {"truepane" | "plain"} account
   * @param {string} expected
   */
  const pay = async (account, expected) => {
    const button = `#${account}-pay`;
    const message = `#${account}-message`;
    await click(button);
    await until(`${account} ready`, async () =>
      (await text(button)).startsWith("Open"),
    );
    const mode = await inPage(
      `document.querySelector('input[name="mode"]:checked').value`,
    );
    const lines = (await text("#behind-shown")).replace(/\n+/g, " | ");
    await click(button);
    await until(`${account} paid`, () =>
      inPage(
        `document.querySelector("${button}").getAttribute("aria-busy") !== "true" && document.querySelector("${button}").textContent.startsWith("Pay")`,
      ),
    );
    const said = await text(message);
    const url = await inPage(`document.querySelector("${message} a")?.href`);
    console.log(
      `Demo, ${account}, ${mode}\n  ${account === "truepane" ? `dialog lines: ${lines}` : "ordinary passkey prompt"}\n  ${said}\n  ${url ?? "no transaction"}`,
    );
    if (!said.includes(expected)) throw new Error(`Expected: ${expected}`);
  };
  const balances = async () =>
    console.log(
      `  Truepane ${await text("#truepane-balance")}, ordinary ${await text("#plain-balance")}`,
    );
  /** @param {string} mode */
  const choose = (mode) => click(`input[value="${mode}"]`);

  await click('a[href="demo/"]');
  await until("demo", () => shown("#truepane-pay"));
  if (await shown("#hacked")) throw new Error("The page starts hacked");

  // As a person in a hurry: the lie first, without the ordinary account.
  await choose("lying-dialog");
  await pay("truepane", "The proof is a failed transaction");

  await choose("healthy");
  await click("#create-plain");
  await until("ordinary account", () => shown("#plain-pay"), 120);
  console.log(`Demo accounts\n  ${await text("#who-title + dl")}`);
  await balances();

  await pay("truepane", "Paid 5.00 USD to Karim");
  await pay("plain", "Paid 5.00 USD to Karim");
  await balances();

  await choose("honest-dialog");
  if (!(await shown("#hacked"))) throw new Error("No banner on a hacked page");
  await answerDialogs("autoReject");
  await pay("truepane", "Nothing was sent");
  await answerDialogs("autoAccept");

  await choose("lying-dialog");
  await pay("truepane", "WrongPayee");
  await pay("plain", "The stranger received 500.00 USD");
  await balances();

  // What the demo says of a person who confirms without reading.
  await choose("honest-dialog");
  await pay("truepane", "The stranger received 500.00 USD");
  await balances();

  await click("#restore");
  if (await shown("#hacked")) throw new Error("The banner stayed");
  await click(".brand");
  await until("wallet page", () => shown("#wallet-body"), 60);
}

/**
 * Goes through the whole wallet page, with the demo in the middle.
 *
 * @param {Page} page
 */
async function run(page) {
  const { inPage, text, click, shown, reviewOpens } = page;
  /**
   * Goes through the review and the dialog, and prints the transaction.
   * @param {string} button
   */
  const approve = async (button) => {
    await click(button);
    await reviewOpens();
    const title = await text("#review-title");
    const lines = (await text("#review-lines")).replace(/\s*\n+\s*/g, " | ");
    await click("#review-confirm");
    const url = await until(title, () =>
      inPage(`document.querySelector("#review-message a")?.href`),
    );
    const message = await text("#review-message");
    const tone = await inPage(
      `document.querySelector("#review-message").dataset.tone`,
    );
    if (tone !== "success") throw new Error(`${title}: ${message}`);
    await click("#review-close");
    console.log(`${title}\n  dialog lines: ${lines}\n  ${url}`);
  };

  const reload = async () => {
    await inPage("window.beforeReload = true; location.reload()").catch(
      () => {},
    );
    await until("reload", () =>
      inPage(`!window.beforeReload && document.readyState === "complete"`),
    );
  };

  // Some browsers with a built-in content blocker hold every request at
  // startup, then reload the page. Wait for that to be over.
  const reachable = () =>
    inPage(
      `fetch("${RPC_URL}", { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"getHealth"}', signal: AbortSignal.timeout(2000) }).then((r) => r.ok)`,
    );
  await until("testnet from the browser", reachable);
  await sleep(2000);
  await until("testnet from the browser", reachable);
  await until("start page", () => shown("#create"));
  await click("#create");
  await until("recovery key", () => shown("#recovery-key"));
  await click("#show-key");
  const lost = await text("#recovery-secret");
  await reload();
  await until("start page", () => shown("#create"));
  await click("#create");
  await until("new recovery key", () => shown("#recovery-key"));
  await click("#show-key");
  const secret = await text("#recovery-secret");
  const promised = await text("#recovery-wallet");
  if (secret === lost) throw new Error("The unconfirmed key was offered again");
  console.log("Reloaded before confirming: a new recovery key was offered");
  await click("#key-saved");
  await click("#key-continue");
  await until("new wallet", () => shown("#wallet-body"), 60);
  const wallet = await text("#wallet-id");
  if (wallet !== promised) throw new Error("The wallet has another address");
  console.log(`Wallet ${wallet}\n  ${await text("#balances")}`);
  const history = await inPage(
    `[...document.querySelectorAll("#activity li")].map((row) => row.querySelector("div div").innerText + "\\n  " + row.querySelector("a").href).reverse().join("\\n")`,
  );
  console.log(history);

  await click("#contact-example");
  await approve("#contact-review");
  await until(
    "Karim active",
    async () => (await text("#contacts .contact-state")) === "Active",
    120,
  );
  await click("#pay-example");
  await approve("#pay-review");

  // The same payment again, but the page is reloaded as soon as it is sent.
  await click("#pay-example");
  await click("#pay-review");
  await reviewOpens();
  await click("#review-confirm");
  const hash = await until("sent payment", () =>
    inPage(
      `JSON.parse(localStorage.getItem("truepane.wallet.v1")).activity.find(({ result }) => result === "unknown")?.hash`,
    ),
  );
  await reload();
  await until("payment found again", async () =>
    (await text("#pay-message")).includes("has arrived"),
  );
  if (await inPage(`document.querySelector("#pay-amount").value`)) {
    throw new Error("The form still offers the payment that arrived");
  }
  console.log(`Reloaded right after sending: found again\n  ${hash}`);

  await runDemo(page);

  console.log(`Recovery started\n  ${await startRecovery(wallet, secret)}`);
  // A reload also proves that the wallet comes back from storage.
  await reload();
  await until("recovery alert", () => shown("#cancel-recovery"));
  await approve("#cancel-recovery");
  await until("no recovery", async () => !(await shown("#recovery-alert")));
  console.log(`Balance\n  ${await text("#balances")}`);
}

const profile = await mkdtemp(join(tmpdir(), "truepane-e2e-"));
const web = fileURLToPath(new URL("..", import.meta.url));
/** @type {import("node:child_process").ChildProcess[]} */
const processes = [];
let failed = false;
try {
  if (PAGE === LOCAL_PAGE) {
    processes.push(
      spawn(
        process.execPath,
        [
          "node_modules/vite/bin/vite.js",
          "--port",
          String(PORT),
          "--strictPort",
          "--bypass-lock",
        ],
        { cwd: web, stdio: "ignore" },
      ),
    );
  }
  console.log(`Page ${PAGE}`);
  await until("page", async () => (await fetch(PAGE)).ok);
  processes.push(
    spawn(
      browserPath,
      [
        "--headless=new",
        // Leaves the login keychain alone.
        "--use-mock-keychain",
        `--user-data-dir=${profile}`,
        "--remote-debugging-address=127.0.0.1",
        `--remote-debugging-port=${DEBUG_PORT}`,
        "--no-first-run",
        // Some Chromium builds turn payments off.
        "--enable-features=SecurePaymentConfirmationBrowser,WebPayments",
        PAGE,
      ],
      { stdio: "ignore" },
    ),
  );
  const limit = sleep(TOTAL_MS).then(() => {
    throw new Error("The run took too long");
  });
  const page = await connect();
  await Promise.race([
    run(page).catch(async (error) => {
      // Only the messages: the page itself may be showing the recovery key.
      const messages = await page.inPage(
        `[...document.querySelectorAll(".message, .step, .field-error, .contact-state")].map((m) => m.innerText).filter(Boolean).join("\\n")`,
      );
      throw new Error(`${error.message}\nThe page says:\n${messages}`);
    }),
    limit,
  ]);
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  for (const child of processes) child.kill();
  await sleep(1500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failed ? 1 : 0);
