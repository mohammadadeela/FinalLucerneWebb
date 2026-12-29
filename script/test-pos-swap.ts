/** Pieces of an invoice swapped for others, one or several at once: the invoice, its money and the stock. */
import assert from "node:assert/strict";
import { stockSheet, type StockSheet } from "../shared/posReturn";
import { invoicePaid, laterMoves, posSale } from "../shared/posMath";
import { planSwap, swapsTogether, type SwapProduct, type SwapRequest } from "../shared/posSwap";

const AT = "2026-12-25T10:00:00.000Z";
/** A small shop: heels (1), boots (2) and sandals (3) by colour and size, a bag (4) with neither. */
const shop = () => {
  const colours = (inv: Record<string, Record<string, number>>) => Object.entries(inv).map(([name, sizeInventory]) => ({ name, sizes: Object.keys(sizeInventory), sizeInventory }));
  const make = (name: string, price: string, discountPrice: string | null, product: any): SwapProduct => ({ name, price, discountPrice, barcode: null, sheet: stockSheet(product) });
  return new Map<number, SwapProduct>([
    [1, make("كعب", "100", null, { colorVariants: colours({ أسود: { "37": 0, "38": 2, "39": 1 }, بيج: { "37": 1 } }) })],
    [2, make("بوت", "250", "200", { colorVariants: colours({ بني: { "38": 3, "39": 0 } }) })],
    [3, make("صندل", "80", null, { colorVariants: colours({ وردي: { "36": 5 } }) })],
    [4, make("شنطة", "60", null, { stockQuantity: 2 })],
  ]);
};
const line = (productId: number, price: number, size?: string, color?: string, quantity = 1) => ({ productId, name: `#${productId}`, price: price.toFixed(2), quantity, ...(size ? { size } : {}), ...(color ? { color } : {}) });
const sale = (items: any[], more: any = {}) => {
  const sum = items.reduce((s, it) => s + parseFloat(it.price) * it.quantity, 0), total = more.totalAmount ?? sum.toFixed(2);
  return { id: 7, items, saleChannel: "store", paymentMethod: "cash", subtotalAmount: sum.toFixed(2), totalAmount: total, cashAmount: total, createdAt: "2026-12-24T10:00:00.000Z", swapHistory: [], ...more };
};
const ask = (order: any, index: number, replacements: SwapRequest["replacements"], quantity = 1): SwapRequest => {
  const { productId, size, color } = order.items[index];
  return { itemIndex: index, expected: { productId, size, color }, quantity, replacements };
};
const run = (order: any, swaps: SwapRequest[], paidBy?: "cash" | "card", products = shop()) => {
  const { set, events, difference } = planSwap(order, swaps, (id) => products.get(id), { at: AT, paidBy, id: 1, name: "سارة", role: "employee" });
  const left = (id: number, color: string, size: string) => (products.get(id)!.sheet as StockSheet).colorVariants.find((v) => v.name === color).sizeInventory[size];
  return { order: { ...order, ...set } as any, events, difference, left, products };
};
const short = (items: any[]) => items.map((it) => `${it.productId}/${it.size ?? "-"}/${it.color ?? "-"} ×${it.quantity} ₪${it.price}`);

// Paid both ways, and swapped for a cheaper one: what its cash doesn't cover goes back to the card, and the drawer hears so.
{
  const order = sale([line(2, 200, "38", "بني")], { paymentMethod: "split", cashAmount: "20.00", cardAmount: "180.00" });
  const r = run(order, [ask(order, 0, [{ productId: 1, size: "38", color: "أسود" }])]);
  assert.deepEqual([r.difference, invoicePaid(r.order)], [-100, { cash: 0, card: 100 }]);
  assert.deepEqual(laterMoves(r.order).map((m) => [m.cash, m.card]), [[-20, -80]]);
  // Two at once: said once.
  const two = sale([line(2, 200, "38", "بني"), line(4, 60)], { paymentMethod: "split", cashAmount: "20.00", cardAmount: "240.00" }), t = run(two, [ask(two, 0, [{ productId: 1, size: "38", color: "أسود" }]), ask(two, 1, [{ productId: 3, size: "36", color: "وردي" }])]);
  assert.deepEqual(laterMoves(t.order).map((m) => [m.cash, m.card]), [[-20, -60]]);
  // Enough cash on it: the way it was.
  const plenty = sale([line(2, 200, "38", "بني")], { paymentMethod: "split", cashAmount: "150.00", cardAmount: "50.00" }), p = run(plenty, [ask(plenty, 0, [{ productId: 1, size: "38", color: "أسود" }])]);
  assert.equal(p.events[0].moved, undefined);
  assert.deepEqual(laterMoves(p.order).map((m) => [m.cash, m.card]), [[-100, 0]]);
}

