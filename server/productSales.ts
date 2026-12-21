/**
 * Every sale of one product, for the button on the POS product window (admins only).
 *
 * Lists each invoice line that holds the product — POS invoices (in the shop and delivery
 * sales rung up on the POS) and website orders — with the size, colour, pieces, what was paid
 * per piece after the invoice discount, and what came back (exchanged or returned).
 *
 * Totals follow the reports' rules: every POS invoice counts; a website order counts once it
 * is Delivered (the others are listed, marked as not delivered yet); cancelled orders are left
 * out. Pieces brought back for an exchange or returned for money are taken off.
 */
import { db } from "./db";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { posGoodsFactor, posIsExchangeInvoice, posOrderRowFrom, reportNum as num, reportTs as parseTs } from "./reports";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const vkey = (size: unknown, color: unknown) => `${String(size || "")}|${String(color || "")}`;

export interface ProductSaleRow {
  key: string;
  source: "pos" | "web";
  orderId: number;
  /** POS: the temporary number printed while offline, if any. */
  offlineNumber: string | null;
  createdAt: string;
  /** store = in the shop, delivery = sold through the page and sent out, web = the website */
  channel: "store" | "delivery" | "web";
  /** website orders: Pending / OnTheWay / Delivered … */
  status: string | null;
  /** counts in the totals: every POS invoice, a website order once it is Delivered */
  counted: boolean;
  exchangeInvoice: boolean;
  /** a delivery invoice where this piece was swapped in for another one */
  swappedIn: boolean;
  /** a delivery invoice where this piece was swapped out for another one (no pieces left on it) */
  swappedOut: boolean;
  customer: string | null;
  city: string | null;
  seller: string | null;
  /** POS: cash | card | split; website: the order's payment method as stored */
  payment: string;
  size: string | null;
  color: string | null;
  qty: number;
  unitPrice: number;
  paidUnit: number;
  exchanged: number;
  returned: number;
  kept: number;
  amount: number;
  /** When pieces of this line came back (the latest exchange or return), so a later sale of
   *  the same size can be read as the piece selling again. null when nothing came back. */
  backAt: string | null;
}

