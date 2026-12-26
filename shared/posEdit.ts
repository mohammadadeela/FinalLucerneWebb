/* An invoice put right after the sale.

   What was rung up is not what was sold: the wrong size, a piece too many, another price, cash instead of
   card. The admin corrects the invoice itself, and from then on it reads as if it had been rung up right
   the first time, on the day it was made. Nobody brought anything back, so this is no exchange and no
   return, and no money moves today. What it was before stays noted on it.

   These are the rules, with no database in them: the till's window, the server and the checks
   (script/test-pos-edit.ts) all go by the same ones. What an invoice is worth is in posMath.ts, the stock
   in posReturn.ts. */

import { invoiceDiscount, invoiceLines, invoicePaid, invoiceTotal, isDeliverySale, isPosCancelled, posMethod, type PosLine } from "./posMath";
import { hasExchangeInvoice, invoiceEdits, putBack, takeOut, type StockSheet } from "./posReturn";
import type { SwapProduct } from "./posSwap";

export type PaymentMethod = "cash" | "card" | "split";

/** One line of the invoice as it should be. */
export type EditItem = {
  /** Its place on the invoice; left out for a piece that was not on it. Another product there is the one that was sold: the wrong one was rung up. */
  index?: number;
  productId: number;
  size?: string | null;
  color?: string | null;
  quantity: number;
  /** One piece, before the invoice's discount. */
  price: number | string;
  /** A size the shop has none of, sold all the same (as on the till). */
  newSize?: boolean;
};

/** The whole invoice as it should be: a line that is not in `items` was not sold. */
export type EditRequest = {
  items: EditItem[];
  discount: number | string;
  method: PaymentMethod;
  /** Paid in two parts: how much of it was cash. The rest was by card. */
  cash?: number | string;
  delivery: boolean;
  note: string;
};

export type EditedPiece = { productId: number; name?: string; size?: string; color?: string; price: string; quantity: number };
export type EditedPayment = { method: PaymentMethod; cash: string; card: string };
/** One correction, as it is kept on the invoice: only what changed is in it. */
export type InvoiceEdit = {
  at: string;
  byUserId?: number;
  byName?: string;
  byRole?: string;
  /** `from` alone: it was taken off. `to` alone: it was added. Both: it was put right. */
  pieces: { from?: EditedPiece; to?: EditedPiece }[];
  totalBefore: string;
  totalAfter: string;
  discount?: { from: string; to: string };
  payment?: { from: EditedPayment; to: EditedPayment };
  delivery?: { from: boolean; to: boolean };
  note?: { from: string; to: string };
};

const text = (v: unknown) => String(v ?? "");
const cents = (v: unknown) => Math.round((parseFloat(text(v)) || 0) * 100);
const money = (c: number) => (c / 100).toFixed(2);
const sayPiece = (name: unknown, size: string, color: string) => [name, size, color].filter(Boolean).join(" · ");

/**
 * Whether it can be put right here. Not when all of it came back, and not an invoice of the old kinds,
 * where a second invoice or a list beside the lines goes by what the lines were.
 */
export const canEditInvoice = (order: any): boolean =>
  !isPosCancelled(order) && !hasExchangeInvoice(order) && invoiceLines(order).every((l) => l.out === l.quantity);

const pieceOf = (item: any): EditedPiece => ({
  productId: Number(item.productId ?? item.product_id) || 0,
  ...(item.name ? { name: text(item.name) } : {}),
  ...(item.size ? { size: text(item.size) } : {}),
  ...(item.color ? { color: text(item.color) } : {}),
  price: money(cents(item.price)),
  quantity: Number(item.quantity ?? 1),
});

/**
 * Works out the corrected invoice and moves the difference in stock on the products' sheets (`product`
 * gives one by its number, nothing when it is no longer in the shop). Pieces go back first, so the size
 * that was rung up by mistake is there for the line that takes it.
 *
 * Throws EDIT_CANCELLED, EDIT_LINKED, EDIT_EMPTY, EDIT_CHANGED, EDIT_NOTHING, EDIT_BAD_QUANTITY,
 * EDIT_BAD_PRICE, EDIT_BAD_DISCOUNT, EDIT_BAD_PAYMENT, EDIT_PRODUCT_NOT_FOUND, EDIT_COLOR_REQUIRED,
 * EDIT_SIZE_REQUIRED and STOCK_ERROR:<available>|<piece>.
 */
