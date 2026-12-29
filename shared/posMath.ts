/* What an invoice of the till is worth: one set of rules for the till's own page, the reports, the
   best sellers and the employee's sales, so that no two screens can disagree.

   An invoice can lose pieces in three ways:
   - A return (shared/posReturn.ts) and a swap change the invoice itself: its lines and its total are
     always what the customer has now. A whole return cancels it and it counts nowhere.
   - The returns button of before only noted the pieces beside the invoice (`returnHistory`).
   - An exchange of before was a second invoice: the first one lists what came back
     (`exchangeHistory`), and the second one's "discount" is money that was paid on the first.
   The last two are read here, so old invoices are right without being rewritten.

   No database and no page in here: script/test-pos-return.ts goes through all of it. */

type Any = any;

const text = (v: unknown) => String(v ?? "");
export const amount = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(text(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const whole = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
/** A line saved without its number is one piece. */
const piecesOf = (line: Any) => (line?.quantity == null ? 1 : whole(line.quantity));
/** Invoices come from the database with either style of key, so both are read. */
const field = (order: Any, camel: string, snake: string) => order?.[camel] ?? order?.[snake];
const list = <T = Any,>(...candidates: unknown[]): T[] => (candidates.find((c) => Array.isArray(c)) as T[]) ?? [];

export const isDeliverySale = (order: Any): boolean => field(order, "saleChannel", "sale_channel") === "delivery";
/** Everything on it came back: it stays in the list and counts in no figure. */
export const isPosCancelled = (order: Any): boolean => !!field(order, "cancelledAt", "cancelled_at");
/** The second invoice of an exchange made the old way. */
export const isExchangeInvoice = (order: Any): boolean => {
  const note = text(order?.note);
  return note.includes("فاتورة تبديل") || note.includes("EXCHANGE INVOICE");
};
export const posMethod = (order: Any): "cash" | "card" | "split" => {
  const method = text(field(order, "paymentMethod", "payment_method") ?? "cash").toLowerCase();
  return method === "card" || method === "split" ? method : "cash";
};

/* ── The invoice as it stands ─────────────────────────────────────────────────── */

export type PosLine = {
  /** Its place on the invoice. */
  index: number;
  line: Any;
  productId: number;
  size: string;
  color: string;
  /** One piece, before the invoice's discount. */
  price: number;
  quantity: number;
  /** Pieces that came back in an exchange, and through the old returns button. */
  exchanged: number;
  returned: number;
  /** Pieces that are still with the customer. */
  out: number;
};

const productIdOf = (line: Any) => Number(line?.productId ?? line?.product_id) || 0;
export const variantOf = (line: Any) => `${productIdOf(line)}|${text(line?.size)}|${text(line?.color)}`;

/** The invoice's lines, each with how many of its pieces are still with the customer. */
export function invoiceLines(order: Any): PosLine[] {
  const count = (events: Any[], items: (event: Any) => unknown) => {
    const back = new Map<string, number>();
    for (const event of events) for (const item of list(items(event))) back.set(variantOf(item), (back.get(variantOf(item)) || 0) + whole(item?.quantity));
    return back;
  };
  const exchanged = count(list(order?.exchangeHistory, order?.exchange_history), (event) => event?.returnedItems);
  const returned = count(list(order?.returnHistory, order?.return_history), (event) => event?.items);
  const take = (from: Map<string, number>, key: string, most: number) => {
    const n = Math.min(most, from.get(key) || 0);
    if (n > 0) from.set(key, from.get(key)! - n);
    return n;
  };
  return list(order?.items).filter((line) => line && typeof line === "object").map((line, index) => {
    const quantity = piecesOf(line), key = variantOf(line);
    const ex = take(exchanged, key, quantity);
    const ret = take(returned, key, quantity - ex);
    return {
      index, line, productId: productIdOf(line), size: text(line.size), color: text(line.color),
      price: amount(line.price), quantity, exchanged: ex, returned: ret, out: quantity - ex - ret,
    };
  });
}

const linesSum = (order: Any) => list(order?.items).reduce((sum, line) => sum + amount(line?.price) * piecesOf(line), 0);
/** Before the discount. */
export const invoiceSubtotal = (order: Any): number => amount(field(order, "subtotalAmount", "subtotal_amount")) || linesSum(order);

/** The discount given on the invoice (on the second invoice of an exchange, the value that came back). */
export function invoiceDiscount(order: Any): number {
  const stored = amount(field(order, "discountAmount", "discount_amount"));
  if (stored > 0) return stored;
  // Invoices from before the discount was saved: it is what the money is short of the lines.
  const lines = linesSum(order), total = amount(field(order, "totalAmount", "total_amount"));
  const cash = amount(field(order, "cashAmount", "cash_amount")), card = amount(field(order, "cardAmount", "card_amount"));
  const method = posMethod(order);
  if (method === "card" && card > 0 && card < lines - 0.005) return lines - card;
  if (method === "split" && cash + card > 0 && cash + card < lines - 0.005) return lines - (cash + card);
  return total < lines - 0.005 ? lines - total : 0;
}

/** What the invoice asks for: the pieces after the discount. (`cash_amount` of a cash sale is what the customer handed over.) */
export function invoiceTotal(order: Any): number {
  const lines = linesSum(order), discount = invoiceDiscount(order), total = amount(field(order, "totalAmount", "total_amount"));
  if (discount > 0) return Math.abs(total - lines) < 0.01 ? Math.max(0, lines - discount) : total;
  const cash = amount(field(order, "cashAmount", "cash_amount")), card = amount(field(order, "cardAmount", "card_amount"));
  const method = posMethod(order);
  if (method === "card" && card > 0) return card;
  if (method === "split" && cash + card > 0) return cash + card;
  return total;
}

/** The invoice's total by how it was paid; the two always add up to it. */
export function invoicePaid(order: Any): { cash: number; card: number } {
  const total = invoiceTotal(order), method = posMethod(order);
  if (method === "card") return { cash: 0, card: total };
  const cash = amount(field(order, "cashAmount", "cash_amount")), card = amount(field(order, "cardAmount", "card_amount"));
  if (method === "split" && cash + card > 0) return { cash: (cash / (cash + card)) * total, card: (card / (cash + card)) * total };
  return { cash: total, card: 0 };
}

/* ── What was sold ────────────────────────────────────────────────────────────── */

export type SoldLine = PosLine & {
  /** One piece, after the invoice's discount. */
  paid: number;
  /** What the pieces still with the customer were sold for. */
  net: number;
};
export type PosSale = {
  cancelled: boolean;
  exchangeInvoice: boolean;
  lines: SoldLine[];
  /** Pieces sold: what came back is not sold. */
  units: number;
  /** Their price before the discount. */
  gross: number;
  /** What they sold for, and how it was paid (cash and card add up to it). By the goods: a piece
      taken in an exchange counts where it was sold. */
  net: number;
  cash: number;
  card: number;
  /** The invoice's own money: what the till kept of it. Over a whole exchange it adds up to the
      same as `net`; here the second invoice counts only the difference that was paid on it. */
  kept: number;
  keptCash: number;
  keptCard: number;
};

/** The old exchange's note: the first invoice, the value that came back, and what was taken instead. */
export function readExchangeNote(note: unknown): { originalId: number | null; credit: number; replacementTotal: number | null } {
  const said = text(note);
  const id = said.match(/(?:الفاتورة الأصلية|Original invoice)\s*:\s*#?(\d+)/i);
  const credit = said.match(/(?:رصيد المرتجع|قيمة المرتجع|Return credit)\s*:\s*₪?\s*([\d.,]+)/i);
  const instead = said.match(/(?:إجمالي القطع البديلة|إجمالي البديل|Replacement total)\s*:\s*₪?\s*([\d.,]+)/i);
  return { originalId: id ? Number(id[1]) : null, credit: credit ? amount(credit[1]) : 0, replacementTotal: instead ? amount(instead[1]) : null };
}

/**
 * What this invoice sold. `find` gives another invoice by its number: the second invoice of an old
 * exchange takes the way it was paid from the first one.
 */
export function posSale(order: Any, find?: (id: number) => Any, depth = 0): PosSale {
  const cancelled = isPosCancelled(order), exchangeInvoice = isExchangeInvoice(order);
  const lines = invoiceLines(order);
  const sum = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const total = invoiceTotal(order), money = invoicePaid(order);

  // The value that came back paid for a part of these pieces: money of the first invoice, not a discount.
  let credit = 0, refund = 0, creditCash = 1;
  if (exchangeInvoice) {
    const said = readExchangeNote(order?.note);
    const taken = said.replacementTotal ?? sum;
    credit = Math.min(said.credit, taken, invoiceDiscount(order));
    refund = Math.max(0, said.credit - taken);
    const first = said.originalId !== null && depth < 5 ? find?.(said.originalId) : undefined;
    if (first) {
      const paid = invoicePaid(first), before = isExchangeInvoice(first) ? posSale(first, find, depth + 1) : null;
      const [cash, card] = before ? [before.cash, before.card] : [paid.cash, paid.card];
      if (cash + card > 0) creditCash = cash / (cash + card);
    }
  }
  const worth = total + credit;
  const factor = sum > 0 ? worth / sum : 0;
  const cashPart = worth > 0 ? (money.cash + credit * creditCash) / worth : 0;

  const sold: SoldLine[] = lines.map((l) => {
    const out = cancelled ? 0 : l.out;
    return { ...l, out, paid: l.price * factor, net: out * l.price * factor };
  });
  const net = sold.reduce((s, l) => s + l.net, 0);
  // Pieces the old returns button took in: their money was given back.
  const givenBack = lines.reduce((s, l) => s + l.returned * l.price * factor, 0);
  const kept = cancelled ? 0 : Math.max(0, total - Math.min(total, givenBack)) - refund;
  const keptCash = cancelled ? 0 : (total > 0 ? (money.cash / total) * (kept + refund) : 0) - refund;
  return {
    cancelled, exchangeInvoice, lines: sold,
    units: sold.reduce((s, l) => s + l.out, 0),
    gross: sold.reduce((s, l) => s + l.out * l.price, 0),
    net, cash: net * cashPart, card: net * (worth > 0 ? 1 - cashPart : 0),
    kept, keptCash, keptCard: kept - keptCash,
  };
}

/* ── Money that moved after the day of the sale ───────────────────────────────── */

export type LaterMove = {
  at: string;
  kind: "return" | "swap";
  cash: number;
  card: number;
  /** The products it is about, each with its part of the money (the parts add up to 1). */
  products: { id: number; part: number }[];
};

/**
 * Money given back or taken on this invoice after it was made: returns, and the price difference of
 * swaps (minus = given back). The day's drawer needs it: a return of yesterday's invoice changes
 * yesterday's sales, but the money left the drawer today. A delivery's money is with the courier.
 */
export function laterMoves(order: Any): LaterMove[] {
  if (isDeliverySale(order)) return [];
  const byCard = posMethod(order) === "card";
  const moves: LaterMove[] = [];
  const add = (at: unknown, kind: LaterMove["kind"], items: Any[], value: number, card = byCard ? value : 0) => {
    if (!at || Math.abs(value) < 0.005) return;
    const worth = items.map((it) => amount(it?.price) * piecesOf(it)), sum = worth.reduce((s, n) => s + n, 0);
    moves.push({ at: text(at), kind, cash: value - card, card, products: items.map((it, i) => ({ id: productIdOf(it), part: sum > 0 ? worth[i] / sum : 1 / items.length })) });
  };
  for (const event of list(order?.pieceReturns, order?.piece_returns)) {
    if (!event?.undoneAt) add(event?.at, "return", list(event?.items), 0 - amount(event?.amount), event?.card != null ? 0 - amount(event.card) : undefined);
  }
  for (const event of list(order?.returnHistory, order?.return_history)) add(event?.returnedAt, "return", list(event?.items), 0 - amount(event?.amount));
  for (const event of list(order?.swapHistory, order?.swap_history)) {
    const difference = amount(event?.priceDifference), moved = event?.moved;
    if (moved) add(event?.swappedAt, "swap", [event?.from], amount(moved.cash) + amount(moved.card), amount(moved.card));
    else add(event?.swappedAt, "swap", [event?.from], difference, event?.paidBy ? (event.paidBy === "card" ? difference : 0) : undefined);
  }
  return moves.sort((a, b) => a.at.localeCompare(b.at));
}
