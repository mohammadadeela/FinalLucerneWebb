import { discountCoversProduct, discountIsLimited } from "./discountCodes";
import { quoteCartOffers, type CartOfferQuote, type CartOfferSettings } from "./cartOffers";
import { sellingPrice } from "./pricing";

/* What a website order comes to: the pieces, the code, the cart offer, the points she spends and the
   delivery. The checkout shows this sum and the server charges it, for cash and for card alike, so what
   a customer sees is what she pays. An order the admin changed is worked out again by the same rules.
   Checked by script/test-order-money.ts. */

type Priced = { price?: unknown; discountPrice?: unknown; categoryId?: number | null; subcategoryId?: number | null; subcategoryIds?: unknown };
/** One line of a cart: the product as it is now, and how many. */
export type CartLine = { product: Priced; quantity: number };
export type OrderCode = { code: string; discountPercent: number; categoryIds?: unknown; subcategoryIds?: unknown; categoryExcludeIds?: unknown; subcategoryExcludeIds?: unknown };

export type OrderMoney = {
  subtotal: number;
  codeDiscount: number;
  /** The cart offer she gets, and what it takes off the pieces (the quantity offer). */
  offer: CartOfferQuote;
  bundleDiscount: number;
  /** The code and the quantity offer together: the order's `discountAmount`. */
  discount: number;
  /** The most she can pay with her points on this order, and what she does. */
  creditMost: number;
  credit: number;
  /** The delivery's own price, and what is left of it after the offer. */
  shippingFull: number;
  shipping: number;
  total: number;
};

const cents = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) : 0;
};
const money = (c: number) => c / 100;
const pieces = (n: unknown) => Math.max(0, Math.floor(Number(n) || 0));

export function orderMoney({ lines, code, offers, region, shipping, pickup = false, chosen, credit = 0 }: {
  lines: CartLine[];
  code?: OrderCode | null;
  offers: CartOfferSettings;
  /** The delivery zone, and its price. */
  region?: string | null;
  shipping: number;
  pickup?: boolean;
  /** The offer she picked, when more than one is unlocked. */
  chosen?: string | null;
  /** What she wants to pay with her points, already within what she has. */
  credit?: number;
}): OrderMoney {
  const worth = (line: CartLine) => cents(sellingPrice(line.product)) * pieces(line.quantity);
  const subtotal = lines.reduce((sum, line) => sum + worth(line), 0);
  // A code limited to (or leaving out) some of the shop only counts the pieces it covers.
  const covered = !code ? 0 : discountIsLimited(code) ? lines.reduce((sum, line) => sum + (discountCoversProduct(code, line.product) ? worth(line) : 0), 0) : subtotal;
  const codeDiscount = code ? Math.min(subtotal, Math.round((covered * code.discountPercent) / 100)) : 0;
  const shippingFull = pickup ? 0 : Math.max(0, cents(shipping));
  const offer = quoteCartOffers(offers, {
    spend: money(subtotal - codeDiscount),
    itemCount: lines.reduce((n, line) => n + pieces(line.quantity), 0),
    region: pickup ? "" : region,
    shipping: money(shippingFull),
    pickup,
    chosen,
  });
  const bundle = Math.min(subtotal - codeDiscount, cents(offer.bundleDiscount));
  const creditMost = subtotal - codeDiscount - bundle;
  const paid = Math.min(Math.max(0, cents(credit)), creditMost);
  const delivery = Math.max(0, shippingFull - cents(offer.shippingDiscount));
  return {
    subtotal: money(subtotal), codeDiscount: money(codeDiscount), offer, bundleDiscount: money(bundle), discount: money(codeDiscount + bundle),
    creditMost: money(creditMost), credit: money(paid), shippingFull: money(shippingFull), shipping: money(delivery),
    total: money(subtotal - codeDiscount - bundle - paid + delivery),
  };
}

/** A line of an order that was placed: the price it was sold at, and whether the code covers it. */
export type PlacedLine = { price: unknown; quantity: unknown; covered?: boolean };
type PlacedOrder = { totalAmount?: unknown; shippingCost?: unknown; discountCode?: string | null; discountAmount?: unknown; bundleDiscount?: unknown; creditUsed?: unknown };

/**
 * An order after the admin added, changed or removed a piece. The code and the quantity offer stay the
 * same part of the pieces they were, the delivery is what was agreed, and the points she spent are at most
 * what is left to pay: the rest goes back to her (`creditBack`). An exchange's credit is a sum, not a part.
 */
export function repriceOrder(order: PlacedOrder, before: PlacedLine[], after: PlacedLine[], codePercent?: number | null) {
  const sum = (lines: PlacedLine[], only?: (line: PlacedLine) => boolean) => lines.reduce((s, line) => s + (!only || only(line) ? cents(line.price) * pieces(line.quantity) : 0), 0);
  const covered = (line: PlacedLine) => line.covered !== false;
  const was = sum(before), now = sum(after);
  const bundleWas = Math.max(0, cents(order.bundleDiscount)), codeWas = Math.max(0, cents(order.discountAmount) - bundleWas), creditWas = Math.max(0, cents(order.creditUsed));
  const shipping = Math.max(0, cents(order.shippingCost));

  let code = Math.min(codeWas, now);
  if (order.discountCode && order.discountCode !== "EXCHANGE") {
    const base = sum(before, covered);
    const part = base > 0 ? codeWas / base : 0;
    // The code's own percent when that is what she got: a part worked back from rounded sums can be an agora off.
    const percent = codePercent != null && (base === 0 || Math.abs(part - codePercent / 100) * base < 1.5) ? codePercent / 100 : part;
    code = Math.min(now, Math.round(sum(after, covered) * percent));
  }
  const bundlePart = was - codeWas > 0 ? bundleWas / (was - codeWas) : 0;
  const bundle = Math.min(now - code, Math.round((now - code) * bundlePart));
  const credit = Math.min(creditWas, now - code - bundle);
  // Something taken off an old order without being written on it (see otherDiscount in orderDiscounts.ts) stays off.
  const other = Math.max(0, was - codeWas - bundleWas - creditWas + shipping - cents(order.totalAmount));
  return {
    discount: money(code + bundle), bundleDiscount: money(bundle), credit: money(credit), creditBack: money(creditWas - credit),
    total: money(Math.max(0, now - code - bundle - credit - other) + shipping),
  };
}

/** The points an order gives when it is delivered: one for every two shekels of pieces she paid for. */
export const pointsFor = (order: { totalAmount?: unknown; shippingCost?: unknown }): number =>
  Math.floor(Math.max(0, cents(order.totalAmount) - cents(order.shippingCost)) / 200);

/** Points become money 30 for a shekel, from 450 up. */
export const POINTS_PER_SHEKEL = 30;
export const POINTS_TO_CONVERT = 450;

/** How an order is paid, in words (orders keep it in English). */
export function paymentText(method: string | null | undefined, lang: "ar" | "en"): string {
  const say = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const m = method || "";
  if (/^cash/i.test(m)) return say("الدفع عند الاستلام", "Cash on delivery");
  if (/^card/i.test(m)) return say("بطاقة · دُفع إلكترونياً", "Card · paid online");
  if (m === "Points") return say("مدفوع بالنقاط", "Paid with points");
  if (m === "Exchange") return say("استبدال", "Exchange");
  return m || "—";
}
