/** Keeps two tabs of this browser from paying from one account at once. */
import { WalletError } from "./errors";

/**
 * Pays, unless another tab is already paying from the same account. What the
 * browser stores cannot tell on its own: two tabs that read it at the same
 * instant both find nothing.
 *
 * The browser frees the lock when `pay` ends, however it ends, or when the tab
 * is closed. One without locks, or whose locks fail, pays without them.
 *
 * The lock is granted or refused at once, never waited for. The payment dialog
 * needs that: the browser opens it only shortly after a click.
 *
 * @param account address of the contract that pays
 * @throws WalletError `payment-in-progress`, or what `pay` throws
 */
export async function whileNoOtherTabPays<T>(
  account: string,
  pay: () => Promise<T>,
): Promise<T> {
  let isTaken = false;
  let payment: Promise<T> | null = null;
  try {
    await navigator.locks.request(
      `truepane.payment.${account}`,
      { ifAvailable: true },
      async (lock) => {
        isTaken = lock === null;
        if (isTaken) return;
        payment = pay();
        await payment;
      },
    );
  } catch {
    // Either the payment failed, which is thrown below, or the locks did.
  }
  if (isTaken) throw new WalletError({ kind: "payment-in-progress" });
  return payment ?? pay();
}
