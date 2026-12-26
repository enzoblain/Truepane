/** The payments whose arrival this tab still has to announce. */
import type { Activity } from "../../wallet/store";

/**
 * Remembers which payments this tab knew with an unknown result. Another tab
 * may find that result first, or the demo page opened in this one, and the
 * person must still hear of it here before they are offered the same payment.
 *
 * It belongs to the tab, like the draft of the form, and survives a reload.
 */
export class Awaited {
  readonly #key: string;
  #hashes: Set<string>;

  constructor(walletId: string) {
    this.#key = `truepane.awaited.${walletId}`;
    this.#hashes = new Set(this.#load());
  }

  /** Follows the list of transactions: an arrival stays until it is told. */
  update(activity: readonly Activity[]): void {
    const arrived = this.arrived(activity);
    const unknown = activity.filter(
      ({ payment, result }) => payment && result === "unknown",
    );
    this.#hashes = new Set([...arrived, ...unknown].map(({ hash }) => hash));
    this.#save();
  }

  /** The payments that arrived without this tab saying so. */
  arrived(activity: readonly Activity[]): Activity[] {
    return activity.filter(
      ({ hash, result }) => result === "done" && this.#hashes.has(hash),
    );
  }

  /** Notes that the person was told of a payment. */
  told({ hash }: Pick<Activity, "hash">): void {
    this.#hashes.delete(hash);
    this.#save();
  }

  #load(): string[] {
    try {
      const saved = JSON.parse(sessionStorage.getItem(this.#key) ?? "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  #save(): void {
    try {
      sessionStorage.setItem(this.#key, JSON.stringify([...this.#hashes]));
    } catch {
      // Without storage, it works until the page is reloaded.
    }
  }
}