// One piece for another size: she pays what she paid, and only the stock moves.
{
  const order = sale([line(1, 90, "37", "أسود"), line(3, 80, "36", "وردي")]);
  const r = run(order, [ask(order, 0, [{ productId: 1, size: "38", color: "أسود" }])]);
  assert.deepEqual(short(r.order.items), ["1/38/أسود ×1 ₪90.00", "3/36/وردي ×1 ₪80.00"]);
  assert.equal(r.order.totalAmount, "170.00"); assert.equal(r.difference, 0);
  assert.deepEqual([r.left(1, "أسود", "37"), r.left(1, "أسود", "38")], [1, 1]);
  assert.equal(r.events.length, 1); assert.equal(r.events[0].priceDifference, "0.00"); assert.equal(r.events[0].to?.size, "38");
}

// Three pieces at once: another size, another model (its sale price), and a piece for two.
{
  const order = sale([line(1, 100, "37", "أسود"), line(3, 80, "36", "وردي"), line(4, 60)], { totalAmount: "220.00", discountAmount: "20.00" });
  const r = run(order, [
    ask(order, 2, [{ productId: 3, size: "36", color: "وردي", quantity: 2 }]),
    ask(order, 0, [{ productId: 1, size: "39", color: "أسود" }]),
    ask(order, 1, [{ productId: 2, size: "38", color: "بني" }]),
  ]);
  assert.deepEqual(short(r.order.items), ["1/39/أسود ×1 ₪100.00", "2/38/بني ×1 ₪200.00", "3/36/وردي ×2 ₪80.00"]);
  assert.equal(r.difference, 220); assert.equal(r.order.totalAmount, "440.00"); assert.equal(r.order.subtotalAmount, "460.00"); // the ₪20 off stays
  assert.deepEqual(r.events.map((e) => [e.from.productId, e.priceDifference, e.swappedAt]), [[1, "0.00", AT], [3, "120.00", AT], [4, "100.00", AT]]);
  assert.deepEqual(swapsTogether([{ swappedAt: "2026-12-24T00:00:00.000Z" }, ...r.events]).map((g) => g.length), [1, 3]);
  assert.equal(r.products.get(4)!.sheet.stockQuantity, 3); assert.equal(r.left(3, "وردي", "36"), 4); // one came back, two went out
  // The day's drawer hears about all of it, once.
  assert.equal(laterMoves(r.order).reduce((s, m) => s + m.cash, 0), 220);
  const kept = posSale(r.order); assert.ok(Math.abs(kept.net - 440) < 0.01 && kept.units === 4);
}

// She takes the size that is only free because of what she returns in the same swap.
{
  const order = sale([line(1, 100, "37", "أسود"), line(2, 200, "38", "بني")]);
  const r = run(order, [ask(order, 0, [{ productId: 1, size: "39", color: "أسود" }]), ask(order, 1, [{ productId: 1, size: "37", color: "أسود" }])]);
  assert.deepEqual(short(r.order.items), ["1/39/أسود ×1 ₪100.00", "1/37/أسود ×1 ₪100.00"]);
  assert.equal(r.left(1, "أسود", "37"), 0); assert.equal(r.difference, -100);
}

// Two pairs for one dearer pair: nothing is taken for the second one.
{
  const order = sale([line(1, 100, "37", "أسود"), line(3, 80, "36", "وردي")]);
  const r = run(order, [ask(order, 0, [{ productId: 2, size: "38", color: "بني" }]), ask(order, 1, [])]);
  assert.deepEqual(short(r.order.items), ["2/38/بني ×1 ₪200.00"]); assert.equal(r.difference, 20);
  assert.deepEqual([r.events[1].to, r.events[1].toItems, r.events[1].priceDifference], [null, [], "-80.00"]);
  assert.throws(() => run(order, [ask(order, 0, []), ask(order, 1, [])]), /SWAP_NO_REPLACEMENT/);
}

