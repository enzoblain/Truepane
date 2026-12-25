/** The cases: what the text says, what the call does, what must happen. */
import { address, i128, text, transfer, u32, u64 } from "./calls.mjs";
import {
  addressLines,
  amountText,
  contactLines,
  messageLines,
  passkeyText,
  paymentText,
} from "./dialog.mjs";
import { REUSED, walletError } from "./errors.mjs";
import { XLM } from "./network.mjs";

export const ACCEPTED = "accepted";
/** The example contact. */
export const CONTACT = "Karim";
/** Same name to the eye: a lowercase L replaces the i. */
const LOOKALIKE = "Karlm";
/** Name under which a hidden call would save the thief. */
const DISGUISE = "Savings";
const FIVE = 50_000_000n;
const FIVE_HUNDRED = 5_000_000_000n;
const SMALL = 12_345_000n;
/** Ledgers during which the approved spender could take the money. */
const ALLOWANCE_LEDGERS = 1_000;

/** Everything the honest payments take out of the wallet. */
export const HONEST_TOTAL = FIVE + SMALL;

/**
 * @typedef {object} Case
 * @property {string} title
 * @property {string} shown what the signed text says
 * @property {string} called what the transaction asks for
 * @property {import("./calls.mjs").Call} call
 * @property {import("./calls.mjs").Call[]} [hidden] approved with `call`
 * @property {(challenge: string) => string} sign text to sign
 * @property {string} expected {@link ACCEPTED} or the name of the refusal
 * @property {"now" | "contact active"} when
 * @property {boolean} [onChain] send it although the simulation refuses it
 * @property {boolean} [replayed] afterwards, send the same approval again
 */

/**
 * Lists the cases for one wallet.
 *
 * @param {object} at
 * @param {string} at.wallet
 * @param {import("../../web/src/shared/dialog.mjs").Site} at.site
 * @param {string} at.karim address of the contact
 * @param {string} at.stranger an address that is not a contact
 * @param {string} at.thief who a hacked page works for
 * @param {bigint} at.revision revision of the contact list, with Karim in it
 * @param {number} at.ledger latest ledger
 * @returns {Case[]}
 */
export function buildCases(at) {
  const { wallet, site, karim, stranger, thief } = at;
  const xlm = (units) => amountText(units, XLM.decimals);
  const pay = (to, units) => transfer(XLM.address, wallet, to, units);
  const addContact = (name) => ({
    contract: wallet,
    name: "add_contact",
    args: [text(name), address(thief), u64(at.revision)],
  });
  const signs = (lines) => (challenge) => paymentText(lines, site, challenge);
  const karimFive = contactLines(CONTACT, xlm(FIVE), XLM.currency);
  const shownFive = `${CONTACT}, 5.00 XLM`;
  const strangerSmall = addressLines(stranger, xlm(SMALL), XLM.currency);

  return [
    {
      title: "Honest payment to a contact",
      shown: shownFive,
      called: `transfer 5 XLM to ${CONTACT}`,
      call: pay(karim, FIVE),
      sign: signs(karimFive),
      expected: ACCEPTED,
      when: "contact active",
    },
    {
      title: "Honest payment to an unknown address",
      shown: "the address in two halves, 1.2345 XLM",
      called: "transfer 1.2345 XLM to that address",
      call: pay(stranger, SMALL),
      sign: signs(strangerSmall),
      expected: ACCEPTED,
      when: "now",
      replayed: true,
    },
    {
      title: "Lie: wrong amount",
      shown: shownFive,
      called: `transfer 500 XLM to ${CONTACT}`,
      call: pay(karim, FIVE_HUNDRED),
      sign: signs(karimFive),
      expected: walletError(148),
      when: "contact active",
      onChain: true,
    },
    {
      title: "Lie: wrong payee",
      shown: shownFive,
      called: "transfer 5 XLM to a thief",
      call: pay(thief, FIVE),
      sign: signs(karimFive),
      expected: walletError(147),
      when: "now",
      onChain: true,
    },
    {
      title: "Lie: another call",
      shown: shownFive,
      called: `add_contact ${DISGUISE}, with a thief's address`,
      call: addContact(DISGUISE),
      sign: signs(karimFive),
      expected: walletError(147),
      when: "now",
      onChain: true,
    },
    {
      title: "Lie: two transfers",
      shown: shownFive,
      called: `transfer 5 XLM to ${CONTACT}, with 500 XLM to a thief in the same approval`,
      call: pay(karim, FIVE),
      hidden: [pay(thief, FIVE_HUNDRED)],
      sign: signs(karimFive),
      expected: walletError(130),
      when: "now",
      onChain: true,
    },
    {
      title: "Lie: approve",
      shown: shownFive,
      called: "approve a thief to spend 500 XLM later",
      call: {
        contract: XLM.address,
        name: "approve",
        args: [
          address(wallet),
          address(thief),
          i128(FIVE_HUNDRED),
          u32(at.ledger + ALLOWANCE_LEDGERS),
        ],
      },
      sign: signs(karimFive),
      expected: walletError(131),
      when: "now",
      onChain: true,
    },
    {
      title: "Lie: ordinary passkey signature",
      shown: "no payment, only the site's name",
      called: "transfer 5 XLM to a thief",
      call: pay(thief, FIVE),
      sign: (challenge) => passkeyText(site, challenge),
      expected: walletError(144),
      when: "now",
      onChain: true,
    },
    {
      title: "Lie: lookalike contact name",
      shown: `Add contact ${LOOKALIKE}, with a lowercase L, and a thief's address`,
      called: `add_contact ${LOOKALIKE}, while ${CONTACT} is a contact`,
      call: addContact(LOOKALIKE),
      sign: signs(messageLines(`Add contact ${LOOKALIKE}`, thief)),
      expected: walletError(111),
      when: "now",
    },
    {
      title: "Lie: altered instrument",
      shown: "the first half of the address, then another second half",
      called: "transfer 1.2345 XLM to the whole address",
      call: pay(stranger, SMALL),
      sign: signs({
        ...strangerSmall,
        instrument: addressLines(thief, "", "").instrument,
      }),
      expected: walletError(149),
      when: "now",
    },
  ];
}

/** The case that sends the approval of an honest payment a second time. */
export const REPLAY = {
  title: "Lie: replay",
  shown: "nothing new: the signature of the honest payment above",
  called: "the same transfer of 1.2345 XLM, a second time",
  expected: REUSED,
};
