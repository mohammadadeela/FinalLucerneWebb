// ── Cart suggestions ──────────────────────────────────────────────────────────
// "Goes well with your cart": a short list chosen for THIS customer and THIS cart, not the
// same best sellers for everyone. Pure function: the server gathers the signals (orders,
// wishlist, views, sales) and calls rankCartSuggestions; nothing here touches a database.
//
// What a candidate earns points for, strongest first:
//   delivery   it carries the cart past the free-delivery amount (the closer the better)
//   wishlist   she saved it
//   completes  its kind finishes an outfit the cart already started (dress → shoes, bag)
//   together   customers really bought it with the pieces in this cart (website + POS)
//   viewed     she looked at it lately
//   size       it exists in the size she usually buys for that kind of piece
//   plus a smaller push for: colours that sit with the cart, a price that is an easy add-on,
//   her own taste and usual price, what sells best, new pieces and sales.
// What costs points: a kind the cart already has, a size she wears that is sold out, having
// shown it to her several times without her adding it. A small steady shuffle, different for
// each customer and each day, keeps two customers (or two days) from getting the same list.
// The list itself is picked one at a time, so it is never three of the same kind.

import { COMPLETES, colourHarmony, kindOf, onSale, priceOf, type Kind, type P } from "./outfitKinds";

export type ReasonKey = "delivery" | "wishlist" | "together" | "completes" | "size" | "viewed" | "popular" | "new" | "sale";

export interface CartLine {
  productId: number;
  size?: string | null;
  color?: string | null;
  quantity?: number;
}

export interface HistoryLine {
  productId: number;
  size?: string | null;
  price?: number;
}

export interface CartSignals {
  /** product id → how many past orders (website + POS) held it together with a piece of this cart. */
  together?: Record<number, number>;
  /** Products she saved. */
  wishlist?: number[];
  /** product id → how recently she looked at it, 0..1 (1 = just now). */
  viewed?: Record<number, number>;
  /** What she bought before, newest first. */
  history?: HistoryLine[];
  /** product id → pieces sold, all time and lately. */
  sales?: Record<number, { all: number; recent: number }>;
  /** product id → how many times it was already shown to her without being added. */
  seen?: Record<number, number>;
}

export interface CartSuggestInput {
  cart: CartLine[];
  /** The whole catalogue (the cart's own pieces included: their kind and price are read from here). */
  products: P[];
  categories: P[];
  signals?: CartSignals;
  /** The free-delivery amount, or null when that offer is off. */
  deliveryOver?: number | null;
  /** Who and when: the same customer gets a steady list through the day, a new one tomorrow. */
  seed: string;
  limit?: number;
}

export interface CartSuggestion {
  productId: number;
  score: number;
  /** Why it is shown, strongest first (the screen shows the first). */
  reasons: ReasonKey[];
  /** The size she usually buys for this kind of piece, when this piece has it in stock. */
  size?: string;
}

const normSize = (s: unknown) => String(s ?? "").trim().toUpperCase();

/** Stock of one size across the colours: null when the piece has no size information at all. */
export function stockInSize(product: P, size: string): number | null {
  const want = normSize(size);
  if (!want) return null;
  let known = false;
  let total = 0;
  const add = (inv: Record<string, unknown> | undefined | null) => {
    if (!inv || !Object.keys(inv).length) return false;
    known = true;
    for (const [k, v] of Object.entries(inv)) if (normSize(k) === want) total += Number(v) || 0;
    return true;
  };
  const variants: any[] = Array.isArray(product?.colorVariants) ? product.colorVariants : [];
  let fromVariants = false;
  for (const v of variants) if (add(v?.sizeInventory)) fromVariants = true;
  if (!fromVariants) add(product?.sizeInventory);
  if (known) return total;
  const sizes: string[] = (variants.find((v) => v?.sizes?.length)?.sizes as string[]) || product?.sizes || [];
  if (sizes.length) return sizes.some((s) => normSize(s) === want) ? Number(product?.stockQuantity) || 0 : 0;
  return null;
}

