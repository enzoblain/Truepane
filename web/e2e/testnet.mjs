/**
 * Drives the real app on testnet: creates a wallet, adds Karim, waits for the
 * delay, pays him USD 5.00, then cancels a recovery. It also reloads the page at
 * the two worst moments: before the recovery key is confirmed, and right after
 * a payment is sent.
 *
 *   npm run e2e:testnet -- <path to a Chrome, Edge or Chromium binary>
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

const PORT = 5174;
const DEBUG_PORT = 9392;
const PAGE = `http://localhost:${PORT}/`;
const RPC = "https://soroban-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
/** Longest wait for one answer of the browser. */
const ANSWER_MS = 10_000;
const TOTAL_MS = 8 * 60 * 1000;

const browserPath = process.argv[2];
if (!browserPath) {
  console.error("Give the path to a Chrome, Edge or Chromium binary.");
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Repeats a check until it gives a value. */
async function until(label, check, seconds = 90) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const value = await check().catch(() => null);
    if (value) return value;
    await sleep(300);
  }
  throw new Error(`Timed out: ${label}`);
}

/** Opens the page and returns a function that runs code in it, as a click. */
async function connect() {
  const target = await until("browser", async () => {
    const list = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
    return (await list.json()).find(({ type }) => type === "page");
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
  const send = async (method, params = {}) => {
    id += 1;
    const current = id;
    // A reload can lose an answer: without a limit, the script would wait for
    // it forever.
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
  await send("Page.setSPCTransactionMode", { mode: "autoAccept" });
  return async (expression) => {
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
}

/** Starts a recovery with the key the page showed, as its holder would. */
async function startRecovery(wallet, secret) {
  const key = Keypair.fromSecret(secret);
  await fetch(`${FRIENDBOT}/?addr=${key.publicKey()}`);
  const server = new Server(RPC);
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

async function run(inPage) {
  const text = (selector) =>
    inPage(`document.querySelector(${JSON.stringify(selector)}).innerText`);
  const click = (selector) =>
    inPage(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const shown = (selector) =>
    inPage(
      `document.querySelector(${JSON.stringify(selector)}).checkVisibility()`,
    );
  /** Goes through the review and the dialog. Returns the transaction. */
  const approve = async (button) => {
    await click(button);
    await until(`review after ${button}`, () =>
      inPage(`document.querySelector("#review").open`),
    );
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
      `fetch("${RPC}", { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"getHealth"}', signal: AbortSignal.timeout(2000) }).then((r) => r.ok)`,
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
  await until("review", () => inPage(`document.querySelector("#review").open`));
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
const processes = [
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
];
let failed = false;
try {
  await until("local server", async () => (await fetch(PAGE)).ok);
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
  const inPage = await connect();
  await Promise.race([
    run(inPage).catch(async (error) => {
      // Only the messages: the page itself may be showing the recovery key.
      const messages = await inPage(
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
