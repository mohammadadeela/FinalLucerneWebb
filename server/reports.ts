/**
 * Reports engine — single source of truth for the admin "Sales Report",
 * the "Category Capital" page and the per-category drill-down.
 *
 * Business rules (agreed with the shop owner)
 * ───────────────────────────────────────────
 *  • Sales    = money value of what was sold, AFTER discounts and AFTER
 *               returns/exchanges, shipping excluded. What came back was not sold.
 *               Website: only Delivered orders (an exchange order is no new sale: the
 *               piece was sold on the first one).  POS: every invoice, except the ones
 *               that came back whole (cancelled). What an invoice sold is worked out in
 *               shared/posMath.ts, the same way the till's own page does it.
 *  • Cost     = the product's own cost (what one piece really costs the shop, in
 *               shekels: see shared/pricing.ts), or half its price when no cost is saved.
 *  • Profit   = what the pieces sold for (after discounts, returns and exchanges)
 *               − their cost.
 *  • Capital  = cost × units currently in stock.
 *  • A category's own figures (its stock, its capital, its page) are about every product in
 *    it: the ones it is the main category of, and the ones in one of its subcategories. A
 *    product in two of them is in both, and once in the totals. Where the sales are shared
 *    out between the categories, each product counts under its main one.
 *
 * Everything is computed here, in TypeScript, from the raw rows so that every
 * page shows numbers that add up to each other (category rows always sum to the
 * channel totals, cash + card + store-credit always sum to sales, …).
 */
import { db } from "./db";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { parseCostUsd, fullCostIls, estimatedCostIls } from "@shared/pricing";
import { isDeliverySale, posSale } from "@shared/posMath";
import { lastChange } from "./shopNews";

/* ─────────────────────────── constants & helpers ─────────────────────────── */

/** Shop time zone — day/month boundaries are computed here, not in UTC. */
export const REPORT_TZ = "Asia/Hebron";
/** Share of the price taken as the cost of a product with no cost saved. */
export const COST_RATIO = 0.5;

/** What one piece costs the shop in shekels: its saved cost, or half its price. */
export function unitCostOf(p: { cost?: number | null; price?: number } | undefined, fallbackPrice = 0): number {
  if (p?.cost != null && p.cost > 0) return p.cost;
  const price = p?.price && p.price > 0 ? p.price : fallbackPrice;
  return estimatedCostIls(price);
}

const ymdFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORT_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function localYmd(d: Date): string {
  return ymdFormatter.format(d); // YYYY-MM-DD
}