/** 0..1, always the same for the same text. */
function unit(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Which reason the customer reads first when a piece has several. Personal and concrete come
// before general: her wishlist, then what carries her to free delivery, then what others bought
// with it, then what finishes the outfit.
const REASON_PRIORITY: ReasonKey[] = ["wishlist", "delivery", "together", "completes", "size", "viewed", "popular", "sale", "new"];

export function rankCartSuggestions(input: CartSuggestInput): CartSuggestion[] {
  const limit = Math.max(1, Math.min(12, input.limit ?? 4));
  const sig = input.signals || {};
  const byId = new Map<number, P>(input.products.map((p) => [Number(p.id), p]));

  const cartIds = new Set(input.cart.map((l) => Number(l.productId)));
  const cartProducts = Array.from(cartIds).map((id) => byId.get(id)).filter(Boolean) as P[];
  const bought = new Set((sig.history || []).map((h) => Number(h.productId)));
  const wishlist = new Set((sig.wishlist || []).map(Number));

  // ── The cart: kinds, spend, average price ───────────────────────────────────────
  const kindOfProduct = new Map<number, Kind>();
  const kindFor = (p: P): Kind => {
    const id = Number(p.id);
    let k = kindOfProduct.get(id);
    if (!k) kindOfProduct.set(id, (k = kindOf(p, input.categories)));
    return k;
  };
  const cartKinds = new Set<Kind>(cartProducts.map(kindFor));
  const spend = input.cart.reduce((n, l) => n + priceOf(byId.get(Number(l.productId))) * Math.max(1, l.quantity ?? 1), 0);
  const avgCart = cartProducts.length ? cartProducts.reduce((n, p) => n + priceOf(p), 0) / cartProducts.length : 0;

  // What each kind of piece completes: the best (earliest) place across the cart's kinds.
  const wanted = new Map<Kind, number>();
  cartKinds.forEach((k) => COMPLETES[k].forEach((w, i) => wanted.set(w, Math.min(wanted.get(w) ?? 99, i))));
  const outfitDone = cartKinds.size >= 3;

  // ── Her: usual size per kind, taste, usual price ────────────────────────────────
  const sizeVotes = new Map<Kind, Map<string, number>>();
  const vote = (p: P | undefined, size: unknown, weight: number) => {
    const s = normSize(size);
    if (!p || !s) return;
    const k = kindFor(p);
    const m = sizeVotes.get(k) || new Map<string, number>();
    m.set(s, (m.get(s) || 0) + weight);
    sizeVotes.set(k, m);
  };
  (sig.history || []).forEach((h, i) => vote(byId.get(Number(h.productId)), h.size, 1 + Math.max(0, 1 - i / 40)));
  input.cart.forEach((l) => vote(byId.get(Number(l.productId)), l.size, 2));
  const usualSize = (k: Kind): string | undefined => {
    const m = sizeVotes.get(k);
    if (!m) return undefined;
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
  };

  const historyKinds = new Map<Kind, number>();
  let historyCount = 0;
  const pastPrices: number[] = [];
  for (const h of sig.history || []) {
    const p = byId.get(Number(h.productId));
    if (!p) continue;
    historyKinds.set(kindFor(p), (historyKinds.get(kindFor(p)) || 0) + 1);
    historyCount++;
    const price = Number(h.price) || priceOf(p);
    if (price > 0) pastPrices.push(price);
  }
  const usualPrice = median(pastPrices);

  const needDelivery = input.deliveryOver != null && input.deliveryOver > 0 && cartProducts.length > 0 && spend < input.deliveryOver;
  const remaining = needDelivery ? (input.deliveryOver as number) - spend : 0;
  const reach = Math.max(60, remaining * 0.6);

  // ── Score every piece that can be bought ─────────────────────────────────────────
  type Scored = { p: P; kind: Kind; score: number; parts: Partial<Record<ReasonKey, number>>; size?: string };
  const pool: Scored[] = [];
  for (const p of input.products) {
    const id = Number(p.id);
    if (cartIds.has(id) || bought.has(id)) continue;
    if ((p.stockQuantity ?? 0) <= 0) continue;
    const price = priceOf(p);
    if (!(price > 0)) continue;

    const kind = kindFor(p);
    const parts: Partial<Record<ReasonKey, number>> = {};
    let score = 0;
    const give = (key: ReasonKey | null, points: number) => {
      score += points;
      if (key && points > 0) parts[key] = (parts[key] || 0) + points;
    };

    // The outfit
    const idx = wanted.get(kind);
    if (idx !== undefined && !cartKinds.has(kind)) give("completes", (45 - idx * 8) * (outfitDone ? 0.7 : 1));
    else if (cartKinds.has(kind) && kind !== "other") give(null, -18);

    // Bought with this cart (website + POS)
    const together = sig.together?.[id] || 0;
    if (together > 0) give(together >= 2 ? "together" : null, Math.min(36, 13 * Math.log(1 + together)));

    // Hers
    if (wishlist.has(id)) give("wishlist", 38);
    const viewed = sig.viewed?.[id] || 0;
    if (viewed > 0) give("viewed", 22 * Math.min(1, viewed));
    if (historyCount > 0) give(null, 12 * ((historyKinds.get(kind) || 0) / historyCount));
    if (usualPrice > 0) {
      const r = price / usualPrice;
      give(null, r >= 0.6 && r <= 1.6 ? 6 : r > 2.8 ? -6 : 0);
    }

    // Her size
    let size: string | undefined;
    const usual = usualSize(kind);
    if (usual) {
      const stock = stockInSize(p, usual);
      if (stock !== null && stock > 0) {
        give("size", 16);
        size = usual;
      } else if (stock !== null) {
        give(null, -45); // she wears it and it is gone: do not tempt her
      }
    }

    // Colours and price next to what is in the cart
    if (cartProducts.length) {
      const harmony = cartProducts.reduce((n, c) => n + colourHarmony(c, p), 0) / cartProducts.length;
      give(null, harmony * 14);
    }
    if (avgCart > 0) {
      const ratio = price / avgCart;
      give(null, ratio >= 0.25 && ratio <= 1 ? 10 : ratio <= 1.5 ? 5 : ratio < 0.25 ? 2 : ratio <= 2.2 ? 1 : -6);
    }

    // Free delivery: the piece that gets her there without a big overshoot
    if (needDelivery) {
      if (price >= remaining) {
        const over = price - remaining;
        give("delivery", over <= reach ? 30 - 14 * (over / reach) : 6);
      } else if (price >= remaining * 0.6) {
        give(null, 6);
      }
    }

    // The shop
    const sold = sig.sales?.[id];
    if (sold) {
      const pop = Math.min(16, Math.log(1 + sold.all + 2 * sold.recent) * 4);
      give(sold.all + 2 * sold.recent >= 8 ? "popular" : null, pop);
    }
    if (p.isNewArrival) give("new", 5);
    if (onSale(p)) give("sale", 6);

    // Shown before, not added
    const seen = sig.seen?.[id] || 0;
    if (seen > 0) give(null, -10 * Math.min(3, seen));

    // Steady shuffle, different for each customer and day (small next to a real signal: a wishlist
    // piece or an outfit match always beats it, but equal pieces take turns)
    give(null, unit(`${input.seed}:${id}`) * 8);

    pool.push({ p, kind, score, parts, size });
  }

  // ── Pick one at a time, so the list is varied ────────────────────────────────────
  const picked: Scored[] = [];
  const left = [...pool];
  while (picked.length < limit && left.length) {
    let bestI = 0;
    let bestV = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const c = left[i];
      const sameKind = picked.filter((x) => x.kind === c.kind && c.kind !== "other").length;
      const sameGroup = picked.filter((x) => x.p.categoryId != null && x.p.categoryId === c.p.categoryId && x.p.subcategoryId === c.p.subcategoryId).length;
      const v = c.score - sameKind * 18 - sameGroup * 5;
      if (v > bestV) {
        bestV = v;
        bestI = i;
      }
    }
    picked.push(left.splice(bestI, 1)[0]);
  }

  return picked.map((c) => {
    const reasons = (Object.entries(c.parts) as [ReasonKey, number][])
      // a reason needs real weight behind it to be shown to the customer
      .filter(([key, pts]) => pts >= (key === "new" || key === "sale" ? 5 : 8))
      .sort((a, b) => REASON_PRIORITY.indexOf(a[0]) - REASON_PRIORITY.indexOf(b[0]))
      .map(([key]) => key);
    return { productId: Number(c.p.id), score: Math.round(c.score * 10) / 10, reasons, ...(c.size ? { size: c.size } : {}) };
  });
}
