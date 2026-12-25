/**
 * How Lucerne prices a piece.
 *
 * The cost typed in the admin is what one piece is bought for, in US dollars.
 *
 *   full cost (₪)     = (bought for $ + $1 shipping + $1 for the buyer who sources the goods) × 3.5
 *   selling price (₪) = full cost × 2, then rounded up to the next ₪10 (155 → 160)
 *
 * A product with no cost typed in is taken to have been priced the same way, so its full
 * cost is worked back from its selling price: price ÷ 2.
 */
export const SHIPPING_USD = 1;
export const BUYER_FEE_USD = 1;
export const USD_TO_ILS = 3.5;
export const PROFIT_TIMES = 2;

const cents = (n: number) => Math.round(n * 100) / 100;

/** Reads a cost typed into a form or stored on a product; null when empty or not above zero. */
export function parseCostUsd(value: unknown): number | null {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** What a piece really costs the shop, in shekels. */
export function fullCostIls(costUsd: number): number {
  return cents((costUsd + SHIPPING_USD + BUYER_FEE_USD) * USD_TO_ILS);
}

/** The price the formula gives, before rounding. */
export function formulaPriceIls(costUsd: number): number {
  return cents((costUsd + SHIPPING_USD + BUYER_FEE_USD) * USD_TO_ILS * PROFIT_TIMES);
}

/** The price to sell at: the formula's price rounded up to the next ₪10. */
export function suggestedPriceIls(costUsd: number): number {
  return Math.ceil(Math.round(formulaPriceIls(costUsd) * 100) / 1000) * 10;
}

/** The sale price of something that costs `priceIls`, `percent` off: 50% off ₪145 is ₪72.50. */
export function priceAfterPercent(priceIls: number, percent: number): number {
  // In whole agorot, so 30% off 99.99 is not lost in binary fractions.
  return Math.round((Math.round(priceIls * 100) * Math.round((100 - percent) * 100)) / 10000) / 100;
}

type Priced = { price?: unknown; discountPrice?: unknown } | null | undefined;
const money = (value: unknown): number => {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** The sale price of a product, when it has a real one: above zero and under its own price. */
export function salePriceOf(product: Priced): number | null {
  const sale = money(product?.discountPrice);
  return sale > 0 && sale < money(product?.price) ? sale : null;
}

/** What a piece of the product sells for today: its sale price, or its price. */
export function sellingPrice(product: Priced): number {
  return salePriceOf(product) ?? money(product?.price);
}

/** Full cost, in shekels, of a product that has no cost typed in (see the note above). */
export function estimatedCostIls(priceIls: number): number {
  return cents(priceIls / PROFIT_TIMES);
}
