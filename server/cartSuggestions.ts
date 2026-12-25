import type { Express } from "express";
import { sql, type SQL } from "drizzle-orm";
import rateLimit from "express-rate-limit";
import { db } from "./db";
import { storage } from "./storage";
import { readCartOfferSettings } from "@shared/cartOffers";
import { rankCartSuggestions, type CartLine, type CartSignals, type HistoryLine } from "@shared/cartSuggest";

/**
 * "Goes well with your cart": POST /api/cart/suggestions
 *
 * Gathers what the shop knows about THIS customer and THIS cart, then lets
 * shared/cartSuggest.ts rank the pieces. Every signal is optional: if one query fails or the
 * customer is a guest with no history, the others still work, and when nothing works at all the
 * answer says so (`ok: false`) and the page falls back to the best sellers.
 *
 * Private data stays private: a signed-in customer's own orders, wishlist and views are read
 * by her id only; a guest gets what her browser session looked at. Nobody else's data is returned,
 * only products (the cost is blanked by hideCost for every answer, see productCost.ts).
 */

const MAX_CART_LINES = 40;
const DAY = 24 * 60 * 60 * 1000;

async function safe<T>(label: string, work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (err: any) {
    console.warn(`[cart-suggestions] ${label} unavailable: ${err?.message || err}`);
    return fallback;
  }
}

const ints = (xs: number[]) => sql.join(xs.map((x) => sql`${x}`), sql`, `);
const texts = (xs: number[]) => sql.join(xs.map((x) => sql`${String(x)}`), sql`, `);

// A busy page asks once per cart change; this only stops a script from hammering the database.
const suggestionsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, reason: "busy", suggestions: [] },
});

/** Past orders (website, cancelled ones left out) that held a piece of this cart, counted per other piece. */
async function boughtTogether(cartIds: number[]): Promise<Record<number, number>> {
  const out: Record<number, number> = {};
  if (!cartIds.length) return out;
  const web = await db.execute(sql`
    SELECT oi2.product_id AS product_id, COUNT(DISTINCT oi1.order_id)::int AS n
    FROM order_items oi1
    JOIN orders o ON o.id = oi1.order_id AND o.status <> 'Cancelled'
    JOIN order_items oi2 ON oi2.order_id = oi1.order_id AND oi2.product_id <> oi1.product_id
    WHERE oi1.product_id IN (${ints(cartIds)})
    GROUP BY oi2.product_id
  `);
  for (const r of web.rows as any[]) out[Number(r.product_id)] = (out[Number(r.product_id)] || 0) + (Number(r.n) || 0);

  // The shop's own POS invoices say a lot about what goes together too.
  const pos = await db.execute(sql`
    SELECT CASE WHEN (other->>'productId') ~ '^[0-9]+$' THEN (other->>'productId')::int END AS product_id,
           COUNT(DISTINCT po.id)::int AS n
    FROM pos_orders po
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(po.items) = 'array' THEN po.items ELSE '[]'::jsonb END) AS mine
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(po.items) = 'array' THEN po.items ELSE '[]'::jsonb END) AS other
    WHERE po.cancelled_at IS NULL
      AND (mine->>'productId') IN (${texts(cartIds)})
      AND (other->>'productId') ~ '^[0-9]+$'
      AND (other->>'productId') NOT IN (${texts(cartIds)})
    GROUP BY 1
  `);
  for (const r of pos.rows as any[]) out[Number(r.product_id)] = (out[Number(r.product_id)] || 0) + (Number(r.n) || 0);
  return out;
}

/** What she bought before (newest first), cancelled orders left out. */
async function purchaseHistory(userId: number): Promise<HistoryLine[]> {
  const rows = await db.execute(sql`
    SELECT oi.product_id, oi.size, oi.price::float8 AS price
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE o.user_id = ${userId} AND o.status <> 'Cancelled'
    ORDER BY o.created_at DESC, oi.id DESC
    LIMIT 150
  `);
  return (rows.rows as any[]).map((r) => ({ productId: Number(r.product_id), size: r.size ?? null, price: Number(r.price) || undefined }));
}

async function wishlistOf(userId: number): Promise<number[]> {
  const rows = await db.execute(sql`SELECT product_id FROM wishlist WHERE user_id = ${userId}`);
  return (rows.rows as any[]).map((r) => Number(r.product_id));
}

