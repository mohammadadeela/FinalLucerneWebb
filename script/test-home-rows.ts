import assert from "node:assert/strict";
import { pickNewSeason } from "../server/home-rows";

/* The New Arrivals row: same rules as before on a first visit, other new pieces on every
   later visit. Run with: node_modules/.bin/tsx script/test-home-rows.ts */

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 5);
let nextId = 1;
type P = { id: number; categoryId: number; stockQuantity: number; isNewArrival: boolean; createdAt: Date };
const delivery = (categoryId: number, pieces: number, daysAgo: number, extra: Partial<P> = {}): P[] =>
  Array.from({ length: pieces }, (_, i) => ({
    id: nextId++,
    categoryId,
    stockQuantity: 3,
    isNewArrival: false,
    createdAt: new Date(now - daysAgo * DAY - i * 60_000),
    ...extra,
  }));

/** The row exactly as it was built before it started moving on with each visit. */
function rowBefore(all: P[], limit: number): P[] {
  const since = now - 30 * DAY;
  const at = (p: P) => +p.createdAt;
  const byCategory = new Map<number, P[]>();
  for (const p of all) {
    if (p.stockQuantity <= 0 || at(p) < since) continue;
    byCategory.set(p.categoryId, [...(byCategory.get(p.categoryId) || []), p]);
  }
  const queues = [...byCategory.values()]
    .filter((list) => list.length >= 3 || list.some((p) => p.isNewArrival))
    .map((list) => ({
      newest: Math.max(...list.map(at)),
      list: list.sort((a, b) => Number(b.isNewArrival) - Number(a.isNewArrival) || at(b) - at(a) || b.id - a.id),
    }))
    .sort((a, b) => b.newest - a.newest);
  const out: P[] = [];
  while (out.length < limit && queues.some((q) => q.list.length)) {
    for (const q of queues) {
      const next = q.list.shift();
      if (next) out.push(next);
      if (out.length >= limit) break;
    }
  }
  return out;
}

const SHOES = 1, DRESSES = 2, CLOTHES = 3, BELTS = 4, BAGS = 5, ABAYAS = 6;
const ids = (row: P[]) => row.map((p) => p.id);
const cats = (row: P[]) => row.map((p) => p.categoryId);
const noRepeats = (row: P[]) => assert.equal(new Set(ids(row)).size, row.length, "a piece is twice in one row");

// A big shoe delivery, a medium dress delivery, a small clothes delivery, plus things that
// must stay out: an old delivery, a sold-out piece and one stray unmarked belt.
const shop: P[] = [
  ...delivery(SHOES, 40, 2),
  ...delivery(DRESSES, 12, 5),
  ...delivery(CLOTHES, 5, 9),
  ...delivery(SHOES, 6, 200),
  ...delivery(DRESSES, 1, 1, { stockQuantity: 0 }),
  ...delivery(BELTS, 1, 3),
];

// 1. A first visit is the row as it always was, on a computer and on a phone.
for (const limit of [4, 8, 10, 24]) {
  assert.deepEqual(ids(pickNewSeason(shop, limit, 30, now)), ids(rowBefore(shop, limit)));
  assert.deepEqual(ids(pickNewSeason(shop, limit, 30, now, 0, 4)), ids(rowBefore(shop, limit)));
}

// 2. Phone (4 cards on the screen): every visit shows four cards she has not seen, the
//    categories keep their places, and after enough visits she has seen the whole delivery.
{
  const seenShoes = new Set<number>();
  let before: number[] = [];
  for (let visit = 0; visit < 20; visit++) {
    const row = pickNewSeason(shop, 10, 30, now, visit, 4);
    noRepeats(row);
    const screen = row.slice(0, 4);
    assert.deepEqual(cats(screen), [SHOES, DRESSES, CLOTHES, SHOES]);
    assert.equal(ids(screen).filter((id) => before.includes(id)).length, 0, `visit ${visit} repeats the visit before`);
    screen.filter((p) => p.categoryId === SHOES).forEach((p) => seenShoes.add(p.id));
    before = ids(screen);
  }
  assert.equal(seenShoes.size, 40, "20 phone visits should go through all 40 new shoes");
}

