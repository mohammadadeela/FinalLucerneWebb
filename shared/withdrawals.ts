/* Cash taken out of the till's drawer during the day, by an employee or an admin.

   The till writes down how much, who and what for, and the cash count («جرد الصندوق») takes it off what the
   drawer should hold. One that was written by mistake is cancelled, not deleted: it stays in the list, crossed
   out, and counts nowhere.

   These are the rules, for the till's window, the admin's list, the server and script/test-day-summary.ts. */

export type Withdrawal = {
  id: number;
  /** In shekels. */
  amount: string;
  /** What it was for, if it was said. */
  reason: string | null;
  /** Who took it, under the name he signs in to the till with. */
  byId: number | null;
  byName: string | null;
  byRole?: string | null;
  createdAt: string | Date | null;
  cancelledAt: string | Date | null;
  cancelledBy: string | null;
  /** The till's own mark for it, so one that is sent twice is written once. */
  clientRef: string | null;
};

/** More than a drawer holds: a barcode read into the amount's field, not money. */
export const MOST_WITHDRAWN = 100_000;

/** The amount as it was typed, or null when it is not one. */
export function withdrawalAmount(typed: unknown): number | null {
  const amount = Math.round(Number(String(typed ?? "").trim()) * 100) / 100;
  return Number.isFinite(amount) && amount > 0 && amount <= MOST_WITHDRAWN ? amount : null;
}

/** The shop's calendar day (2026-12-26), whatever clock the computer or the server goes by. */
const dayInShop = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: "Asia/Hebron" });

export type Taker = { key: string; name: string | null; role: string | null; total: number; count: number };

/** Whose withdrawal it is: the account, whatever its name was then. */
export const takerOf = (w: Pick<Withdrawal, "byId" | "byName">) => (w.byId != null ? `#${w.byId}` : `${w.byName ?? ""}`);

/** Everybody who took something out, with the sum, the most first. The list is newest first, so a renamed account goes
 *  by its latest name. */
export function takers(list: Withdrawal[]): Taker[] {
  const all = new Map<string, Taker>();
  for (const w of list) {
    if (w.cancelledAt) continue;
    const key = takerOf(w), one = all.get(key) ?? { key, name: w.byName, role: w.byRole ?? null, total: 0, count: 0 };
    all.set(key, { ...one, role: one.role ?? w.byRole ?? null, total: one.total + (Number(w.amount) || 0), count: one.count + 1 });
  }
  return [...all.values()].sort((a, b) => b.total - a.total);
}

/** An admin cancels any of them; an employee his own, on the day he took it. */
export function mayCancelWithdrawal(w: Pick<Withdrawal, "byId" | "createdAt" | "cancelledAt">, user: { id: number; role: string } | null | undefined, now = new Date()): boolean {
  if (w.cancelledAt || !user) return false;
  if (user.role === "admin") return true;
  return w.byId === user.id && w.createdAt != null && dayInShop(new Date(w.createdAt)) === dayInShop(now);
}
