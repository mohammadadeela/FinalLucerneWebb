/* Pieces of an invoice changed for others, on the invoice itself.

   The customer wants another size, colour or model, for one piece of her invoice or for several of them
   at once: a delivery the courier takes back, or pairs she brings to the shop. What comes back goes into
   stock, the new pieces come out of it, and the invoice becomes what she has now, its total moved by the
   difference in price. Each piece that came back is noted with what was taken for it, and the ones done
   together carry the same time.

   These are the rules, with no database in them: the server and the checks (script/test-pos-swap.ts)
   go by them. What an invoice is worth is in posMath.ts, its money and the stock in posReturn.ts. */

import { invoicePaid, posMethod } from "./posMath";
import { invoiceLines, isDeliverySale, isPosCancelled, movedTotals, putBack, takeOut, type PaidBy, type StockSheet } from "./posReturn";

/** A product's size and colour, and how many. */
export type SwapPiece = { productId: number; size?: string | null; color?: string | null; quantity?: number };

/** A line of the invoice, how many of its pieces come back, and what is taken for them. */
export type SwapRequest = {
  itemIndex: number;
  /** What the screen shows on that line, so a line that changed meanwhile is never swapped by mistake. */
  expected: SwapPiece;
  quantity: number;
  /** May be empty for one of several pieces (two pairs for one dearer pair), never for all of them. */
  replacements: SwapPiece[];
};

type NotedPiece = { productId: number; name?: string; size?: string; color?: string; price?: string };
/** One piece that came back and what was taken for it, as it is kept on the invoice. */
export type SwapEvent = {
  /** The same for all the pieces that were swapped together. */
  swappedAt: string;
  quantity: number;
  from: NotedPiece;
  /** First new piece (older entries only have this one); none when nothing was taken for this one. */
  to: NotedPiece | null;
  /** Every new piece: one piece can be swapped for two or three. */
  toItems?: (NotedPiece & { quantity: number })[];
  priceDifference: string;
  /** How the difference was paid or given back, when the till was told. */
  paidBy?: PaidBy;
  /** What really moved, on the first of the pieces swapped together, when it isn't their difference the way the invoice was
      paid: of one paid both ways, what its cash doesn't cover goes back to the card. */
  moved?: { cash: string; card: string };
  byUserId?: number;
  byName?: string;
  byRole?: string;
};

/** What the swap needs to know about a product, and its stock as it is being changed. */
export type SwapProduct = { name: string; barcode?: string | null; price: unknown; discountPrice?: unknown; sheet: StockSheet };

const text = (v: unknown) => String(v ?? "");
const cents = (v: unknown) => Math.round((parseFloat(text(v)) || 0) * 100);
const money = (c: number) => (c / 100).toFixed(2);
const same = (a: { size?: unknown; color?: unknown }, b: { size?: unknown; color?: unknown }) => text(a.size) === text(b.size) && text(a.color) === text(b.color);

/** The swaps of an invoice, those made together in one group. */
export function swapsTogether<T extends { swappedAt?: unknown }>(events: T[] | null | undefined): T[][] {
  const groups: T[][] = [];
  for (const event of Array.isArray(events) ? events : []) {
    const last = groups[groups.length - 1];
    if (last && event?.swappedAt && last[0].swappedAt === event.swappedAt) last.push(event);
    else groups.push([event]);
  }
  return groups;
}

/**
 * Works out the swap and moves the stock on the products' sheets (`product` gives one by its number,
 * nothing when it is no longer in the shop). Pieces come back before the new ones go out, so she can
 * take a size that is only free because of what she returned.
 *
 * Another size or colour of the same model keeps the price it was sold at; another model takes its own.
 * The invoice's discount stays as it was.
 *
 * Throws SWAP_CANCELLED, SWAP_ITEM_CHANGED, SWAP_BAD_QUANTITY, SWAP_ITEM_RETURNED, SWAP_SAME_ITEM,
 * SWAP_NO_REPLACEMENT, SWAP_PRODUCT_NOT_FOUND, SWAP_COLOR_REQUIRED, SWAP_SIZE_REQUIRED and
 * STOCK_ERROR:<available>|<piece>.
 */