function weekStartOf(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const back = (dt.getUTCDay() + 6) % 7; // Monday = start of week
  dt.setUTCDate(dt.getUTCDate() - back);
  return dt.toISOString().slice(0, 10);
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Postgres `timestamp` (no tz) values are stored in UTC. */
function parseTs(v: any): Date | null {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  let s = String(v).trim();
  if (!/[zZ]|[+-]\d{2}(:?\d{2})?$/.test(s)) s = s.replace(" ", "T") + "Z";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const num = (v: any): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/* ───────────────────────────────── types ─────────────────────────────────── */

export interface ProductInfo {
  id: number;
  name: string;
  price: number;
  /** The saved cost of one piece in shekels; null when none is saved (half the price is used). */
  cost: number | null;
  /** The product's main category, every category it is in, and its subcategories. */
  categoryId: number | null;
  categoryIds: number[];
  subcategoryIds: number[];
  stock: number;
  image: string | null;
  barcode: string | null;
}
export interface CategoryInfo { id: number; name: string; nameAr: string; image: string | null }
export interface SubcategoryInfo { id: number; categoryId: number; name: string; nameAr: string; isActive: boolean }

export interface WebOrderRow {
  id: number;
  status: string;
  createdAt: Date;
  total: number;
  shipping: number;
  credit: number;
  paymentMethod: string;
  /** Sent out for an exchange: its piece was sold on the first order. */
  exchange: boolean;
  region: string | null;
  city: string | null;
  items: { productId: number; qty: number; price: number }[];
}
/** An invoice of the till as the database has it, and when it was made. */
export type PosOrderRow = Record<string, any> & { id: number; createdAt: Date };
export interface RawData {
  products: ProductInfo[];
  categories: CategoryInfo[];
  subcategories: SubcategoryInfo[];
  webOrders: WebOrderRow[]; // the website's orders, cancelled ones left out (items only for Delivered)
  posOrders: PosOrderRow[];
}

/** One product line of one order, after discounts / returns. */
export interface SaleLine {
  channel: "web" | "pos";
  orderId: number;
  ymd: string;
  productId: number;
  categoryId: number; // 0 = no category / deleted product
  qty: number;
  gross: number;
  net: number;
  profit: number;
  cash: number;
  card: number;
  credit: number;
}
export interface OrderSummary {
  channel: "web" | "pos";
  id: number;
  ymd: string;
  isExchangeInvoice: boolean;
  units: number;
  gross: number;
  net: number;
  profit: number;
}
export interface Dataset {
  raw: RawData;
  productById: Map<number, ProductInfo>;
  lines: SaleLine[];
  orders: OrderSummary[];
  /** POS invoices that are exchange invoices. */
  exchangeInvoiceIds: Set<number>;
  loadedAt: number;
}

export interface Agg {
  orders: number;
  units: number;
  gross: number;
  discounts: number;
  sales: number;
  profit: number;
  cash: number;
  card: number;
  credit: number;
}
const emptyAgg = (): Agg => ({ orders: 0, units: 0, gross: 0, discounts: 0, sales: 0, profit: 0, cash: 0, card: 0, credit: 0 });
function roundAgg(a: Agg): Agg {
  return {
    orders: a.orders,
    units: a.units,
    gross: round2(a.gross),
    discounts: round2(a.discounts),
    sales: round2(a.sales),
    profit: round2(a.profit),
    cash: round2(a.cash),
    card: round2(a.card),
    credit: round2(a.credit),
  };
}
function addLineToAgg(a: Agg, l: SaleLine) {
  a.units += l.qty;
  a.gross += l.gross;
  a.discounts += Math.max(0, l.gross - l.net);
  a.sales += l.net;
  a.profit += l.profit;
  a.cash += l.cash;
  a.card += l.card;
  a.credit += l.credit;
}

/* ─────────────────────── raw rows → lines & summaries ────────────────────── */

export function buildDataset(loaded: RawData): Dataset {
  const posById = new Map(loaded.posOrders.map((o) => [Number(o.id), o] as const));
  // An invoice that came back whole (its pieces are in stock again) counts nowhere, and an exchange
  // order of the website is the delivery of a piece that was sold before.
  const invoices = loaded.posOrders.map((order) => ({ order, sale: posSale(order, (id) => posById.get(id)) })).filter(({ sale }) => !sale.cancelled);
  const raw: RawData = { ...loaded, posOrders: invoices.map(({ order }) => order), webOrders: loaded.webOrders.filter((o) => !o.exchange) };
  const productById = new Map(raw.products.map((p) => [p.id, p] as const));
  const lines: SaleLine[] = [];
  const orders: OrderSummary[] = [];

  const catOf = (productId: number) => {
    const p = productById.get(productId);
    return { categoryId: p?.categoryId ?? 0, listPrice: p?.price };
  };
  // Profit of a line = what it sold for − what the pieces cost the shop.
  const profitOf = (productId: number, qty: number, fallbackPrice: number, soldFor: number) =>
    soldFor - qty * unitCostOf(productById.get(productId), fallbackPrice);

  /* ── website: Delivered orders ── */
  for (const o of raw.webOrders) {
    if (o.status !== "Delivered" || o.items.length === 0) continue;
    const ymd = localYmd(o.createdAt);
    const lineGross = o.items.reduce((s, i) => s + i.price * i.qty, 0);
    // Money value of the goods = what was charged minus shipping, plus store credit
    // (credit is a way of paying, not a discount).
    const net = Math.max(0, o.total - o.shipping + o.credit);
    const factor = lineGross > 0 ? net / lineGross : 0;
    const credit = Math.min(o.credit, net);
    const paidReal = Math.max(0, net - credit);
    const isCash = String(o.paymentMethod || "").toLowerCase() === "cash on delivery";
    const sh = net > 0
      ? { cash: isCash ? paidReal / net : 0, card: isCash ? 0 : paidReal / net, credit: credit / net }
      : { cash: 0, card: 0, credit: 0 };
    let units = 0, gross = 0, netSum = 0, profit = 0;
    for (const it of o.items) {
      const { categoryId } = catOf(it.productId);
      const lg = it.price * it.qty;
      const ln = lg * factor;
      const lp = profitOf(it.productId, it.qty, it.price, ln);
      lines.push({
        channel: "web", orderId: o.id, ymd, productId: it.productId, categoryId,
        qty: it.qty, gross: lg, net: ln, profit: lp,
        cash: ln * sh.cash, card: ln * sh.card, credit: ln * sh.credit,
      });
      units += it.qty; gross += lg; netSum += ln; profit += lp;
    }
    orders.push({ channel: "web", id: o.id, ymd, isExchangeInvoice: false, units, gross, net: netSum, profit });
  }

  /* ── POS: every invoice ── */
  for (const { order: o, sale } of invoices) {
    const ymd = localYmd(o.createdAt);
    const cashShare = sale.net > 0 ? sale.cash / sale.net : 0, cardShare = sale.net > 0 ? sale.card / sale.net : 0;
    let units = 0, gross = 0, netSum = 0, profit = 0;
    for (const l of sale.lines) {
      if (l.out <= 0) continue;
      const { categoryId } = catOf(l.productId);
      const lg = l.out * l.price;
      const lp = profitOf(l.productId, l.out, l.price, l.net);
      lines.push({
        channel: "pos", orderId: o.id, ymd, productId: l.productId, categoryId,
        qty: l.out, gross: lg, net: l.net, profit: lp,
        cash: l.net * cashShare, card: l.net * cardShare, credit: 0,
      });
      units += l.out; gross += lg; netSum += l.net; profit += lp;
    }
    orders.push({ channel: "pos", id: o.id, ymd, isExchangeInvoice: sale.exchangeInvoice, units, gross, net: netSum, profit });
  }

  const exchangeInvoiceIds = new Set(orders.filter((o) => o.channel === "pos" && o.isExchangeInvoice).map((o) => o.id));
  return { raw, productById, lines, orders, exchangeInvoiceIds, loadedAt: Date.now() };
}

/* ──────────────────────────────── DB loader ──────────────────────────────── */

async function loadRaw(): Promise<RawData> {
  const [prodRes, catRes, subRes, ordRes, itemRes, posOrders] = await Promise.all([
    db.execute(sql`SELECT id, name, price, cost_price, category_id, subcategory_id, subcategory_ids, stock_quantity, main_image, barcode FROM products`),
    db.execute(sql`SELECT id, name, COALESCE(name_ar, name) AS name_ar, image FROM categories ORDER BY id`),
    db.execute(sql`SELECT id, category_id, name, COALESCE(name_ar, name) AS name_ar, is_active FROM subcategories ORDER BY name`),
    db.execute(sql`SELECT id, status, created_at, total_amount, shipping_cost, credit_used, payment_method, discount_code, shipping_region, city FROM orders WHERE status <> 'Cancelled'`),
    db.execute(sql`SELECT oi.order_id, oi.product_id, oi.quantity, oi.price FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status = 'Delivered'`),
    storage.getPosOrders(),
  ]);

  const categories: CategoryInfo[] = (catRes.rows as any[]).map((r) => ({
    id: Number(r.id), name: String(r.name ?? ""), nameAr: String(r.name_ar ?? r.name ?? ""), image: r.image ?? null,
  }));
  const known = new Set(categories.map((c) => c.id));
  // A category or subcategory that was deleted since is none.
  const subcategories: SubcategoryInfo[] = (subRes.rows as any[]).filter((r) => known.has(Number(r.category_id))).map((r) => ({
    id: Number(r.id), categoryId: Number(r.category_id), name: String(r.name ?? ""), nameAr: String(r.name_ar ?? r.name ?? ""), isActive: r.is_active !== false,
  }));
  const homeOf = new Map(subcategories.map((s) => [s.id, s.categoryId] as const));
  const products: ProductInfo[] = (prodRes.rows as any[]).map((r) => {
    const subcategoryIds = Array.from(new Set([r.subcategory_id, ...(Array.isArray(r.subcategory_ids) ? r.subcategory_ids : [])].map(Number).filter((id) => homeOf.has(id))));
    const categoryIds = Array.from(new Set([Number(r.category_id), ...subcategoryIds.map((id) => homeOf.get(id)!)].filter((id) => known.has(id))));
    const cost = parseCostUsd(r.cost_price);
    return {
      id: Number(r.id),
      name: String(r.name ?? ""),
      price: num(r.price),
      cost: cost != null ? fullCostIls(cost) : null,
      categoryId: categoryIds[0] ?? null,
      categoryIds,
      subcategoryIds,
      stock: Math.max(0, Math.round(num(r.stock_quantity))),
      image: r.main_image ?? null,
      barcode: r.barcode ?? null,
    };
  });
  const itemsByOrder = new Map<number, WebOrderRow["items"]>();
  for (const r of itemRes.rows as any[]) {
    const oid = Number(r.order_id);
    if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
    itemsByOrder.get(oid)!.push({ productId: Number(r.product_id), qty: Math.max(0, Number(r.quantity) || 0), price: num(r.price) });
  }
  const webOrders: WebOrderRow[] = [];
  for (const r of ordRes.rows as any[]) {
    const createdAt = parseTs(r.created_at);
    if (!createdAt) continue;
    webOrders.push({
      id: Number(r.id),
      status: String(r.status ?? ""),
      createdAt,
      total: num(r.total_amount),
      shipping: num(r.shipping_cost),
      credit: num(r.credit_used),
      paymentMethod: String(r.payment_method ?? ""),
      exchange: r.discount_code === "EXCHANGE",
      region: r.shipping_region ?? null,
      city: r.city ?? null,
      items: itemsByOrder.get(Number(r.id)) ?? [],
    });
  }

  return { products, categories, subcategories, webOrders, posOrders: posOrders.map(posOrderRow).filter((o): o is PosOrderRow => !!o) };
}

let cache: { at: number; promise: Promise<Dataset> } | null = null;
const CACHE_MS = 15_000;

/** Loads + normalises everything. Cached for a few seconds so several report endpoints / tabs share one load; a sale or an edit ends it. */
export function getDataset(force = false): Promise<Dataset> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS && cache.at > lastChange("orders", "invoices", "exchanges", "products", "categories")) return cache.promise;
  const promise = loadRaw().then(buildDataset);
  cache = { at: Date.now(), promise };
  promise.catch(() => { if (cache?.promise === promise) cache = null; });
  return promise;
}