export function planEdit(
  order: any,
  wanted: EditRequest,
  product: (id: number) => SwapProduct | undefined,
  by: { at: string; id?: number; name?: string; role?: string },
): { set: Record<string, unknown>; event: InvoiceEdit } {
  if (isPosCancelled(order)) throw new Error("EDIT_CANCELLED");
  if (!canEditInvoice(order)) throw new Error("EDIT_LINKED");
  if (wanted.items.length === 0) throw new Error("EDIT_EMPTY");
  const lines = invoiceLines(order);

  type Row = { was?: PosLine; productId: number; size: string; color: string; quantity: number; price: number; newSize: boolean };
  const kept = new Set<number>();
  const rows = wanted.items.map((want): Row => {
    const productId = Number(want.productId), size = text(want.size), color = text(want.color);
    const quantity = Number(want.quantity), price = cents(want.price);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw new Error("EDIT_BAD_QUANTITY");
    if (price < 0 || price > 100_000_00 || !Number.isFinite(parseFloat(text(want.price)))) throw new Error("EDIT_BAD_PRICE");
    const was = want.index == null ? undefined : lines[want.index];
    if (want.index != null) {
      if (!was || kept.has(want.index)) throw new Error("EDIT_CHANGED");
      kept.add(want.index);
    }
    // The same pair as before stays as it is, even when the shop no longer has that product, colour or size.
    if (was && was.productId === productId && was.size === size && was.color === color) return { was, productId, size, color, quantity, price, newSize: !!was.line?.newSize };
    const target = product(productId);
    if (!target) throw new Error("EDIT_PRODUCT_NOT_FOUND");
    const { colorVariants, sizes, sizeInventory } = target.sheet;
    const cv = colorVariants.find((v) => v?.name === color);
    if (colorVariants.length > 0 && !cv) throw new Error("EDIT_COLOR_REQUIRED");
    const known = cv ? [...(cv.sizes || []), ...Object.keys(cv.sizeInventory || {})] : [...sizes, ...Object.keys(sizeInventory)];
    if (known.length > 0 && (!size || (!known.includes(size) && !want.newSize))) throw new Error("EDIT_SIZE_REQUIRED");
    return { was, productId, size, color, quantity, price, newSize: !!want.newSize && !!size };
  });

  // Stock: only what is different moves. A size the shop had none of was sold without being counted, so
  // taking it off the invoice puts nothing on the shelf.
  type Move = { productId: number; size: string; color: string; counted: number; uncounted: number };
  const moves = new Map<string, Move>();
  const move = (row: { productId: number; size: string; color: string }, quantity: number, newSize: boolean) => {
    const key = `${row.productId}|${row.size}|${row.color}`;
    const m = moves.get(key) ?? { productId: row.productId, size: row.size, color: row.color, counted: 0, uncounted: 0 };
    if (newSize) m.uncounted += quantity;
    else m.counted += quantity;
    moves.set(key, m);
  };
  for (const l of lines) move(l, -l.quantity, !!l.line?.newSize);
  for (const r of rows) move(r, r.quantity, r.newSize);
  const all = Array.from(moves.values());
  for (const m of all) {
    const sheet = product(m.productId)?.sheet;
    if (m.counted < 0 && sheet) putBack(sheet, { size: m.size, color: m.color, quantity: -m.counted });
  }
  for (const m of all) {
    if (m.counted <= 0 && m.uncounted <= 0) continue;
    const target = product(m.productId);
    if (!target) throw new Error("EDIT_PRODUCT_NOT_FOUND");
    const piece = { size: m.size, color: m.color };
    if (m.counted > 0) {
      const there = takeOut(target.sheet, { ...piece, quantity: m.counted });
      if (there < m.counted) throw new Error(`STOCK_ERROR:${Math.max(0, there)}|${sayPiece(target.name, m.size, m.color)}`);
    }
    if (m.uncounted > 0) {
      putBack(target.sheet, { ...piece, quantity: 0 }); // the size is listed on the product from now on
      const there = takeOut(target.sheet, { ...piece, quantity: Number.MAX_SAFE_INTEGER });
      if (there > 0) takeOut(target.sheet, { ...piece, quantity: Math.min(there, m.uncounted) });
    }
  }

  // The lines as they should be. The same piece at the same price is one line, as on the till.
  const items: any[] = [];
  const pieces: InvoiceEdit["pieces"] = lines.filter((l) => !kept.has(l.index)).map((l) => ({ from: pieceOf({ ...l.line, quantity: l.quantity }) }));
  for (const r of rows) {
    const same = r.was?.productId === r.productId;
    const { size: _size, color: _color, newSize: _newSize, ...rest } = same ? r.was!.line : { productId: r.productId, name: product(r.productId)!.name, barcode: product(r.productId)!.barcode || null };
    const item = {
      ...rest,
      quantity: r.quantity,
      price: money(r.price),
      ...(r.size ? { size: r.size } : {}),
      ...(r.color ? { color: r.color } : {}),
      ...(r.newSize ? { newSize: true } : {}),
    };
    if (!r.was) pieces.push({ to: pieceOf(item) });
    else if (!same || r.was.size !== r.size || r.was.color !== r.color || r.was.quantity !== r.quantity || cents(r.was.price) !== r.price) pieces.push({ from: pieceOf({ ...r.was.line, quantity: r.was.quantity }), to: pieceOf(item) });
    const twin = items.find((it) => Number(it.productId ?? it.product_id) === r.productId && text(it.size) === r.size && text(it.color) === r.color && cents(it.price) === r.price && !!it.newSize === r.newSize);
    if (twin) twin.quantity += r.quantity;
    else items.push(item);
  }

  const subtotal = rows.reduce((sum, r) => sum + r.price * r.quantity, 0), off = cents(wanted.discount);
  if (off < 0 || off > subtotal) throw new Error("EDIT_BAD_DISCOUNT");
  const total = subtotal - off;
  const cash = wanted.method === "cash" ? total : wanted.method === "card" ? 0 : cents(wanted.cash);
  // Two parts, one of them nothing: it was paid one way.
  const method: PaymentMethod = wanted.method !== "split" ? wanted.method : cash === total ? "cash" : cash === 0 ? "card" : "split";

  const paid = invoicePaid(order), totalBefore = cents(invoiceTotal(order)), offBefore = cents(invoiceDiscount(order));
  const cashBefore = cents(paid.cash), cardBefore = totalBefore - cashBefore;
  // A part below zero is only right where it was so already: cash given back in a swap of what the card had paid.
  if ((cash < 0 && cashBefore >= 0) || (total - cash < 0 && cardBefore >= 0)) throw new Error("EDIT_BAD_PAYMENT");
  const payment: { from: EditedPayment; to: EditedPayment } = {
    from: { method: posMethod(order), cash: money(cashBefore), card: money(cardBefore) },
    to: { method, cash: money(cash), card: money(total - cash) },
  };
  const paidOtherwise = payment.from.method !== method || (method === "split" && (cashBefore !== cash || cardBefore !== total - cash));
  const sentOut = isDeliverySale(order), noteBefore = text(order?.note).trim(), note = text(wanted.note).trim();
  if (pieces.length === 0 && off === offBefore && total === totalBefore && !paidOtherwise && sentOut === wanted.delivery && note === noteBefore) throw new Error("EDIT_NOTHING");

  const event: InvoiceEdit = {
    at: by.at,
    byUserId: by.id,
    byName: by.name,
    byRole: by.role,
    pieces,
    totalBefore: money(totalBefore),
    totalAfter: money(total),
    ...(off !== offBefore ? { discount: { from: money(offBefore), to: money(off) } } : {}),
    ...(paidOtherwise ? { payment } : {}),
    ...(sentOut !== wanted.delivery ? { delivery: { from: sentOut, to: wanted.delivery } } : {}),
    ...(note !== noteBefore ? { note: { from: noteBefore, to: note } } : {}),
  };
  return {
    event,
    set: {
      items,
      totalAmount: money(total),
      subtotalAmount: money(subtotal),
      discountAmount: off > 0 ? money(off) : null,
      // (What she handed over in cash, and her change, are kept while neither the total nor the way it was paid changed.)
      ...(paidOtherwise || total !== totalBefore ? { paymentMethod: method, cashAmount: money(cash), cardAmount: money(total - cash) } : {}),
      ...(sentOut !== wanted.delivery ? { saleChannel: wanted.delivery ? "delivery" : "store" } : {}),
      // Sold in the shop after all: it went to no address.
      ...(sentOut && !wanted.delivery ? Object.fromEntries(["deliveryRegion", "deliveryCity", "deliveryCustomer", "deliveryPhone"].filter((key) => key in order).map((key) => [key, null])) : {}),
      ...(note !== noteBefore ? { note: note || null } : {}),
      editHistory: [...invoiceEdits(order), event],
    },
  };
}