// Some of a line's pieces; and a piece the invoice already has at that price stays on one line.
{
  const order = sale([line(1, 100, "38", "أسود", 3), line(1, 100, "39", "أسود")]);
  const r = run(order, [ask(order, 0, [{ productId: 1, size: "39", color: "أسود" }], 1)]);
  assert.deepEqual(short(r.order.items), ["1/38/أسود ×2 ₪100.00", "1/39/أسود ×2 ₪100.00"]);
  const both = sale([line(1, 100, "38", "أسود"), line(3, 80, "36", "وردي")]);
  assert.deepEqual(short(run(both, [ask(both, 0, [{ productId: 2, size: "38", color: "بني" }]), ask(both, 1, [{ productId: 2, size: "38", color: "بني" }])]).order.items), ["2/38/بني ×2 ₪200.00"]);
}

// How the difference moves: the way the till says, on a delivery the way it is paid.
{
  const order = sale([line(1, 100, "37", "أسود"), line(3, 80, "36", "وردي")], { paymentMethod: "card", cashAmount: null, cardAmount: "180.00" });
  const swaps = [ask(order, 0, [{ productId: 3, size: "36", color: "وردي" }]), ask(order, 1, [{ productId: 4 }])];
  const r = run(order, swaps, "cash"); assert.equal(r.difference, -40);
  assert.deepEqual(invoicePaid(r.order), { cash: -40, card: 180 }); assert.ok(r.events.every((e) => e.paidBy === "cash"));
  assert.deepEqual(laterMoves(r.order).reduce((s, m) => [s[0] + m.cash, s[1] + m.card], [0, 0]), [-40, 0]);
  const delivery = { ...order, saleChannel: "delivery" }, d = run(delivery, swaps, "cash");
  assert.deepEqual(invoicePaid(d.order), { cash: 0, card: 140 }); assert.ok(d.events.every((e) => !e.paidBy)); assert.deepEqual(laterMoves(d.order), []);
}

// What is refused, and why.
{
  const order = sale([line(1, 100, "38", "أسود", 2), line(3, 80, "36", "وردي")]);
  const to = (productId: number, size?: string, color?: string, quantity?: number) => [{ productId, size, color, quantity }];
  const refused = (swaps: SwapRequest[], why: RegExp, o: any = order) => assert.throws(() => run(o, swaps), why);
  refused([ask(order, 0, to(1, "38", "أسود"))], /SWAP_SAME_ITEM/);
  refused([ask(order, 0, to(1, "39", "أسود"), 3)], /SWAP_BAD_QUANTITY/);
  refused([ask(order, 0, to(1, "39", "أسود")), ask(order, 0, to(1, "39", "أسود"))], /SWAP_BAD_QUANTITY/);
  refused([{ ...ask(order, 0, to(1, "39", "أسود")), expected: { productId: 1, size: "37", color: "أسود" } }], /SWAP_ITEM_CHANGED/);
  refused([{ ...ask(order, 1, to(4)), itemIndex: 9 }], /SWAP_ITEM_CHANGED/);
  refused([ask(order, 0, to(99))], /SWAP_PRODUCT_NOT_FOUND/);
  refused([ask(order, 0, to(2, "38", "أحمر"))], /SWAP_COLOR_REQUIRED/);
  refused([ask(order, 0, to(2, undefined, "بني"))], /SWAP_SIZE_REQUIRED/);
  refused([ask(order, 0, to(2, "39", "بني"))], /STOCK_ERROR:0\|بوت · 39 · بني/);
  // Each of the two alone is in stock; both are one too many.
  refused([ask(order, 0, to(1, "39", "أسود")), ask(order, 1, to(1, "39", "أسود"))], /STOCK_ERROR:0\|كعب · 39 · أسود/);
  refused([ask(order, 0, to(1, "39", "أسود"))], /SWAP_CANCELLED/, { ...order, cancelledAt: AT });
  refused([ask(order, 0, to(1, "39", "أسود"), 2)], /SWAP_ITEM_RETURNED/, { ...order, returnHistory: [{ returnedAt: AT, amount: "100", items: [{ productId: 1, size: "38", color: "أسود", quantity: 1 }] }] });
}

console.log("swaps on an invoice: all checks passed");