/* ─────────────────────────────── period helpers ───────────────────────────── */

export function parseMonthParam(v: unknown): string | null {
  const s = typeof v === "string" ? v : "";
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : null;
}
const inPeriod = (ymd: string, month: string | null) => !month || ymd.startsWith(month);

function lastNMonths(n: number): string[] {
  const now = localYmd(new Date());
  let y = Number(now.slice(0, 4));
  let m = Number(now.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  return out;
}

/** The products of a category (0: the ones in none). */
const productsIn = (ds: Dataset, categoryId: number): ProductInfo[] =>
  ds.raw.products.filter((p) => (categoryId === 0 ? p.categoryIds.length === 0 : p.categoryIds.includes(categoryId)));
const linesOf = (ds: Dataset, products: ProductInfo[]): SaleLine[] => {
  const ids = new Set(products.map((p) => p.id));
  return ds.lines.filter((l) => ids.has(l.productId));
};
/** What a category is made of: its subcategories, and the products in none of them. */
function partsOf(ds: Dataset, categoryId: number): { id: number | null; name: string; nameAr: string; isActive: boolean; products: ProductInfo[] }[] {
  const inside = ds.raw.subcategories.filter((s) => s.categoryId === categoryId);
  if (inside.length === 0) return [];
  const mine = productsIn(ds, categoryId), ids = new Set(inside.map((s) => s.id));
  const rest = mine.filter((p) => !p.subcategoryIds.some((id) => ids.has(id)));
  return [
    ...inside.map(({ id, name, nameAr, isActive }) => ({ id, name, nameAr, isActive, products: mine.filter((p) => p.subcategoryIds.includes(id)) })),
    ...(rest.length > 0 ? [{ id: null, name: "No subcategory", nameAr: "بدون فئة فرعية", isActive: true, products: rest }] : []),
  ];
}

function channelTotals(ds: Dataset, month: string | null, lines = ds.lines) {
  const web = emptyAgg();
  const pos = emptyAgg();
  const ordersSeen = { web: new Set<number>(), pos: new Set<number>() };
  let exchangeInvoices = 0;
  for (const l of lines) {
    if (!inPeriod(l.ymd, month)) continue;
    addLineToAgg(l.channel === "web" ? web : pos, l);
    ordersSeen[l.channel].add(l.orderId);
  }
  // Orders = invoices that still carry sold goods (a fully-returned invoice has none).
  // Exchange invoices are also reported separately so they can be told apart.
  web.orders = ordersSeen.web.size;
  pos.orders = ordersSeen.pos.size;
  exchangeInvoices = Array.from(ordersSeen.pos).filter((id) => ds.exchangeInvoiceIds.has(id)).length;
  const all = emptyAgg();
  for (const k of Object.keys(all) as (keyof Agg)[]) all[k] = web[k] + pos[k];
  return { web: roundAgg(web), pos: roundAgg(pos), all: roundAgg(all), exchangeInvoices };
}

/* ────────────────────────── 1) Sales report (overview) ────────────────────── */

export function buildOverview(ds: Dataset, month: string | null) {
  const totals = channelTotals(ds, month);

  // Monthly timeline (last 12 months, always — the filter only highlights one month)
  const months = lastNMonths(12);
  const mm = new Map<string, { web: Agg; pos: Agg }>(months.map((m) => [m, { web: emptyAgg(), pos: emptyAgg() }] as const));
  const monthOrders = new Map<string, { web: Set<number>; pos: Set<number> }>(months.map((m) => [m, { web: new Set<number>(), pos: new Set<number>() }] as const));
  for (const l of ds.lines) {
    const key = l.ymd.slice(0, 7);
    const bucket = mm.get(key);
    if (!bucket) continue;
    addLineToAgg(bucket[l.channel], l);
    monthOrders.get(key)![l.channel].add(l.orderId);
  }
  const monthly = months.map((m) => {
    const b = mm.get(m)!;
    b.web.orders = monthOrders.get(m)!.web.size;
    b.pos.orders = monthOrders.get(m)!.pos.size;
    return {
      month: m,
      web: { sales: round2(b.web.sales), profit: round2(b.web.profit), orders: b.web.orders, units: b.web.units },
      pos: { sales: round2(b.pos.sales), profit: round2(b.pos.profit), orders: b.pos.orders, units: b.pos.units },
    };
  });

  // The POS month by month, by how the money came in: cash and card taken in the shop, and
  // the delivery sales (page / WhatsApp orders rung up on the POS and paid to the courier)
  // on their own, so the three add up to the month's POS total.
  const deliveryIds = new Set(ds.raw.posOrders.filter(isDeliverySale).map((o) => o.id));
  const pm = new Map<string, { cash: number; card: number; delivery: number; deliveryOrders: Set<number> }>(
    months.map((m) => [m, { cash: 0, card: 0, delivery: 0, deliveryOrders: new Set<number>() }]),
  );
  for (const l of ds.lines) {
    if (l.channel !== "pos") continue;
    const b = pm.get(l.ymd.slice(0, 7));
    if (!b) continue;
    if (deliveryIds.has(l.orderId)) { b.delivery += l.net; b.deliveryOrders.add(l.orderId); }
    else { b.cash += l.cash; b.card += l.card; }
  }
  const posMonthlyPayments = months.map((m) => {
    const b = pm.get(m)!;
    return { month: m, cash: round2(b.cash), card: round2(b.card), delivery: round2(b.delivery), deliveryOrders: b.deliveryOrders.size, total: round2(b.cash + b.card + b.delivery) };
  });

  // Daily timeline: the selected month, otherwise the last 30 days
  const today = localYmd(new Date());
  const dayMap = new Map<string, { web: number; pos: number; profit: number }>();
  if (month) {
    const [y, m] = month.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let d = 1; d <= daysInMonth; d++) dayMap.set(`${month}-${String(d).padStart(2, "0")}`, { web: 0, pos: 0, profit: 0 });
  } else {
    for (let i = 29; i >= 0; i--) dayMap.set(addDaysYmd(today, -i), { web: 0, pos: 0, profit: 0 });
  }
  for (const l of ds.lines) {
    const b = dayMap.get(l.ymd);
    if (!b) continue;
    b[l.channel] += l.net;
    b.profit += l.profit;
  }
  const daily = Array.from(dayMap.entries()).map(([day, v]) => ({ day, web: round2(v.web), pos: round2(v.pos), profit: round2(v.profit) }));

  // Categories
  const catMap = new Map<number, { web: Agg; pos: Agg; orders: Set<string> }>();
  for (const l of ds.lines) {
    if (!inPeriod(l.ymd, month)) continue;
    if (!catMap.has(l.categoryId)) catMap.set(l.categoryId, { web: emptyAgg(), pos: emptyAgg(), orders: new Set() });
    const b = catMap.get(l.categoryId)!;
    addLineToAgg(b[l.channel], l);
    b.orders.add(`${l.channel}-${l.orderId}`);
  }
  const catInfo = new Map(ds.raw.categories.map((c) => [c.id, c] as const));
  const totalSales = totals.all.sales;
  const categories = Array.from(catMap.entries()).map(([id, b]) => {
    const c = catInfo.get(id);
    const all = emptyAgg();
    for (const k of Object.keys(all) as (keyof Agg)[]) all[k] = b.web[k] + b.pos[k];
    return {
      id,
      name: c?.name ?? "Uncategorized",
      nameAr: c?.nameAr ?? "بدون فئة",
      web: roundAgg(b.web),
      pos: roundAgg(b.pos),
      all: roundAgg(all),
      orders: b.orders.size,
      sharePct: totalSales > 0 ? round2((all.sales / totalSales) * 100) : 0,
    };
  }).sort((a, b) => b.all.sales - a.all.sales);

  // Best-selling products in the period
  const prodMap = new Map<number, { units: number; sales: number; profit: number }>();
  for (const l of ds.lines) {
    if (!inPeriod(l.ymd, month)) continue;
    const b = prodMap.get(l.productId) ?? { units: 0, sales: 0, profit: 0 };
    b.units += l.qty; b.sales += l.net; b.profit += l.profit;
    prodMap.set(l.productId, b);
  }
  const topProducts = Array.from(prodMap.entries())
    .map(([id, b]) => {
      const p = ds.productById.get(id);
      const c = p?.categoryId != null ? catInfo.get(p.categoryId) : undefined;
      return { id, name: p?.name ?? `#${id}`, image: p?.image ?? null, category: c?.name ?? "", categoryAr: c?.nameAr ?? "", units: b.units, sales: round2(b.sales), profit: round2(b.profit) };
    })
    .sort((a, b) => b.units - a.units || b.sales - a.sales)
    .slice(0, 10);

  // Delivery geography: the website's non-cancelled orders in the period, and the delivery
  // sales rung up on the POS (page / WhatsApp orders) by the area saved on their invoice.
  const regionMap = new Map<string, number>();
  const cityMap = new Map<string, number>();
  for (const o of ds.raw.webOrders) {
    if (!inPeriod(localYmd(o.createdAt), month)) continue;
    if (o.region) regionMap.set(o.region, (regionMap.get(o.region) || 0) + 1);
    if (o.city && o.city.trim()) cityMap.set(o.city.trim(), (cityMap.get(o.city.trim()) || 0) + 1);
  }
  for (const o of ds.raw.posOrders) {
    if (!isDeliverySale(o) || !inPeriod(localYmd(o.createdAt), month)) continue;
    const region = o.deliveryRegion, city = String(o.deliveryCity ?? "").trim();
    if (region) regionMap.set(region, (regionMap.get(region) || 0) + 1);
    if (city) cityMap.set(city, (cityMap.get(city) || 0) + 1);
  }
  const ordersByRegion = Array.from(regionMap.entries()).map(([region, orderCount]) => ({ region, orderCount })).sort((a, b) => b.orderCount - a.orderCount);
  const ordersByCity = Array.from(cityMap.entries()).map(([city, orderCount]) => ({ city, orderCount })).sort((a, b) => b.orderCount - a.orderCount).slice(0, 15);

  const availableMonths = Array.from(new Set(ds.lines.map((l) => l.ymd.slice(0, 7)))).sort().reverse();

  return {
    month,
    costRatio: COST_RATIO,
    availableMonths,
    totals,
    monthly,
    posMonthlyPayments,
    daily,
    categories,
    topProducts,
    ordersByRegion,
    ordersByCity,
    generatedAt: new Date().toISOString(),
  };
}

