/* Pieces of an invoice that come back.

   - A delivery the customer didn't take: its pieces left with the courier and its money comes later.
     The order is cancelled, or only the pieces that came back leave it when she kept a part.
   - Pieces brought back to the shop: their money is handed back and they leave the invoice.

   Either way the pieces go into stock again and are not sold any more: they count in no sale, profit,
   month or best seller. An invoice that came back whole stays in the list, marked, with its lines and
   its total still to be read. The last return can be undone.

   These are the rules, with no database in them: the till's window, the server and the checks
   (script/test-pos-return.ts) all go by the same ones. What an invoice is worth is in posMath.ts. */

import { amount as number, invoiceDiscount, invoiceLines, invoiceTotal, isExchangeInvoice, isPosCancelled, posMethod, posSale, variantOf, invoicePaid } from "./posMath";
export { invoiceLines, isDeliverySale, isPosCancelled } from "./posMath";

/** Pieces of one line that came back. */
export type ReturnedPiece = {
  productId: number;
  name?: string;
  barcode?: string | null;
  size?: string;
  color?: string;
  price: string;
  quantity: number;
  /** How many of them went back into stock (none when that colour or product is no longer in the shop). */
  stocked: number;
};

/** One time pieces came back, kept on their invoice. The last one that stands can be undone. */
export type PieceReturn = {
  at: string;
  /** Everything that was still with the customer came back: the invoice is cancelled. */
  whole: boolean;
  items: ReturnedPiece[];
  /** What the invoice is worth less: the money that goes back to the customer. */
  amount: string;
  /** The part of it that was paid by card (the rest was cash). */
  card?: string;
  /** The part of the invoice's discount that left with the pieces. */
  discount?: string;
  byUserId?: number;
  byName?: string;
  byRole?: string;
  undoneAt?: string;
  undoneBy?: string;
};

type Line = { productId?: unknown; product_id?: unknown; size?: unknown; color?: unknown; quantity?: unknown; price?: unknown; [key: string]: unknown };
export type ReturnRequest = { index: number; quantity: number };

const text = (v: unknown) => String(v ?? "");
const whole = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const cents = (v: unknown) => Math.round(number(v) * 100);
const money = (c: number) => (Math.max(0, c) / 100).toFixed(2);
const productIdOf = (line: Line) => Number(line?.productId ?? line?.product_id) || 0;
const list = <T = any,>(...candidates: unknown[]): T[] => (candidates.find((c) => Array.isArray(c)) as T[]) ?? [];

/* Invoices come from the database with either style of key, so both are read. */
export const pieceReturnsOf = (order: any): PieceReturn[] => list<PieceReturn>(order?.pieceReturns, order?.piece_returns);
/** The returns that stand, oldest first. */
export const standingReturns = (order: any): PieceReturn[] => pieceReturnsOf(order).filter((r) => !r.undoneAt);

/** The corrections made on the invoice after the sale, oldest first (see posEdit.ts). */
export const invoiceEdits = (order: any): any[] => list(order?.editHistory, order?.edit_history);

/** Goes up by one with every swap, return, undo and correction on the invoice, so a screen that is behind
    (or a button pressed twice) is told so and nothing is taken in twice. */
export function invoiceRevision(order: any): number {
  const all = pieceReturnsOf(order);
  return list(order?.swapHistory, order?.swap_history).length + all.length + all.filter((r) => r.undoneAt).length + invoiceEdits(order).length;
}

/** An exchange made the old way, with a second invoice for the new pieces: the two belong together. */
export const hasExchangeInvoice = (order: any): boolean => list(order?.exchangeHistory, order?.exchange_history).length > 0 || isExchangeInvoice(order);

/** Cash or card: how money was given back (or taken) on an invoice that had been paid another way. */
export type PaidBy = "cash" | "card";
const signed = (c: number) => (c / 100).toFixed(2);

