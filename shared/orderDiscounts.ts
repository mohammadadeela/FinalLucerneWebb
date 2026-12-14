// ── What a customer saved on an online order ──────────────────────────────────
// Worked out in one place so the admin's order list, order details and printed
// orders all show the same discounts:
//
//   sale prices     the regular price of a piece sold at its sale price (order line)
//   discount code   discountCode / discountAmount
//   quantity offer  bundleDiscount (also counted inside discountAmount)
//   points          creditUsed
//   delivery offer  shippingDiscount (shippingCost is already after it)
//   free gift       cartOffer = "gift"
//
// New orders always have cartOffer set ("none" when they got no offer). Orders
// placed before that column existed still carry the offer in their notes — the
// server wrote "[عرض السلة: خصم توصيل ₪30.00]" there — so for them it is read
// from the notes instead.

/** A product's regular price while it sells at its sale price, kept on the order line so the
 *  admin sees what the customer saved on the piece. Null when it sells at full price. */
export function saleOriginalPrice(product: { price?: unknown; discountPrice?: unknown } | null | undefined): string | null {
  // The same test the checkout uses to charge the sale price.
  if (!product || !product.discountPrice) return null;
  const regular = Number(product.price);
  const sale = Number(product.discountPrice);
  return Number.isFinite(regular) && Number.isFinite(sale) && sale >= 0 && regular > sale ? regular.toString() : null;
}

type Money = string | number | null | undefined;

export interface DiscountOrderInput {
  totalAmount?: Money;
  shippingCost?: Money;
  paymentMethod?: string | null;
  discountCode?: string | null;
  discountAmount?: Money;
  creditUsed?: Money;
  cartOffer?: string | null;
  shippingDiscount?: Money;
  bundleDiscount?: Money;
  notes?: string | null;
}

export interface DiscountItemInput {
  price?: Money;
  originalPrice?: Money;
  quantity?: number | null;
}

export interface OrderDiscounts {
  /** The pieces at the prices she paid for them (sale prices included). */
  subtotal: number;
  /** The discount code's amount, and the code. */
  codeDiscount: number;
  code: string | null;
  /** Exchange orders: the price of the piece being replaced. */
  exchangeDiscount: number;
  /** The quantity offer. */
  bundleDiscount: number;
  /** Loyalty points spent as money. */
  credit: number;
  /** Taken off the order without being written on it. */
  otherDiscount: number;
  /** The delivery she paid, its normal price, and what the delivery offer took off. */
  shipping: number;
  shippingFull: number;
  shippingDiscount: number;
  freeDelivery: boolean;
  /** The free gift packed with the order (the offer's text), or null. */
  gift: string | null;
  /** What the sale prices saved on the pieces. */
  saleSavings: number;
  /** All of the above added together. */
  totalSaved: number;
  /** The order's notes without the shop's delivery / quantity offer line, which is shown as its own line instead. */
  notes: string | null;
}

const num = (value: unknown): number => {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const isSet = (value: Money) => value !== null && value !== undefined && value !== "";

// The server adds the offer on its own line: "<customer's notes>\n[عرض السلة: …]".
const OFFER_TAG = /\n?\[عرض السلة:\s*([^\]]*)\]/g;
const MONEY_OFFER = /^\s*خصم (توصيل|الكمية)/;

/** The cart offer as written in the notes by the server (older orders), and the notes without it. */
function offerFromNotes(notes: string | null | undefined) {
  const text = String(notes || "");
  let shipping = 0;
  let bundle = 0;
  let gift: string | null = null;
  for (const match of Array.from(text.matchAll(OFFER_TAG))) {
    const body = match[1].trim();
    const amount = num((body.match(/₪\s*([\d.,]+)/) || [])[1]);
    if (body.startsWith("خصم توصيل")) shipping = amount;
    else if (body.startsWith("خصم الكمية")) bundle = amount;
    else if (body.includes("أضيفوها مع الطلب")) gift = body.replace(/\s*—\s*أضيفوها مع الطلب\s*$/, "").trim() || null;
  }
  // The gift line stays in the notes: it tells whoever packs the order to add the gift.
  const cleaned = text.replace(OFFER_TAG, (line: string, body: string) => (MONEY_OFFER.test(body) ? "" : line)).trim();
  return { shipping, bundle, gift, notes: cleaned || null };
}

export function orderDiscounts(order: DiscountOrderInput, items: DiscountItemInput[] = []): OrderDiscounts {
  const fromNotes = offerFromNotes(order.notes);
  const total = num(order.totalAmount);
  const shipping = round2(Math.max(0, num(order.shippingCost)));
  const discount = round2(Math.max(0, num(order.discountAmount)));
  let credit = round2(Math.max(0, num(order.creditUsed)));

  // The cart offer: the order's own columns, or the note on an order from before them.
  const hasColumns = isSet(order.cartOffer);
  const shippingDiscount = round2(Math.max(0, hasColumns ? num(order.shippingDiscount) : fromNotes.shipping));
  const bundleDiscount = round2(Math.min(discount, Math.max(0, hasColumns ? num(order.bundleDiscount) : fromNotes.bundle)));
  const gotGift = hasColumns ? order.cartOffer === "gift" : fromNotes.gift !== null;
  const gift = gotGift ? fromNotes.gift || "هدية مجانية" : null;

  // discountAmount holds the code's discount (or the exchange credit) together with the quantity offer.
  const isExchange = order.discountCode === "EXCHANGE";
  const rest = round2(discount - bundleDiscount);
  const exchangeDiscount = isExchange ? rest : 0;
  const codeDiscount = isExchange ? 0 : rest;
  const code = !isExchange && order.discountCode ? order.discountCode : null;

  // What the order's own numbers say the pieces came to.
  let subtotal = round2(total - shipping + discount + credit);
  let otherDiscount = 0;
  // Pieces that add up to more than that mean something was taken off without being written on
  // the order: card (Lahza) orders used to leave out the points the customer spent.
  const pieces = round2(items.reduce((sum, item) => sum + num(item.price) * Math.max(0, Number(item.quantity) || 0), 0));
  if (items.length > 0 && pieces - subtotal > 0.009) {
    const missing = round2(pieces - subtotal);
    if (credit === 0 && /lahza/i.test(order.paymentMethod || "")) credit = missing;
    else otherDiscount = missing;
    subtotal = pieces;
  }

  const saleSavings = round2(
    items.reduce((sum, item) => {
      const regular = num(item.originalPrice);
      const paid = num(item.price);
      return regular > paid ? sum + (regular - paid) * Math.max(0, Number(item.quantity) || 0) : sum;
    }, 0),
  );

  return {
    subtotal,
    codeDiscount,
    code,
    exchangeDiscount,
    bundleDiscount,
    credit,
    otherDiscount,
    shipping,
    shippingFull: round2(shipping + shippingDiscount),
    shippingDiscount,
    freeDelivery: shippingDiscount > 0 && shipping === 0,
    gift,
    saleSavings,
    totalSaved: round2(codeDiscount + exchangeDiscount + bundleDiscount + credit + otherDiscount + shippingDiscount + saleSavings),
    notes: fromNotes.notes,
  };
}
