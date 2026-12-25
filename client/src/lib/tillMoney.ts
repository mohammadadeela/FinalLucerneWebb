/* Money at the till: what a customer is likely to hand over, and her change in notes and coins.
   Amounts are compared in agorot, so 169.90 is never a fraction short. Checked by script/test-till-money.ts. */

export const agorot = (shekels: number): number => Math.round((shekels + Number.EPSILON) * 100);

/** The next round sums above what is due (₪85: 90, 100, 200), smallest first. The exact sum has a button of its own. */
export function roundSums(due: number): number[] {
  const sums = [10, 50, 100, 200].map((step) => Math.ceil(agorot(due) / (step * 100)) * step);
  return Array.from(new Set(sums)).filter((sum) => sum * 100 > agorot(due)).sort((a, b) => a - b);
}

const NOTES_AND_COINS = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.1];
export const isNote = (value: number): boolean => value >= 20;

/** The change with the fewest notes and coins. Less than 10 agorot has no coin and is left out. */
export function inNotesAndCoins(sum: number): { value: number; count: number }[] {
  let left = agorot(sum);
  return NOTES_AND_COINS.flatMap((value) => {
    const count = Math.floor(left / agorot(value));
    left -= count * agorot(value);
    return count > 0 ? [{ value, count }] : [];
  });
}

/** The amount being typed, after one more key: a digit, "." or "back". Two decimals, five digits. */
export function typeAmount(typed: string, key: string): string {
  if (key === "back") return typed.slice(0, -1);
  const next = key === "." ? (typed.includes(".") ? typed : `${typed || "0"}.`) : typed === "0" ? key : typed + key;
  return /^\d{0,5}(\.\d{0,2})?$/.test(next) ? next : typed;
}