/**
 * What the invoice's total and its cash and card amounts become when it moves by `by` (in agorot).
 * `paidBy`: the way the money moved. Without it the money moves the way the invoice was paid. Cash
 * given back on an invoice paid by card leaves the card as it was and the cash below zero: that is
 * what the machine and the drawer have.
 */
export function movedTotals(order: any, by: number, paidBy?: PaidBy): Record<string, string> {
  const total = Math.max(0, cents(invoiceTotal(order)) + by);
  const set: Record<string, string> = { totalAmount: money(total) };
  const method = posMethod(order);
  if (paidBy && (method === "split" || paidBy !== method)) {
    const before = invoicePaid(order);
    const card = Math.max(0, cents(before.card) + (paidBy === "card" ? by : 0)), cash = total - card;
    set.paymentMethod = card === 0 ? "cash" : cash === 0 ? "card" : "split";
    set.cashAmount = signed(cash);
    set.cardAmount = signed(card);
    return set;
  }
  const cashNow = order?.cashAmount ?? order?.cash_amount, cardNow = order?.cardAmount ?? order?.card_amount;
  // The reports read the cash and card amounts, so they always add up to the total.
  if (method === "card") {
    if (cardNow != null) set.cardAmount = money(total);
  } else if (method === "split") {
    const cash = Math.min(total, Math.max(0, cents(cashNow) + by));
    set.cashAmount = money(cash);
    set.cardAmount = money(total - cash);
  } else if (cashNow != null) {
    set.cashAmount = money(total);
  }
  return set;
}

export type ReturnPlan = {
  whole: boolean;
  /** Pieces to put into stock (`stocked` is filled in when they are). */
  items: ReturnedPiece[];
  pieces: number;
  /** What goes back to the customer, and how much of it she had paid by card. */
  amount: string;
  card: string;
  discount: string;
  /** What the invoice is worth afterwards; nothing when it is cancelled. */
  remaining: string;
  /** The fields to write on the invoice (none when it is cancelled: it keeps its lines and its total). */
  set: Record<string, unknown>;
};

/**
 * Works out what happens when these pieces come back (`wanted` left out: everything that is out).
 * `paidBy`: how the money goes back, when it is not the way it was paid.
 * Throws RETURN_CANCELLED, RETURN_EXCHANGED, RETURN_BAD_QUANTITY or RETURN_NOTHING.
 */