/* ──────────────────────── 2) Capital of every category ────────────────────── */

const NO_CATEGORY = { id: 0, name: "Uncategorized", nameAr: "بدون فئة", image: null };

function inventoryOf(products: ProductInfo[]) {
  let productCount = 0, inStock = 0, outOfStock = 0, units = 0, sellingValue = 0, priceSum = 0, priced = 0, capital = 0;
  for (const p of products) {
    productCount++;
    if (p.stock > 0) inStock++; else outOfStock++;
    units += p.stock;
    sellingValue += p.price * p.stock;
    capital += unitCostOf(p) * p.stock;
    if (p.price > 0) { priceSum += p.price; priced++; }
  }
  return {
    productCount,
    inStockCount: inStock,
    outOfStockCount: outOfStock,
    totalUnits: units,
    avgPrice: round2(priced > 0 ? priceSum / priced : 0),
    sellingValue: round2(sellingValue),
    capital: round2(capital),
    expectedProfit: round2(sellingValue - capital),
  };
}

/** GET /api/admin/capital: what every category holds, and every subcategory inside it. */
export function buildCapital(ds: Dataset) {
  const most = (a: { capital: number; productCount: number }, b: { capital: number; productCount: number }) => b.capital - a.capital || b.productCount - a.productCount;
  const inside = (id: number) => partsOf(ds, id).map(({ products, ...part }) => ({ ...part, ...inventoryOf(products) })).sort(most);
  const categories = ds.raw.categories.map(({ id, name, nameAr, image }) => ({ id, name, nameAr, image, ...inventoryOf(productsIn(ds, id)), inside: inside(id) })).sort(most);
  const none = productsIn(ds, 0);
  if (none.length > 0) categories.push({ ...NO_CATEGORY, ...inventoryOf(none), inside: [] });
  // `inTwo`: some products are in more than one category or subcategory, so the rows add up to more than the total.
  return { total: inventoryOf(ds.raw.products), inTwo: ds.raw.products.some((p) => p.categoryIds.length > 1 || p.subcategoryIds.length > 1), categories };
}