/** Pieces she (or this browser) looked at in the last two weeks, 1 = just now. */
async function recentViews(userId: number | null, sessionId: string | null): Promise<Record<number, number>> {
  const who: SQL[] = [];
  if (userId) who.push(sql`user_id = ${userId}`);
  if (sessionId) who.push(sql`session_id = ${sessionId}`);
  if (!who.length) return {};
  const rows = await db.execute(sql`
    SELECT product_id, EXTRACT(EPOCH FROM MAX(created_at)) * 1000 AS last_ms
    FROM product_events
    WHERE event_type = 'view' AND created_at > now() - interval '14 days' AND (${sql.join(who, sql` OR `)})
    GROUP BY product_id
    ORDER BY last_ms DESC
    LIMIT 80
  `);
  const now = Date.now();
  const out: Record<number, number> = {};
  for (const r of rows.rows as any[]) {
    const age = Math.max(0, now - Number(r.last_ms));
    out[Number(r.product_id)] = Math.max(0.15, 1 - age / (14 * DAY));
  }
  return out;
}

export function registerCartSuggestionRoutes(app: Express) {
  app.post("/api/cart/suggestions", suggestionsLimiter, async (req, res) => {
    try {
      const body = (req.body || {}) as any;

      // ── The cart, as the browser holds it ───────────────────────────────────────
      const lines: CartLine[] = (Array.isArray(body.items) ? body.items : [])
        .slice(0, MAX_CART_LINES)
        .map((i: any) => ({
          productId: Math.floor(Number(i?.productId)),
          size: typeof i?.size === "string" ? i.size.slice(0, 20) : null,
          color: typeof i?.color === "string" ? i.color.slice(0, 40) : null,
          quantity: Math.min(20, Math.max(1, Math.floor(Number(i?.quantity)) || 1)),
        }))
        .filter((l: CartLine) => Number.isFinite(l.productId) && l.productId > 0);
      const limit = Math.min(8, Math.max(1, Math.floor(Number(body.limit)) || 4));
      const sessionId = typeof body.sessionId === "string" && body.sessionId.length <= 80 ? body.sessionId : null;
      const seen: Record<number, number> = {};
      if (body.seen && typeof body.seen === "object") {
        for (const [k, v] of Object.entries(body.seen).slice(0, 300)) {
          const id = Number(k), n = Number(v);
          if (Number.isFinite(id) && id > 0 && Number.isFinite(n) && n > 0) seen[id] = Math.min(10, Math.floor(n));
        }
      }

      const userId: number | null = req.isAuthenticated() ? Number((req.user as any).id) || null : null;
      const cartIds = Array.from(new Set(lines.map((l) => l.productId)));

      // ── Everything the shop knows, each part allowed to fail on its own ────────────
      const [products, categories, settingsRows, sales, together, history, wishlist, viewed] = await Promise.all([
        storage.getProducts(),
        safe("categories", () => storage.getCategories(), [] as any[]),
        safe("settings", () => storage.getSiteSettings(), [] as any[]),
        safe("sales", () => storage.getSalesSnapshot(), {} as Record<number, { all: number; recent: number }>),
        safe("together", () => boughtTogether(cartIds), {} as Record<number, number>),
        userId ? safe("history", () => purchaseHistory(userId), [] as HistoryLine[]) : Promise.resolve([] as HistoryLine[]),
        userId ? safe("wishlist", () => wishlistOf(userId), [] as number[]) : Promise.resolve([] as number[]),
        safe("views", () => recentViews(userId, sessionId), {} as Record<number, number>),
      ]);

      const settings: Record<string, string> = {};
      for (const row of settingsRows as any[]) settings[row.key] = row.value;
      if (settings.cart_suggestions_smart === "false") return res.json({ ok: false, reason: "off", suggestions: [] });

      const offers = readCartOfferSettings(settings);
      const signals: CartSignals = { together, wishlist, viewed, history, sales, seen };
      const day = new Date().toISOString().slice(0, 10);
      const seed = `${userId ? `u${userId}` : sessionId ? `s${sessionId}` : `ip${req.ip || ""}`}:${day}`;

      const ranked = rankCartSuggestions({
        cart: lines,
        products: products as any[],
        categories: categories as any[],
        signals,
        deliveryOver: offers.deliveryOn ? offers.deliveryOver : null,
        seed,
        limit,
      });

      const byId = new Map<number, any>((products as any[]).map((p) => [Number(p.id), p]));
      const suggestions = ranked
        .map((r) => ({ product: byId.get(r.productId), reasons: r.reasons, ...(r.size ? { size: r.size } : {}) }))
        .filter((s) => !!s.product);
      // Private to this customer: never cached by a shared cache.
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ ok: true, personal: !!userId, suggestions });
    } catch (err: any) {
      console.warn("[cart-suggestions] failed:", err?.message || err);
      return res.status(200).json({ ok: false, reason: "error", suggestions: [] });
    }
  });
}