export function planSwap(
  order: any,
  swaps: SwapRequest[],
  product: (id: number) => SwapProduct | undefined,
  by: { at: string; paidBy?: PaidBy; id?: number; name?: string; role?: string },
): { set: Record<string, unknown>; events: SwapEvent[]; difference: number } {
  if (isPosCancelled(order)) throw new Error("SWAP_CANCELLED");
  if (swaps.length === 0) throw new Error("SWAP_NO_REPLACEMENT");
  const lines = invoiceLines(order);

  type Want = { productId: number; size: string; color: string; quantity: number; price: number };
  const asked = new Map<number, { quantity: number; wants: Want[] }>();
  for (const swap of swaps) {
    const line = lines[swap.itemIndex];
    // The invoice may have been changed since the screen loaded it.
    if (!line || line.productId !== Number(swap.expected.productId) || !same(line, swap.expected)) throw new Error("SWAP_ITEM_CHANGED");
    const quantity = Number(swap.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > line.quantity || asked.has(swap.itemIndex)) throw new Error("SWAP_BAD_QUANTITY");
    // Pieces already handed back are in the shop, not with the customer.
    if (quantity > line.out) throw new Error("SWAP_ITEM_RETURNED");
    // The same piece asked twice becomes one entry with both quantities.
    const wants: Want[] = [];
    for (const r of swap.replacements) {
      const want = { productId: Number(r.productId), size: text(r.size), color: text(r.color), quantity: Number(r.quantity ?? 1), price: 0 };
      if (!Number.isInteger(want.quantity) || want.quantity < 1) throw new Error("SWAP_BAD_QUANTITY");
      if (want.productId === line.productId && same(want, line)) throw new Error("SWAP_SAME_ITEM");
      const twin = wants.find((w) => w.productId === want.productId && same(w, want));
      if (twin) twin.quantity += want.quantity;
      else wants.push(want);
    }
    asked.set(swap.itemIndex, { quantity, wants });
  }
  const all = Array.from(asked, ([index, ask]) => ({ line: lines[index], ...ask })).sort((a, b) => a.line.index - b.line.index);
  if (all.every((a) => a.wants.length === 0)) throw new Error("SWAP_NO_REPLACEMENT");

  // Every new piece must be a real colour and size of a product that is still in the shop.
  for (const { line, wants } of all) {
    for (const want of wants) {
      const target = product(want.productId);
      if (!target) throw new Error("SWAP_PRODUCT_NOT_FOUND");
      const { colorVariants, sizes, sizeInventory } = target.sheet;
      const cv = colorVariants.find((v) => v?.name === want.color);
      if (colorVariants.length > 0 && !cv) throw new Error("SWAP_COLOR_REQUIRED");
      const known = cv ? [...(cv.sizes || []), ...Object.keys(cv.sizeInventory || {})] : [...sizes, ...Object.keys(sizeInventory)];
      if (known.length > 0 && !known.includes(want.size)) throw new Error("SWAP_SIZE_REQUIRED");
      want.price = want.productId === line.productId ? cents(line.price) : cents(target.discountPrice || target.price);
    }
  }

  // Stock: everything comes back first, then the new pieces go out; nothing moves when one is short.
  for (const { line, quantity } of all) {
    const sheet = product(line.productId)?.sheet;
    if (sheet) putBack(sheet, { size: line.size, color: line.color, quantity });
  }
  for (const { wants } of all) {
    for (const want of wants) {
      const target = product(want.productId)!;
      const there = takeOut(target.sheet, want);
      if (there < want.quantity) throw new Error(`STOCK_ERROR:${Math.max(0, there)}|${[target.name, want.size, want.color].filter(Boolean).join(" · ")}`);
    }
  }

  // The invoice's lines: what came back leaves, and what was taken stands in its place.
  const fresh = new Set<any>();
  const items = lines.flatMap(({ index, line, quantity }) => {
    const ask = asked.get(index);
    if (!ask) return [{ ...line }];
    const taken = ask.wants.map((want) => {
      const item = {
        productId: want.productId,
        name: product(want.productId)!.name,
        barcode: product(want.productId)!.barcode || null,
        quantity: want.quantity,
        price: money(want.price),
        ...(want.size ? { size: want.size } : {}),
        ...(want.color ? { color: want.color } : {}),
      };
      fresh.add(item);
      return item;
    });
    return ask.quantity === quantity ? taken : [{ ...line, quantity: quantity - ask.quantity }, ...taken];
  });
  // A new piece the invoice already has at that same price is kept on one line.
  for (const item of Array.from(fresh)) {
    const twin = items.find((it: any) => it !== item && Number(it?.productId ?? it?.product_id) === item.productId && same(it, item) && cents(it?.price) === cents(item.price));
    if (!twin) continue;
    twin.quantity = (Number(twin.quantity) || 0) + item.quantity;
    items.splice(items.indexOf(item), 1);
  }

  const difference = all.reduce((sum, a) => sum + a.wants.reduce((s, w) => s + w.price * w.quantity, 0) - cents(a.line.price) * a.quantity, 0);
  // A delivery's money is with the courier: it moves the way the invoice is paid.
  const paidBy = isDeliverySale(order) || difference === 0 ? undefined : by.paidBy;
  const subtotal = order?.subtotalAmount ?? order?.subtotal_amount;
  const events = all.map(({ line, quantity, wants }): SwapEvent => {
    const toItems = wants.map((want) => ({
      productId: want.productId,
      name: product(want.productId)!.name,
      size: want.size || undefined,
      color: want.color || undefined,
      price: money(want.price),
      quantity: want.quantity,
    }));
    return {
      swappedAt: by.at,
      quantity,
      from: {
        productId: line.productId,
        name: line.line.name ? text(line.line.name) : undefined,
        size: line.size || undefined,
        color: line.color || undefined,
        price: money(cents(line.price)),
      },
      to: toItems[0] ?? null,
      toItems,
      priceDifference: money(wants.reduce((s, w) => s + w.price * w.quantity, 0) - cents(line.price) * quantity),
      ...(paidBy ? { paidBy } : {}),
      byUserId: by.id,
      byName: by.name,
      byRole: by.role,
    };
  });
  const totals = { items, ...movedTotals(order, difference, paidBy), ...(subtotal != null ? { subtotalAmount: money(Math.max(0, cents(subtotal) + difference)) } : {}) };
  if (!isDeliverySale(order)) {
    const before = invoicePaid(order), after = invoicePaid({ ...order, ...totals });
    const cash = cents(after.cash - before.cash), card = cents(after.card - before.card), byCard = (paidBy ?? posMethod(order)) === "card";
    if (card !== (byCard ? difference : 0) || cash !== (byCard ? 0 : difference)) events.forEach((event, i) => { event.moved = i ? { cash: "0.00", card: "0.00" } : { cash: (cash / 100).toFixed(2), card: (card / 100).toFixed(2) }; });
  }
  return {
    events,
    difference: difference / 100,
    set: {
      ...totals,
      swapHistory: [...(Array.isArray(order?.swapHistory ?? order?.swap_history) ? (order.swapHistory ?? order.swap_history) : []), ...events],
    },
  };
}