/* ──────────────────────────── 3) Category drill-down ──────────────────────── */

export function buildCategoryDetail(ds: Dataset, categoryId: number, month: string | null) {
  const cat = ds.raw.categories.find((c) => c.id === categoryId);
  if (!cat && categoryId !== 0) return null;
  const category = cat ?? NO_CATEGORY;

  const products = productsIn(ds, categoryId);
  // (The sale of a product that was deleted since is in no category.)
  const catLines = categoryId === 0 ? ds.lines.filter((l) => l.categoryId === 0) : linesOf(ds, products);
  const periodLines = catLines.filter((l) => inPeriod(l.ymd, month));

  const inv = inventoryOf(products);
  const totals = channelTotals(ds, month, catLines);
  // Each subcategory, with its own stock, capital and sales.
  const inside = partsOf(ds, categoryId).map(({ products: mine, ...part }) => {
    const { web, pos, all } = channelTotals(ds, month, linesOf(ds, mine));
    return { ...part, ...inventoryOf(mine), webSales: web.sales, posSales: pos.sales, soldUnits: all.units, sales: all.sales, profit: all.profit };
  }).sort((a, b) => b.capital - a.capital || b.sales - a.sales);

  // Per-product table (inventory + sales in the period)
  const sold = new Map<number, { web: Agg; pos: Agg }>();
  for (const l of periodLines) {
    if (!sold.has(l.productId)) sold.set(l.productId, { web: emptyAgg(), pos: emptyAgg() });
    addLineToAgg(sold.get(l.productId)![l.channel], l);
  }
  const productRows = products.map((p) => {
    const s = sold.get(p.id);
    const units = (s?.web.units ?? 0) + (s?.pos.units ?? 0);
    const sales = (s?.web.sales ?? 0) + (s?.pos.sales ?? 0);
    const profit = (s?.web.profit ?? 0) + (s?.pos.profit ?? 0);
    return {
      id: p.id, name: p.name, image: p.image, barcode: p.barcode,
      price: round2(p.price), stock: p.stock,
      sellingValue: round2(p.price * p.stock), capital: round2(unitCostOf(p) * p.stock),
      webUnits: s?.web.units ?? 0, posUnits: s?.pos.units ?? 0,
      webSales: round2(s?.web.sales ?? 0), posSales: round2(s?.pos.sales ?? 0),
      soldUnits: units, sales: round2(sales), profit: round2(profit),
    };
  });
  // Sold products that no longer exist in the catalogue still belong in the totals
  Array.from(sold.entries()).forEach(([pid, s]) => {
    if (ds.productById.has(pid)) return;
    const units = s.web.units + s.pos.units;
    productRows.push({
      id: pid, name: `#${pid}`, image: null, barcode: null, price: 0, stock: 0, sellingValue: 0, capital: 0,
      webUnits: s.web.units, posUnits: s.pos.units, soldUnits: units,
      webSales: round2(s.web.sales), posSales: round2(s.pos.sales),
      sales: round2(s.web.sales + s.pos.sales), profit: round2(s.web.profit + s.pos.profit),
    });
  });

  // Timelines
  const months = lastNMonths(12);
  type MonthBucket = { web: number; pos: number; profit: number; cashWeb: number; cardWeb: number; cashPos: number; cardPos: number };
  const monthMap = new Map<string, MonthBucket>();
  months.forEach((m) => monthMap.set(m, { web: 0, pos: 0, profit: 0, cashWeb: 0, cardWeb: 0, cashPos: 0, cardPos: 0 }));
  const today = localYmd(new Date());
  const days = new Map<string, { web: number; pos: number; profit: number }>();
  for (let i = 29; i >= 0; i--) days.set(addDaysYmd(today, -i), { web: 0, pos: 0, profit: 0 });
  const weekKeys: string[] = [];
  const weekMap = new Map<string, { cashWeb: number; cardWeb: number; cashPos: number; cardPos: number }>();
  const thisWeek = weekStartOf(today);
  for (let i = 11; i >= 0; i--) {
    const k = addDaysYmd(thisWeek, -7 * i);
    weekKeys.push(k);
    weekMap.set(k, { cashWeb: 0, cardWeb: 0, cashPos: 0, cardPos: 0 });
  }
  for (const l of catLines) {
    const mb = monthMap.get(l.ymd.slice(0, 7));
    if (mb) {
      mb[l.channel] += l.net;
      mb.profit += l.profit;
      if (l.channel === "web") { mb.cashWeb += l.cash; mb.cardWeb += l.card; } else { mb.cashPos += l.cash; mb.cardPos += l.card; }
    }
    const db_ = days.get(l.ymd);
    if (db_) { db_[l.channel] += l.net; db_.profit += l.profit; }
    const wb = weekMap.get(weekStartOf(l.ymd));
    if (wb) {
      if (l.channel === "web") { wb.cashWeb += l.cash; wb.cardWeb += l.card; } else { wb.cashPos += l.cash; wb.cardPos += l.card; }
    }
  }

  const bestSellers = [...productRows].filter((p) => p.soldUnits > 0).sort((a, b) => b.soldUnits - a.soldUnits || b.sales - a.sales).slice(0, 10);

  return {
    month,
    costRatio: COST_RATIO,
    availableMonths: Array.from(new Set(catLines.map((l) => l.ymd.slice(0, 7)))).sort().reverse(),
    category,
    inventory: inv,
    totals,
    inside,
    products: productRows.sort((a, b) => b.capital - a.capital || b.soldUnits - a.soldUnits),
    bestSellers,
    monthly: months.map((m) => {
      const v = monthMap.get(m)!;
      return { month: m, web: round2(v.web), pos: round2(v.pos), profit: round2(v.profit), webCash: round2(v.cashWeb), webCard: round2(v.cardWeb), posCash: round2(v.cashPos), posCard: round2(v.cardPos) };
    }),
    daily: Array.from(days.entries()).map(([day, v]) => ({ day, web: round2(v.web), pos: round2(v.pos), profit: round2(v.profit) })),
    weeklyPayment: weekKeys.map((k) => {
      const v = weekMap.get(k)!;
      return { week: k, webCash: round2(v.cashWeb), webCard: round2(v.cardWeb), posCash: round2(v.cashPos), posCard: round2(v.cardPos) };
    }),
  };
}