// 3. Computer (the whole row of 10): same idea, nothing new is ever left out.
{
  const first = pickNewSeason(shop, 10, 30, now, 0, 10);
  const second = pickNewSeason(shop, 10, 30, now, 1, 10);
  assert.deepEqual(cats(second), cats(first));
  // Only clothes (5 pieces, 3 places) has to go round and show one piece again.
  const again = second.filter((p) => ids(first).includes(p.id));
  assert.deepEqual(cats(again), [CLOTHES]);
  const everything = new Set<number>();
  for (let visit = 0; visit < 12; visit++) pickNewSeason(shop, 10, 30, now, visit, 10).forEach((p) => everything.add(p.id));
  assert.equal(everything.size, 40 + 12 + 5);
  assert.ok(pickNewSeason(shop, 10, 30, now, 7, 10).every((p) => p.stockQuantity > 0 && +p.createdAt > now - 30 * DAY && p.categoryId !== BELTS));
}

// 4. A category smaller than its places keeps showing what it has; the rest still moves on.
{
  const small = [...delivery(SHOES, 30, 1), ...delivery(DRESSES, 1, 2, { isNewArrival: true })];
  for (let visit = 0; visit < 6; visit++) {
    const row = pickNewSeason(small, 10, 30, now, visit, 4);
    noRepeats(row);
    assert.deepEqual(cats(row.slice(0, 4)), [SHOES, DRESSES, SHOES, SHOES]);
  }
  const a = ids(pickNewSeason(small, 10, 30, now, 0, 4).slice(0, 4));
  const b = ids(pickNewSeason(small, 10, 30, now, 1, 4).slice(0, 4));
  assert.equal(a.filter((id) => b.includes(id)).length, 1, "only the single dress stays");
}

// 5. Everything new fits on the screen: the row has nothing else to show and stays as it is.
{
  const few = [...delivery(SHOES, 3, 1), ...delivery(DRESSES, 3, 2)];
  const first = ids(pickNewSeason(few, 10, 30, now, 0, 10));
  assert.equal(first.length, 6);
  for (let visit = 1; visit < 5; visit++) assert.deepEqual(ids(pickNewSeason(few, 10, 30, now, visit, 10)), first);
}

// 6. More categories with news than a phone shows: the ones that did not fit open the next
//    visit, and nobody is shown twice before the others had a turn.
{
  const season = [SHOES, DRESSES, CLOTHES, BELTS, BAGS, ABAYAS].flatMap((c, i) => delivery(c, 8, i + 1));
  assert.deepEqual(cats(pickNewSeason(season, 10, 30, now, 0, 4).slice(0, 4)), [SHOES, DRESSES, CLOTHES, BELTS]);
  assert.deepEqual(cats(pickNewSeason(season, 10, 30, now, 1, 4).slice(0, 4)), [BAGS, ABAYAS, SHOES, DRESSES]);
  assert.deepEqual(cats(pickNewSeason(season, 10, 30, now, 2, 4).slice(0, 4)), [CLOTHES, BELTS, BAGS, ABAYAS]);
  const shown = new Set<number>();
  for (let visit = 0; visit < 12; visit++) {
    const row = pickNewSeason(season, 10, 30, now, visit, 4);
    noRepeats(row);
    for (const p of row.slice(0, 4)) {
      assert.ok(!shown.has(p.id), `visit ${visit} repeats piece ${p.id}`);
      shown.add(p.id);
    }
  }
  assert.equal(shown.size, 48, "12 phone visits go through all 48 new pieces");
}

// 7. Odd input from the address bar never breaks the row.
for (const [visit, seen] of [[-3, 4], [2.7, 4], [NaN, NaN], [5, 0], [5, 99], [99999, 4]] as [number, number][]) {
  const row = pickNewSeason(shop, 10, 30, now, visit, seen);
  assert.equal(row.length, 10);
  noRepeats(row);
}
assert.deepEqual(pickNewSeason([], 10, 30, now, 3, 4), []);

console.log("home rows: all checks passed");