export function planReturn(order: any, wanted?: ReturnRequest[], paidBy?: PaidBy): ReturnPlan {
  if (isPosCancelled(order)) throw new Error("RETURN_CANCELLED");
  if (hasExchangeInvoice(order)) throw new Error("RETURN_EXCHANGED");

  const lines = invoiceLines(order);
  const asked = new Map<number, number>();
  if (wanted) {
    for (const w of wanted) {
      const line = lines[w.index];
      const quantity = Number(w.quantity);
      if (!line || !Number.isInteger(quantity) || quantity < 0) throw new Error("RETURN_BAD_QUANTITY");
      asked.set(w.index, (asked.get(w.index) || 0) + quantity);
      if (asked.get(w.index)! > line.out) throw new Error("RETURN_BAD_QUANTITY");
    }
  } else {
    for (const l of lines) asked.set(l.index, l.out);
  }

  const items = lines
    .filter((l) => (asked.get(l.index) || 0) > 0)
    .map(({ index, line }): ReturnedPiece => ({
      productId: productIdOf(line),
      ...(line.name ? { name: text(line.name) } : {}),
      ...(line.barcode ? { barcode: text(line.barcode) } : {}),
      ...(line.size ? { size: text(line.size) } : {}),
      ...(line.color ? { color: text(line.color) } : {}),
      price: money(cents(line.price)),
      quantity: asked.get(index)!,
      stocked: 0,
    }));
  const pieces = items.reduce((sum, it) => sum + it.quantity, 0);
  const everything = lines.every((l) => (asked.get(l.index) || 0) === l.out);
  const total = cents(invoiceTotal(order));
  if (everything) {
    // What is left with the customer is all that goes back (pieces taken in before were paid back then).
    const left = posSale(order);
    return { whole: true, items, pieces, amount: money(cents(left.net)), card: money(cents(paidBy ? (paidBy === "card" ? left.net : 0) : left.card)), discount: "0.00", remaining: "0.00", set: {} };
  }
  if (pieces === 0) throw new Error("RETURN_NOTHING");

  // She pays for what she kept: each piece leaves with its own share of the invoice's discount.
  const lineSum = lines.reduce((sum, l) => sum + cents(l.price) * l.quantity, 0);
  const backSum = lines.reduce((sum, l) => sum + cents(l.price) * (asked.get(l.index) || 0), 0);
  const off = cents(invoiceDiscount(order));
  const offBack = lineSum > 0 ? Math.round((off * backSum) / lineSum) : 0;
  const amount = Math.min(total, Math.max(0, backSum - offBack));
  const moved = movedTotals(order, -amount, paidBy);
  const cardBefore = posMethod(order) === "cash" ? 0 : cents(order?.cardAmount ?? order?.card_amount);
  const subtotal = order?.subtotalAmount ?? order?.subtotal_amount;
  return {
    whole: false,
    items,
    pieces,
    amount: money(amount),
    card: money(paidBy ? (paidBy === "card" ? amount : 0) : posMethod(order) === "card" ? amount : moved.cardAmount != null ? cardBefore - cents(moved.cardAmount) : 0),
    discount: money(offBack),
    remaining: money(total - amount),
    set: {
      ...moved,
      items: lines
        .filter((l) => l.quantity - (asked.get(l.index) || 0) > 0)
        .map((l) => ({ ...l.line, quantity: l.quantity - (asked.get(l.index) || 0) })),
      ...(subtotal != null ? { subtotalAmount: money(cents(subtotal) - backSum) } : {}),
      discountAmount: off - offBack > 0 ? money(off - offBack) : null,
    },
  };
}

/** Undoes the last return that stands. `position` is its place in the invoice's list of returns. Throws RETURN_NONE. */
export function planReturnUndo(order: any): { position: number; event: PieceReturn; set: Record<string, unknown> } {
  const all = pieceReturnsOf(order);
  let position = all.length - 1;
  while (position >= 0 && all[position].undoneAt) position--;
  const event = all[position];
  if (!event || event.whole !== isPosCancelled(order)) throw new Error("RETURN_NONE");
  if (event.whole) return { position, event, set: { cancelledAt: null } };

  // The pieces take their places on the invoice again, on their own line when it is still there.
  const items = list<Line>(order?.items).map((line) => ({ ...line }));
  let sum = 0;
  for (const { stocked: _stocked, ...piece } of event.items) {
    sum += cents(piece.price) * piece.quantity;
    const line = items.find((it) => variantOf(it) === variantOf(piece) && cents(it.price) === cents(piece.price));
    if (line) line.quantity = whole(line.quantity) + piece.quantity;
    else items.push({ ...piece, barcode: piece.barcode ?? null });
  }
  const subtotal = order?.subtotalAmount ?? order?.subtotal_amount;
  const off = cents(invoiceDiscount(order)) + cents(event.discount);
  // What had been given back in cash is cash again, and by card, card again.
  const card = cents(event.card), all_ = cents(event.amount);
  const back = event.card == null || card === 0 || card === all_ ? movedTotals(order, all_, event.card == null ? undefined : card === all_ && all_ > 0 ? "card" : "cash") : movedTotals({ ...order, ...movedTotals(order, all_ - card, "cash") }, card, "card");
  return {
    position,
    event,
    set: {
      ...back,
      items,
      ...(subtotal != null ? { subtotalAmount: money(cents(subtotal) + sum) } : {}),
      discountAmount: off > 0 ? money(off) : null,
    },
  };
}