/* ───────────────────────────────────────────────────────────────────────────
 * Response shapes used by the admin pages (same field names the pages have
 * always read), filled with the corrected numbers from the engine above.
 * Extra fields (profit, store credit, expected profit) are additions only.
 * ─────────────────────────────────────────────────────────────────────────── */

const nz = (n: number) => Math.abs(n) > 0.004;

/** GET /api/admin/analytics */
export function buildAnalyticsResponse(ds: Dataset, month: string | null) {
  const o = buildOverview(ds, month);
  const { web, pos } = o.totals;
  return {
    websiteTotal: web.sales,
    posTotal: pos.sales,
    websiteProfit: web.profit,
    posProfit: pos.profit,
    totalProfit: round2(web.profit + pos.profit),
    storeCredit: round2(web.credit),
    websiteMonthly: o.monthly.filter((m) => m.web.orders > 0 || nz(m.web.sales)).map((m) => ({ month: m.month, revenue: m.web.sales, order_count: m.web.orders })),
    posMonthly: o.monthly.filter((m) => m.pos.orders > 0 || nz(m.pos.sales)).map((m) => ({ month: m.month, revenue: m.pos.sales, order_count: m.pos.orders })),
    // newest month first; months with no POS sales are left out
    posMonthlyPayments: o.posMonthlyPayments.filter((m) => nz(m.total) || m.deliveryOrders > 0).reverse(),
    websiteCategoryRevenue: o.categories.filter((c) => nz(c.web.sales)).map((c) => ({ category: c.name, category_ar: c.nameAr, revenue: c.web.sales })).sort((a, b) => b.revenue - a.revenue),
    posCategoryRevenue: o.categories.filter((c) => nz(c.pos.sales)).map((c) => ({ category: c.name, category_ar: c.nameAr, revenue: c.pos.sales })).sort((a, b) => b.revenue - a.revenue),
    categoryProfit: o.categories.map((c) => ({ category: c.name, profit: c.all.profit, units: c.all.units })),
    websitePaymentBreakdown: [
      { payment_type: "cash", revenue: web.cash },
      { payment_type: "card", revenue: web.card },
    ],
    posPaymentBreakdown: { cash: pos.cash, card: pos.card },
    paymentByCategory: o.categories.filter((c) => nz(c.web.cash) || nz(c.web.card)).map((c) => ({ category: c.name, category_ar: c.nameAr, cash: c.web.cash, card: c.web.card })),
    posCategoryPayment: o.categories.filter((c) => nz(c.pos.cash) || nz(c.pos.card)).map((c) => ({ category: c.name, category_ar: c.nameAr, cash: c.pos.cash, card: c.pos.card })),
    ordersByRegion: o.ordersByRegion.map((r) => ({ region: r.region, order_count: r.orderCount })),
    ordersByCity: o.ordersByCity.map((r) => ({ city: r.city, order_count: r.orderCount })),
  };
}

