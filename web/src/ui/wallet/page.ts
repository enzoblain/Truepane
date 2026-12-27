/** The wallet page: puts its parts together and keeps them up to date. */
import { Keypair, StrKey } from "@stellar/stellar-sdk/base";
import { shortAddress } from "../../wallet/address";
import { amountText } from "../../wallet/amount";
import type { WalletState } from "../../wallet/chain";
import { explorerUrl } from "../../wallet/network";
import { create, externalLink, find, say } from "../dom";
import { announceArrived, renderActivity, settleActivity } from "./activity";
import { createAsk } from "./approval";
import { createContacts } from "./contacts";
import { createPayForm } from "./pay";
import { createReader } from "./reader";
import { connectRecovery, renderRecovery } from "./recovery";
import { connectRemoval } from "./removal";
import { type WalletPage, WalletSession } from "./session";

function renderBalances({ tokens }: WalletState): void {
  find("#balances").replaceChildren(
    ...tokens.map((token) =>
      create(
        "li",
        {},
        create("span", {}, `Test ${token.currency}`),
        create(
          "span",
          { className: "amount" },
          `${amountText(token.balance, token.decimals)} ${token.currency}`,
        ),
      ),
    ),
  );
  find("#usd-note").hidden = !tokens.some(({ currency }) => currency === "USD");
}

/** Says that the address of the page holds no contract ID. */
function showWrongId(): void {
  find("#wallet-title").textContent = "Wallet not found";
  say(
    find("#wallet-message"),
    "The address of this page does not hold a contract ID. Check the link.",
    "error",
  );
  find("#wallet-loading").hidden = true;
  find("#wallet-retry").hidden = false;
  find("#retry").hidden = true;
}

/** Shows what is known before the wallet is read. */
function showHeader(session: WalletSession): void {
  const { id, own, support } = session.page;
  find("#wallet-id").replaceChildren(
    externalLink(explorerUrl("contract", id), id),
  );
  const note = find("#wallet-note");
  if (!own) {
    note.replaceChildren(
      "You are looking at this wallet. Only the browser that created it can pay from it. ",
      create("a", { href: "./" }, "Go to your own wallet"),
    );
  } else if (!support.ok) {
    say(note, support.message, "error", support.details);
  }
  note.hidden = session.canApprove();
  if (own) {
    const payer = Keypair.fromSecret(own.payerSecret).publicKey();
    find("#payer-link").replaceChildren(
      externalLink(explorerUrl("account", payer), shortAddress(payer)),
    );
    find("#browser-section").hidden = false;
  }
}

/** Shows a wallet and keeps it up to date. */
export async function showWallet(page: WalletPage): Promise<void> {
  find("#wallet").hidden = false;
  find("#wallet-body").hidden = true;
  if (!StrKey.isValidContract(page.id)) {
    showWrongId();
    return;
  }
  const session = new WalletSession(page);
  showHeader(session);

  const ask = createAsk(session, {
    refresh: () => reader.refresh(),
    // Announces nothing: what the form then says would replace it.
    settleSent: () => settleActivity(session),
  });
  const pay = createPayForm(session, ask);
  const contacts = createContacts(session, ask);
  connectRecovery(session, ask);
  connectRemoval(session);
  const settleSent = async () => {
    await settleActivity(session);
    announceArrived(session, pay.sayArrived);
  };
  const reader = createReader(session, {
    show: (wallet) => {
      renderBalances(wallet);
      pay.render(wallet);
      contacts.render(wallet);
      contacts.renderDelays();
      renderRecovery(wallet, session.canApprove());
      renderActivity(session);
      pay.restoreDraft();
      contacts.restoreDraft();
    },
    settleSent,
  });

  say(find("#wallet-message"), "Reading the wallet on testnet…");
  await reader.refresh();
  await settleSent();
  setInterval(() => {
    if (document.hidden) return;
    contacts.renderDelays();
    reader.tick();
  }, 1000);
}
