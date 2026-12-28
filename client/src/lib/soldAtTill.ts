import { useEffect, useMemo, useRef } from "react";
import { posSale } from "@shared/posMath";

/** How many of each product the till has sold: the pieces that are still with their customers. */
export function soldAtTill(invoices: readonly any[]): Map<number, number> {
  const sold = new Map<number, number>();
  for (const invoice of invoices) {
    for (const line of posSale(invoice).lines) if (line.out > 0) sold.set(line.productId, (sold.get(line.productId) ?? 0) + line.out);
  }
  return sold;
}

/** What sells the most stands first; pieces that sold the same stay in the order they came in. */
export const bestSellersFirst = <P extends { id: number }>(products: readonly P[], sold: ReadonlyMap<number, number>): P[] =>
  [...products].sort((a, b) => (sold.get(Number(b.id)) ?? 0) - (sold.get(Number(a.id)) ?? 0));

const KEPT = "pos_sold_at_till";
const kept = (): Map<number, number> => {
  try {
    return new Map(JSON.parse(localStorage.getItem(KEPT) || "[]"));
  } catch {
    return new Map();
  }
};

/**
 * The till's sales by product, from its invoices (`null` until they are read). The last count is remembered on the
 * device: the till opens with its pieces in their places, instead of moving them once the invoices are there. While an
 * invoice is rung up (`busy`) it stays as it is: no piece moves under her finger because of a sale on another device.
 */
export function useSoldAtTill(invoices: readonly any[] | null, busy: boolean): Map<number, number> {
  const before = useRef<Map<number, number> | null>(null);
  before.current ??= kept();
  const sold = useMemo(() => (invoices ? soldAtTill(invoices) : before.current!), [invoices]);
  useEffect(() => {
    if (!invoices) return;
    try {
      localStorage.setItem(KEPT, JSON.stringify(Array.from(sold)));
    } catch {}
  }, [invoices, sold]);
  const held = useRef(sold);
  if (!busy) held.current = sold;
  return held.current;
}