/** GET /api/admin/category-report/:id */
export function buildCategoryReportResponse(ds: Dataset, categoryId: number) {
  const d = buildCategoryDetail(ds, categoryId, null);
  if (!d) return null;
  const { web, pos } = d.totals;
  return {
    category: { id: d.category.id, name: d.category.name, nameAr: d.category.nameAr, image: d.category.image },
    capital: {
      productCount: d.inventory.productCount,
      inStockCount: d.inventory.inStockCount,
      outOfStockCount: d.inventory.outOfStockCount,
      totalUnits: d.inventory.totalUnits,
      avgPrice: d.inventory.avgPrice,
      sellingValue: d.inventory.sellingValue,
      paidUpCapital: d.inventory.capital,
      expectedProfit: d.inventory.expectedProfit,
    },
    website: { revenue: web.sales, units: web.units, orderCount: web.orders, cash: web.cash, card: web.card, profit: web.profit },
    pos: { revenue: pos.sales, units: pos.units, orderCount: pos.orders, cash: pos.cash, card: pos.card, profit: pos.profit },
    inside: d.inside,
    bestSellers: d.bestSellers.slice(0, 8).map((p) => ({
      id: p.id, name: p.name, image: p.image,
      webUnits: p.webUnits, webRevenue: p.webSales, posUnits: p.posUnits, posRevenue: p.posSales,
      totalUnits: p.soldUnits, totalRevenue: p.sales, profit: p.profit,
    })),
    monthly: {
      website: d.monthly.filter((m) => nz(m.web)).map((m) => ({ month: m.month, revenue: m.web })),
      pos: d.monthly.filter((m) => nz(m.pos)).map((m) => ({ month: m.month, revenue: m.pos })),
    },
    daily: {
      website: d.daily.filter((x) => nz(x.web)).map((x) => ({ day: x.day, revenue: x.web })),
      pos: d.daily.filter((x) => nz(x.pos)).map((x) => ({ day: x.day, revenue: x.pos })),
    },
    monthlyPayment: {
      websiteCash: d.monthly.filter((m) => nz(m.webCash)).map((m) => ({ period: m.month, revenue: m.webCash })),
      websiteCard: d.monthly.filter((m) => nz(m.webCard)).map((m) => ({ period: m.month, revenue: m.webCard })),
      posCash: d.monthly.filter((m) => nz(m.posCash)).map((m) => ({ period: m.month, revenue: m.posCash })),
      posCard: d.monthly.filter((m) => nz(m.posCard)).map((m) => ({ period: m.month, revenue: m.posCard })),
    },
    weeklyPayment: {
      websiteCash: d.weeklyPayment.filter((w) => nz(w.webCash)).map((w) => ({ period: w.week, revenue: w.webCash })),
      websiteCard: d.weeklyPayment.filter((w) => nz(w.webCard)).map((w) => ({ period: w.week, revenue: w.webCard })),
      posCash: d.weeklyPayment.filter((w) => nz(w.posCash)).map((w) => ({ period: w.week, revenue: w.posCash })),
      posCard: d.weeklyPayment.filter((w) => nz(w.posCard)).map((w) => ({ period: w.week, revenue: w.posCard })),
    },
  };
}

/* ──────────── shared with productSales.ts (every sale of one product) ──────────── */

/** A till invoice with its date as a date (null when it has none). */
export function posOrderRow(order: any): PosOrderRow | null {
  const createdAt = parseTs(order?.createdAt ?? order?.created_at);
  return createdAt ? { ...order, id: Number(order.id), createdAt } : null;
}

export const reportNum = num;
export const reportTs = parseTs;