/* ── Stock ─────────────────────────────────────────────────────────────────────── */

/** A product's stock as it is being changed. */
export type StockSheet = {
  colorVariants: any[];
  sizeInventory: Record<string, number>;
  sizes: string[];
  stockQuantity: number;
};
type Piece = { size?: string; color?: string; quantity: number };

export function stockSheet(product: any): StockSheet {
  return {
    colorVariants: list(product?.colorVariants).map((cv: any) => ({
      ...cv,
      sizes: Array.isArray(cv?.sizes) ? [...cv.sizes] : [],
      sizeInventory: { ...(cv?.sizeInventory || {}) },
    })),
    sizeInventory: { ...(product?.sizeInventory || {}) },
    sizes: Array.isArray(product?.sizes) ? [...product.sizes] : [],
    stockQuantity: whole(product?.stockQuantity),
  };
}

/** Where a piece is counted on its product: a colour's sizes, the product's sizes, or just its number. */
function shelfOf(sheet: StockSheet, piece: Piece): { counts: Record<string, number>; sizes: string[] } | "number" | null {
  if (sheet.colorVariants.length > 0) {
    const cv = sheet.colorVariants.find((v) => v?.name === piece.color);
    return cv && piece.size ? { counts: cv.sizeInventory, sizes: cv.sizes } : null;
  }
  if (piece.size && (sheet.sizes.length > 0 || Object.keys(sheet.sizeInventory).length > 0)) return { counts: sheet.sizeInventory, sizes: sheet.sizes };
  return "number";
}

/** Puts pieces back into stock and returns how many went in (0: that colour is no longer in the shop). */
export function putBack(sheet: StockSheet, piece: Piece): number {
  const shelf = shelfOf(sheet, piece);
  if (!shelf) return 0;
  if (shelf === "number") sheet.stockQuantity += piece.quantity;
  else {
    shelf.counts[piece.size!] = whole(shelf.counts[piece.size!]) + piece.quantity;
    // A size taken off the product since: the pair is here, so it is on the shelf again.
    if (!shelf.sizes.includes(piece.size!)) shelf.sizes.push(piece.size!);
  }
  return piece.quantity;
}

/** Takes pieces out of stock. Returns how many are there; when that is fewer than asked, nothing is taken. */
export function takeOut(sheet: StockSheet, piece: Piece): number {
  const shelf = shelfOf(sheet, piece);
  if (!shelf) return 0;
  const there = shelf === "number" ? sheet.stockQuantity : whole(shelf.counts[piece.size!]);
  if (there < piece.quantity) return there;
  if (shelf === "number") sheet.stockQuantity -= piece.quantity;
  else shelf.counts[piece.size!] = there - piece.quantity;
  return there;
}

/** The product's fields to write after its stock changed: the colours always add up to the product. */
export function stockFields(sheet: StockSheet): Record<string, unknown> {
  const sum = (counts: Record<string, number>) => Object.values(counts).reduce((s, n) => s + whole(n), 0);
  if (sheet.colorVariants.length === 0) {
    const sized = sheet.sizes.length > 0 || Object.keys(sheet.sizeInventory).length > 0;
    return sized
      ? { sizeInventory: sheet.sizeInventory, sizes: sheet.sizes, stockQuantity: sum(sheet.sizeInventory) }
      : { stockQuantity: sheet.stockQuantity };
  }
  const merged: Record<string, number> = {};
  const sizes = [...sheet.sizes];
  for (const cv of sheet.colorVariants) {
    for (const [size, n] of Object.entries(cv.sizeInventory as Record<string, number>)) merged[size] = (merged[size] || 0) + whole(n);
    for (const size of cv.sizes) if (!sizes.includes(size)) sizes.push(size);
  }
  return { colorVariants: sheet.colorVariants, sizeInventory: merged, sizes, stockQuantity: sum(merged) };
}
