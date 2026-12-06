/* Which pieces to suggest beside a product.
 *
 * Two rows on the product page are built here:
 *   - "Complete your look": pieces of OTHER kinds that make an outfit with this one
 *     (a dress → shoes, a bag, an accessory), one of each kind first.
 *   - "People also buy": what customers really bought or viewed with it, from any
 *     category, mixed so the row is never a wall of one kind.
 *
 * Each candidate gets a score from: bought/viewed together and sales rank (the order of the
 * server's recommendation list), how well its kind completes this one, colour harmony,
 * a price in the same range, and being on sale. Only pieces in stock are suggested.
 */

import { COMPLETES, colourHarmony, kindOf, onSale, priceOf, type Kind, type P } from "@shared/outfitKinds";

export { kindOf, type Kind };

function baseScore(product: P, candidate: P, rank: Map<number, number>): number {
  let score = 0;
  // Bought / viewed together and best sellers: earlier in the server's list is stronger.
  const r = rank.get(candidate.id);
  if (r !== undefined) score += Math.max(8, 60 - r * 2.5);
  score += colourHarmony(product, candidate) * 22;
  const a = priceOf(product), b = priceOf(candidate);
  if (a > 0 && b > 0) {
    const ratio = b / a;
    // An add-on that costs less than the main piece is the easiest "yes".
    score += ratio <= 1 && ratio >= 0.25 ? 16 : ratio <= 1.5 ? 9 : ratio <= 2.2 ? 3 : 0;
  }
  if (onSale(candidate)) score += 6;
  if (candidate.isNewArrival) score += 3;
  // A small stable shuffle so two similar products do not show the exact same row.
  score += ((product.id * 31 + candidate.id * 17) % 50) / 10;
  return score;
}

/** Takes the best of each group in turn, so no kind fills the row. */
function mixByKind(sorted: { p: P; kind: Kind }[], limit: number, perKind: number): P[] {
  const out: P[] = [];
  const used = new Map<Kind, number>();
  const rest = [...sorted];
  while (out.length < limit && rest.length) {
    const lastKind = out.length ? sorted.find((s) => s.p === out[out.length - 1])?.kind : undefined;
    let i = rest.findIndex((s) => (used.get(s.kind) || 0) < perKind && s.kind !== lastKind);
    if (i < 0) i = rest.findIndex((s) => (used.get(s.kind) || 0) < perKind);
    if (i < 0) break;
    const [pick] = rest.splice(i, 1);
    used.set(pick.kind, (used.get(pick.kind) || 0) + 1);
    out.push(pick.p);
  }
  return out;
}

const available = (product: P, all: P[]) => all.filter((p) => p.id !== product.id && (p.stockQuantity ?? 0) > 0);

/** Pieces of other kinds that finish the outfit. */
export function completeTheLook(product: P, all: P[], categories: P[] | undefined, recommendedIds: number[] = [], limit = 12): P[] {
  const rank = new Map(recommendedIds.map((id, i) => [id, i]));
  const mine = kindOf(product, categories);
  const wanted = COMPLETES[mine];
  const scored = available(product, all)
    .map((p) => ({ p, kind: kindOf(p, categories) }))
    .filter((c) => c.kind !== mine && (c.kind !== "other" || c.p.categoryId !== product.categoryId))
    .map((c) => {
      const order = wanted.indexOf(c.kind);
      return { ...c, score: baseScore(product, c.p, rank) + (order >= 0 ? 45 - order * 8 : 0) };
    })
    .sort((a, b) => b.score - a.score);
  // Only kinds that are worn WITH this piece (never trousers beside a dress). Other kinds
  // are used only when the shop has too few of those to fill a row.
  const fitting = scored.filter((c) => wanted.includes(c.kind));
  const row = mixByKind(fitting, limit, Math.max(2, Math.ceil(limit / 3)));
  if (row.length >= 4) return row;
  return [...row, ...mixByKind(scored.filter((c) => !wanted.includes(c.kind)), limit - row.length, 2)];
}

/** What customers buy with it, from every category, mixed. */
export function peopleAlsoBuy(product: P, all: P[], categories: P[] | undefined, recommendedIds: number[] = [], exclude: P[] = [], limit = 12): P[] {
  const rank = new Map(recommendedIds.map((id, i) => [id, i]));
  const skip = new Set(exclude.map((p) => p.id));
  const mine = kindOf(product, categories);
  const wanted = COMPLETES[mine];
  const scored = available(product, all)
    .filter((p) => !skip.has(p.id))
    .map((p) => ({ p, kind: kindOf(p, categories) }))
    .map((c) => {
      const order = wanted.indexOf(c.kind);
      // The same kind is a fair alternative; a completing kind is a second sale.
      const kindBonus = c.kind === mine ? 14 : order >= 0 ? 20 - order * 3 : 0;
      return { ...c, score: baseScore(product, c.p, rank) + kindBonus };
    })
    .sort((a, b) => b.score - a.score);
  // At most a third of the row from one kind, never two of a kind side by side.
  return mixByKind(scored, limit, Math.max(2, Math.ceil(limit / 3)));
}