export async function buildProductSales(productId: number) {
  const [posOrders, webRes] = await Promise.all([
    storage.getPosOrders(),
    db.execute(sql`
      SELECT o.id, o.status, o.created_at, o.total_amount, o.shipping_cost, o.credit_used, o.payment_method,
             o.full_name, o.city, o.delivery_method, oi.quantity, oi.price, oi.size, oi.color,
             (SELECT COALESCE(SUM(i2.price * i2.quantity), 0) FROM order_items i2 WHERE i2.order_id = o.id) AS line_gross
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE oi.product_id = ${productId} AND o.status <> 'Cancelled'`),
  ]);

  const rows: ProductSaleRow[] = [];

  /* ── POS invoices ── */
  for (const raw of posOrders as any[]) {
    const items: any[] = Array.isArray(raw.items) ? raw.items : [];
    const swaps: any[] = Array.isArray(raw.swapHistory) ? raw.swapHistory : [];
    const hasLine = items.some((it) => Number(it?.productId ?? it?.product_id) === productId);
    const swapOuts = swaps.filter((s) => Number(s?.from?.productId) === productId);
    if (!hasLine && swapOuts.length === 0) continue;
    const o = posOrderRowFrom(raw);
    if (!o) continue;

    const factor = posGoodsFactor(o);
    const channel: ProductSaleRow["channel"] = o.channel === "delivery" ? "delivery" : "store";
    const base = {
      source: "pos" as const,
      orderId: o.id,
      offlineNumber: (raw.offlineNumber ?? raw.offline_number) || null,
      createdAt: o.createdAt.toISOString(),
      channel,
      status: null,
      counted: true,
      exchangeInvoice: posIsExchangeInvoice(o),
      customer: (raw.deliveryCustomer ?? raw.delivery_customer) || null,
      city: o.city ?? null,
      seller: (raw.sellerName ?? raw.seller_name) || null,
      payment: o.method,
    };

    // What came back off this invoice, per size + colour: pieces taken back in an exchange
    // and pieces returned for money.
    const exchangedBack = new Map<string, number>();
    const backAt = new Map<string, string>();
    const noteBack = (k: string, at: unknown) => {
      const d = parseTs(at);
      if (d && (!backAt.has(k) || d.toISOString() > backAt.get(k)!)) backAt.set(k, d.toISOString());
    };
    for (const ev of o.history) {
      for (const ri of Array.isArray(ev?.returnedItems) ? ev.returnedItems : []) {
        if (Number(ri?.productId ?? ri?.product_id) !== productId) continue;
        const k = vkey(ri.size, ri.color);
        exchangedBack.set(k, (exchangedBack.get(k) || 0) + Math.max(0, Number(ri.quantity) || 0));
        noteBack(k, ev?.exchangedAt);
      }
    }
    const returnedBack = new Map<string, number>();
    for (const ev of Array.isArray(raw.returnHistory) ? raw.returnHistory : []) {
      for (const ri of Array.isArray(ev?.items) ? ev.items : []) {
        if (Number(ri?.productId ?? ri?.product_id) !== productId) continue;
        const k = vkey(ri.size, ri.color);
        returnedBack.set(k, (returnedBack.get(k) || 0) + Math.max(0, Number(ri.quantity) || 0));
        noteBack(k, ev?.returnedAt);
      }
    }
    const swappedInKeys = new Set<string>();
    for (const s of swaps) {
      const tos = Array.isArray(s?.toItems) && s.toItems.length ? s.toItems : s?.to ? [s.to] : [];
      for (const t of tos) if (Number(t?.productId) === productId) swappedInKeys.add(vkey(t.size, t.color));
    }

    o.items.forEach((it, idx) => {
      if (it.productId !== productId) return;
      const qty = it.qty || 1;
      const k = vkey(it.size, it.color);
      const ex = Math.min(qty, exchangedBack.get(k) || 0);
      if (ex > 0) exchangedBack.set(k, (exchangedBack.get(k) || 0) - ex);
      const ret = Math.min(qty - ex, returnedBack.get(k) || 0);
      if (ret > 0) returnedBack.set(k, (returnedBack.get(k) || 0) - ret);
      const kept = qty - ex - ret;
      const paidUnit = it.price * factor;
      rows.push({
        ...base,
        key: `pos-${o.id}-${idx}`,
        swappedIn: swappedInKeys.has(k),
        swappedOut: false,
        size: it.size || null,
        color: it.color || null,
        qty,
        unitPrice: r2(it.price),
        paidUnit: r2(paidUnit),
        exchanged: ex,
        returned: ret,
        kept,
        amount: r2(paidUnit * kept),
        backAt: ex + ret > 0 ? backAt.get(k) ?? o.createdAt.toISOString() : null,
      });
    });

    swapOuts.forEach((s, i) => {
      const qty = Math.max(1, Number(s.quantity) || 1);
      rows.push({
        ...base,
        key: `pos-${o.id}-swap-${i}`,
        createdAt: parseTs(s.swappedAt)?.toISOString() ?? base.createdAt,
        counted: false,
        swappedIn: false,
        swappedOut: true,
        size: s.from?.size || null,
        color: s.from?.color || null,
        qty,
        unitPrice: r2(num(s.from?.price)),
        paidUnit: 0,
        exchanged: 0,
        returned: 0,
        kept: 0,
        amount: 0,
        backAt: parseTs(s.swappedAt)?.toISOString() ?? base.createdAt,
      });
    });
  }

  /* ── website orders ── */
  (webRes.rows as any[]).forEach((r, idx) => {
    const createdAt = parseTs(r.created_at);
    if (!createdAt) return;
    const status = String(r.status ?? "");
    const total = num(r.total_amount), shipping = num(r.shipping_cost), credit = num(r.credit_used);
    const lineGross = num(r.line_gross);
    const factor = lineGross > 0 ? Math.max(0, total - shipping + credit) / lineGross : 0;
    const qty = Math.max(0, Number(r.quantity) || 0);
    const price = num(r.price);
    const counted = status === "Delivered";
    rows.push({
      key: `web-${r.id}-${idx}`,
      source: "web",
      orderId: Number(r.id),
      offlineNumber: null,
      createdAt: createdAt.toISOString(),
      channel: "web",
      status,
      counted,
      exchangeInvoice: false,
      swappedIn: false,
      swappedOut: false,
      customer: r.full_name || null,
      city: r.delivery_method === "pickup" ? null : r.city || null,
      seller: null,
      payment: String(r.payment_method ?? ""),
      size: r.size || null,
      color: r.color || null,
      qty,
      unitPrice: r2(price),
      paidUnit: r2(price * factor),
      exchanged: 0,
      returned: 0,
      kept: qty,
      amount: r2(price * factor * qty),
      backAt: null,
    });
  });

  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  /* ── totals ── */
  const counted = rows.filter((r) => r.counted);
  const channelTotals = (c: ProductSaleRow["channel"]) => {
    const list = counted.filter((r) => r.channel === c);
    return { pieces: list.reduce((s, r) => s + r.kept, 0), amount: r2(list.reduce((s, r) => s + r.amount, 0)) };
  };
  const bySize = new Map<string, number>();
  for (const r of counted) {
    if (r.kept <= 0) continue;
    const k = r.size || "";
    bySize.set(k, (bySize.get(k) || 0) + r.kept);
  }
  const invoices = new Set(counted.filter((r) => r.kept > 0).map((r) => `${r.source}-${r.orderId}`));
  const pending = rows.filter((r) => r.source === "web" && !r.counted);

  return {
    productId,
    rows,
    summary: {
      pieces: counted.reduce((s, r) => s + r.kept, 0),
      amount: r2(counted.reduce((s, r) => s + r.amount, 0)),
      invoices: invoices.size,
      exchanged: counted.reduce((s, r) => s + r.exchanged, 0),
      returned: counted.reduce((s, r) => s + r.returned, 0),
      pendingPieces: pending.reduce((s, r) => s + r.qty, 0),
      pendingOrders: new Set(pending.map((r) => r.orderId)).size,
      store: channelTotals("store"),
      delivery: channelTotals("delivery"),
      web: channelTotals("web"),
      bySize: Array.from(bySize, ([size, pieces]) => ({ size, pieces })).sort((a, b) =>
        a.size.localeCompare(b.size, undefined, { numeric: true }),
      ),
      firstSale: counted.length ? counted[counted.length - 1].createdAt : null,
      lastSale: counted.length ? counted[0].createdAt : null,
    },
  };
}
