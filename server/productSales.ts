/**
 * Every sale of one product, for the button on the POS product window (admins only).
 *
 * Lists each invoice line that holds the product — POS invoices (in the shop and delivery
 * sales rung up on the POS) and website orders — with the size, colour, pieces, what was paid
 * per piece after the invoice discount, and what came back (exchanged or returned).
 *
 * Totals follow the reports' rules: every POS invoice counts; a website order counts once it
 * is Delivered (the others are listed, marked as not delivered yet); cancelled orders are left
 * out. Pieces brought back for an exchange or returned for money are taken off, and an invoice
 * that came back is listed, marked, and counts nowhere. A piece the website sent out in an
 * exchange takes the place, and the price, of the one it was sent for.
 */
import { db } from "./db";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { isDeliverySale, posMethod, posSale } from "@shared/posMath";
import { standingReturns } from "@shared/posReturn";
import { posOrderRow, reportNum as num, reportTs as parseTs } from "./reports";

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
  /** pieces that came back and left the invoice: a delivery nobody took, or a return at the shop */
  cameBack: boolean;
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
             o.full_name, o.city, o.delivery_method, o.discount_code, o.notes, oi.quantity, oi.price, oi.size, oi.color,
             (SELECT COALESCE(SUM(i2.price * i2.quantity), 0) FROM order_items i2 WHERE i2.order_id = o.id) AS line_gross
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE oi.product_id = ${productId} AND o.status <> 'Cancelled'`),
  ]);

  const rows: ProductSaleRow[] = [];

  /* ── POS invoices ── */
  const byId = new Map((posOrders as any[]).map((o) => [Number(o.id), o] as const));
  for (const raw of posOrders as any[]) {
    const items: any[] = Array.isArray(raw.items) ? raw.items : [];
    const swaps: any[] = Array.isArray(raw.swapHistory) ? raw.swapHistory : [];
    const hasLine = items.some((it) => Number(it?.productId ?? it?.product_id) === productId);
    const swapOuts = swaps.filter((s) => Number(s?.from?.productId) === productId);
    // Pieces that came back while the rest of the invoice stayed with the customer: they are no longer on it.
    const cameBack = standingReturns(raw).filter((r) => !r.whole).flatMap((r) => r.items.filter((it) => it.productId === productId).map((it) => ({ ...it, at: r.at })));
    if (!hasLine && swapOuts.length === 0 && cameBack.length === 0) continue;
    const o = posOrderRow(raw);
    if (!o) continue;

    const sale = posSale(raw, (id) => byId.get(id));
    const base = {
      source: "pos" as const,
      orderId: o.id,
      offlineNumber: (raw.offlineNumber ?? raw.offline_number) || null,
      createdAt: o.createdAt.toISOString(),
      channel: (isDeliverySale(raw) ? "delivery" : "store") as ProductSaleRow["channel"],
      status: null,
      counted: true,
      exchangeInvoice: sale.exchangeInvoice,
      customer: (raw.deliveryCustomer ?? raw.delivery_customer) || null,
      city: (raw.deliveryCity ?? raw.delivery_city) || null,
      seller: (raw.sellerName ?? raw.seller_name) || null,
      payment: posMethod(raw),
    };

    // When pieces of a size and colour last came back (in an old exchange, or for their money).
    const backAt = new Map<string, string>();
    const noteBack = (items: unknown, at: unknown) => {
      const d = parseTs(at);
      if (!d) return;
      for (const it of Array.isArray(items) ? items : []) {
        const k = vkey(it?.size, it?.color);
        if (Number(it?.productId ?? it?.product_id) === productId && (!backAt.has(k) || d.toISOString() > backAt.get(k)!)) backAt.set(k, d.toISOString());
      }
    };
    for (const ev of Array.isArray(raw.exchangeHistory) ? raw.exchangeHistory : []) noteBack(ev?.returnedItems, ev?.exchangedAt);
    for (const ev of Array.isArray(raw.returnHistory) ? raw.returnHistory : []) noteBack(ev?.items, ev?.returnedAt);
    const swappedInKeys = new Set<string>();
    for (const s of swaps) {
      const tos = Array.isArray(s?.toItems) && s.toItems.length ? s.toItems : s?.to ? [s.to] : [];
      for (const t of tos) if (Number(t?.productId) === productId) swappedInKeys.add(vkey(t.size, t.color));
    }

    /** Pieces that went out and came back. */
    const notSold = (key: string, it: { price: unknown; size?: string; color?: string }, qty: number, at: unknown): ProductSaleRow => ({
      ...base,
      key,
      counted: false,
      swappedIn: false,
      swappedOut: false,
      cameBack: true,
      size: it.size || null,
      color: it.color || null,
      qty,
      unitPrice: r2(num(it.price)),
      paidUnit: 0,
      exchanged: 0,
      returned: qty,
      kept: 0,
      amount: 0,
      backAt: parseTs(at)?.toISOString() ?? base.createdAt,
    });
    cameBack.forEach((it, i) => rows.push(notSold(`pos-${o.id}-back-${i}`, it, it.quantity, it.at)));

    for (const l of sale.lines) {
      if (l.productId !== productId) continue;
      if (sale.cancelled) {
        rows.push(notSold(`pos-${o.id}-${l.index}`, l, l.quantity, raw.cancelledAt ?? raw.cancelled_at));
        continue;
      }
      const k = vkey(l.size, l.color);
      rows.push({
        ...base,
        key: `pos-${o.id}-${l.index}`,
        swappedIn: swappedInKeys.has(k),
        swappedOut: false,
        cameBack: false,
        size: l.size || null,
        color: l.color || null,
        qty: l.quantity,
        unitPrice: r2(l.price),
        paidUnit: r2(l.paid),
        exchanged: l.exchanged,
        returned: l.returned,
        kept: l.out,
        amount: r2(l.net),
        backAt: l.exchanged + l.returned > 0 ? backAt.get(k) ?? base.createdAt : null,
      });
    }

    swapOuts.forEach((s, i) => {
      const qty = Math.max(1, Number(s.quantity) || 1);
      rows.push({
        ...base,
        key: `pos-${o.id}-swap-${i}`,
        createdAt: parseTs(s.swappedAt)?.toISOString() ?? base.createdAt,
        counted: false,
        swappedIn: false,
        swappedOut: true,
        cameBack: false,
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
  const exchanges: { row: ProductSaleRow; forOrder: number }[] = [];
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
    const exchange = r.discount_code === "EXCHANGE";
    const forOrder = exchange ? Number(String(r.notes ?? "").match(/#0*(\d+)/)?.[1]) || 0 : 0;
    const row: ProductSaleRow = {
      key: `web-${r.id}-${idx}`,
      source: "web",
      orderId: Number(r.id),
      offlineNumber: null,
      createdAt: createdAt.toISOString(),
      channel: "web",
      status,
      counted,
      exchangeInvoice: exchange,
      swappedIn: false,
      swappedOut: false,
      cameBack: false,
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
    };
    rows.push(row);
    if (exchange) exchanges.push({ row, forOrder });
  });
  // Sent out in an exchange: once it is delivered, the piece it was sent for is no longer the sold one.
  for (const { row, forOrder } of exchanges) {
    const first = rows.find((r) => r.source === "web" && r.orderId === forOrder && !r.exchangeInvoice && r.counted && r.kept >= row.qty);
    row.paidUnit = first?.paidUnit ?? 0;
    row.amount = r2(row.paidUnit * row.qty);
    if (!row.counted || !first) continue;
    first.kept -= row.qty;
    first.exchanged += row.qty;
    first.amount = r2(first.paidUnit * first.kept);
    first.backAt = row.createdAt;
  }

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
      returned: rows.reduce((s, r) => s + r.returned, 0),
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
