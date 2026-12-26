/** An invoice put right after the sale: its lines, its money, the stock, and what is noted of it. */
import assert from "node:assert/strict";
import { invoiceRevision, planReturn, planReturnUndo, stockSheet, type StockSheet } from "../shared/posReturn";
import { invoicePaid, laterMoves, posSale } from "../shared/posMath";
import { canEditInvoice, planEdit, type EditItem, type EditRequest } from "../shared/posEdit";
import { planSwap, type SwapProduct } from "../shared/posSwap";

const AT = "2026-12-26T10:00:00.000Z";
/** A small shop: heels (1), boots (2) and sandals (3) by colour and size, a bag (4) with neither, slippers (5) by size alone. */
const shop = () => {
  const colours = (inv: Record<string, Record<string, number>>) => Object.entries(inv).map(([name, sizeInventory]) => ({ name, sizes: Object.keys(sizeInventory), sizeInventory }));
  const make = (name: string, price: string, discountPrice: string | null, product: any): SwapProduct => ({ name, price, discountPrice, barcode: null, sheet: stockSheet(product) });
  return new Map<number, SwapProduct>([
    [1, make("كعب", "100", null, { colorVariants: colours({ أسود: { "37": 0, "38": 2, "39": 1 }, بيج: { "37": 1, "38": 0 } }) })],
    [2, make("بوت", "250", "200", { colorVariants: colours({ بني: { "38": 3, "39": 0 } }) })],
    [3, make("صندل", "80", null, { colorVariants: colours({ وردي: { "36": 5 } }) })],
    [4, make("شنطة", "60", null, { stockQuantity: 2 })],
    [5, make("شبشب", "40", null, { sizes: ["37", "38"], sizeInventory: { "37": 1, "38": 4 }, stockQuantity: 5 })],
  ]);
};
const line = (productId: number, price: number, size?: string, color?: string, quantity = 1, more: any = {}) => ({ productId, name: `#${productId}`, barcode: null, price: price.toFixed(2), quantity, ...(size ? { size } : {}), ...(color ? { color } : {}), ...more });
const sale = (items: any[], more: any = {}) => {
  const sum = items.reduce((s, it) => s + parseFloat(it.price) * it.quantity, 0), total = more.totalAmount ?? (sum - parseFloat(more.discountAmount ?? "0")).toFixed(2);
  return { id: 7, items, saleChannel: "store", paymentMethod: "cash", subtotalAmount: sum.toFixed(2), discountAmount: null, totalAmount: total, cashAmount: total, cardAmount: null, note: null, createdAt: "2026-12-24T10:00:00.000Z", sellerName: "سارة", swapHistory: [], pieceReturns: [], editHistory: [], ...more };
};
/** The invoice as it is: what a window that changed nothing would send. */
const asIs = (order: any): EditRequest => ({
  items: order.items.map((it: any, index: number): EditItem => ({ index, productId: it.productId, size: it.size, color: it.color, quantity: it.quantity, price: it.price, newSize: it.newSize })),
  discount: order.discountAmount ?? 0, method: order.paymentMethod, cash: invoicePaid(order).cash, delivery: order.saleChannel === "delivery", note: order.note ?? "",
});
const run = (order: any, change: (ask: EditRequest) => Partial<EditRequest> | void, products = shop()) => {
  const ask = asIs(order), wanted = { ...ask, ...(change(ask) || {}) };
  const { set, event } = planEdit(order, wanted, (id) => products.get(id), { at: AT, id: 1, name: "أحمد", role: "admin" });
  const left = (id: number, color: string, size: string) => { const sheet = products.get(id)!.sheet as StockSheet; return color ? sheet.colorVariants.find((v) => v.name === color).sizeInventory[size] : sheet.sizeInventory[size]; };
  return { order: { ...order, ...set } as any, event, left, products };
};
const short = (items: any[]) => items.map((it) => `${it.productId}/${it.size ?? "-"}/${it.color ?? "-"} ×${it.quantity} ₪${it.price}`);
const fails = (order: any, change: (ask: EditRequest) => Partial<EditRequest> | void, code: string | RegExp, products = shop()) => {
  const before = JSON.stringify(Array.from(products));
  assert.throws(() => run(order, change, products), (err: any) => (typeof code === "string" ? err.message === code : code.test(err.message)) || (console.error("got", err.message, "expected", code), false));
  return before;
};

// The wrong size was rung up: the invoice says the right one, the two sizes trade places in stock, and no money moves.
{
  const order = sale([line(1, 90, "38", "أسود"), line(3, 80, "36", "وردي")], { cashAmount: "200.00" });
  const r = run(order, (ask) => { ask.items[0].size = "39"; });
  assert.deepEqual(short(r.order.items), ["1/39/أسود ×1 ₪90.00", "3/36/وردي ×1 ₪80.00"]);
  assert.deepEqual([r.left(1, "أسود", "38"), r.left(1, "أسود", "39")], [3, 0]);
  assert.deepEqual([r.order.totalAmount, r.order.cashAmount, r.order.sellerName, r.order.createdAt], ["170.00", "200.00", "سارة", order.createdAt]); // what she handed over stays on the receipt
  assert.deepEqual(r.event.pieces, [{ from: { productId: 1, name: "#1", size: "38", color: "أسود", price: "90.00", quantity: 1 }, to: { productId: 1, name: "#1", size: "39", color: "أسود", price: "90.00", quantity: 1 } }]);
  assert.ok(!r.event.payment && !r.event.discount && !r.event.note && !r.event.delivery);
  assert.deepEqual([r.event.byName, r.event.at, r.order.editHistory.length, r.order.swapHistory.length], ["أحمد", AT, 1, 0]);
  assert.equal(laterMoves(r.order).length, 0); // it is no exchange: the day's drawer hears nothing of it
  assert.equal(invoiceRevision(r.order), invoiceRevision(order) + 1);
}

// Another colour, one piece fewer, another price and a discount, all at once: the sales follow.
{
  const order = sale([line(1, 100, "37", "أسود", 2), line(2, 200, "38", "بني")]);
  const r = run(order, (ask) => { Object.assign(ask.items[0], { color: "بيج", quantity: 1, price: "95.5" }); return { discount: "10" }; });
  assert.deepEqual(short(r.order.items), ["1/37/بيج ×1 ₪95.50", "2/38/بني ×1 ₪200.00"]);
  assert.deepEqual([r.order.subtotalAmount, r.order.discountAmount, r.order.totalAmount, r.order.cashAmount, r.order.cardAmount], ["295.50", "10.00", "285.50", "285.50", "0.00"]);
  assert.deepEqual([r.left(1, "أسود", "37"), r.left(1, "بيج", "37")], [2, 0]);
  const now = posSale(r.order); assert.ok(Math.abs(now.net - 285.5) < 0.01 && now.units === 2 && Math.abs(now.keptCash - 285.5) < 0.01);
  assert.deepEqual([r.event.totalBefore, r.event.totalAfter, r.event.discount], ["400.00", "285.50", { from: "0.00", to: "10.00" }]);
  // Its discount is taken off again, and it is as it was, but for the piece that is still missing.
  const back = run(r.order, () => ({ discount: 0 }), r.products);
  assert.deepEqual([back.order.discountAmount, back.order.totalAmount, back.order.editHistory.length], [null, "295.50", 2]);
}

// A piece that was not sold is taken off, and one that was forgotten is put on.
{
  const order = sale([line(1, 100, "38", "أسود"), line(4, 60)]);
  const r = run(order, (ask) => ({ items: [ask.items[0], { productId: 3, size: "36", color: "وردي", quantity: 2, price: 80 }] }));
  assert.deepEqual(short(r.order.items), ["1/38/أسود ×1 ₪100.00", "3/36/وردي ×2 ₪80.00"]);
  assert.deepEqual([r.order.items[1].name, r.order.totalAmount], ["صندل", "260.00"]);
  assert.deepEqual([r.products.get(4)!.sheet.stockQuantity, r.left(3, "وردي", "36"), r.left(1, "أسود", "38")], [3, 3, 2]);
  assert.deepEqual(r.event.pieces.map((p) => [p.from?.productId, p.to?.productId]), [[4, undefined], [undefined, 3]]);
}

// The wrong product was rung up: the line is the right one, in its place, and the invoice notes one for the other.
{
  const order = sale([line(1, 100, "38", "أسود", 1, { barcode: "111" }), line(4, 60)], { cashAmount: "200.00" });
  const r = run(order, (ask) => { Object.assign(ask.items[0], { productId: 2, size: "38", color: "بني", price: 200 }); });
  assert.deepEqual(short(r.order.items), ["2/38/بني ×1 ₪200.00", "4/-/- ×1 ₪60.00"]);
  assert.deepEqual([r.order.items[0].name, r.order.items[0].barcode, r.order.totalAmount, r.order.cashAmount], ["بوت", null, "260.00", "260.00"]); // its own name and barcode
  assert.deepEqual([r.left(1, "أسود", "38"), r.left(2, "بني", "38"), r.products.get(4)!.sheet.stockQuantity], [3, 2, 2]);
  assert.deepEqual(r.event.pieces.map((p) => [p.from?.productId, p.to?.productId]), [[1, 2]]);
  // Two of them, of which one is there: nothing moves.
  fails(order, (ask) => { Object.assign(ask.items[0], { productId: 1, size: "39", quantity: 2 }); }, "STOCK_ERROR:1|كعب · 39 · أسود");
  // Another product in the size that line 2 gives back: the two lines trade places.
  const both = sale([line(1, 100, "37", "أسود"), line(5, 40, "37")]), t = run(both, (ask) => { const [a, b] = ask.items; return { items: [{ ...b, index: a.index }, { ...a, index: b.index }] }; });
  assert.deepEqual(short(t.order.items), ["5/37/- ×1 ₪40.00", "1/37/أسود ×1 ₪100.00"]);
  assert.deepEqual([t.left(1, "أسود", "37"), t.left(5, "", "37")], [0, 1]);
}

// More of a piece: only the ones that came on top leave the stock, and never more than there are.
{
  const order = sale([line(1, 100, "38", "أسود")]);
  assert.equal(run(order, (ask) => { ask.items[0].quantity = 3; }).left(1, "أسود", "38"), 0);
  fails(order, (ask) => { ask.items[0].quantity = 4; }, "STOCK_ERROR:2|كعب · 38 · أسود");
  fails(order, (ask) => { ask.items[0].size = "37"; }, "STOCK_ERROR:0|كعب · 37 · أسود");
}

// The two sizes of two lines were mixed up: each is there because of the other one.
{
  const order = sale([line(1, 100, "37", "أسود"), line(1, 90, "39", "أسود")]);
  const r = run(order, (ask) => { ask.items[0].size = "39"; ask.items[1].size = "37"; });
  assert.deepEqual(short(r.order.items), ["1/39/أسود ×1 ₪100.00", "1/37/أسود ×1 ₪90.00"]);
  assert.deepEqual([r.left(1, "أسود", "37"), r.left(1, "أسود", "39")], [0, 1]);
}

// The same piece twice at one price becomes one line; at two prices it stays two.
{
  const order = sale([line(1, 100, "38", "أسود"), line(1, 100, "39", "أسود")]);
  assert.deepEqual(short(run(order, (ask) => { ask.items[1].size = "38"; }).order.items), ["1/38/أسود ×2 ₪100.00"]);
  assert.deepEqual(short(run(order, (ask) => { ask.items[1].size = "38"; ask.items[1].price = 80; }).order.items), ["1/38/أسود ×1 ₪100.00", "1/38/أسود ×1 ₪80.00"]);
}

// A size the shop had none of, sold all the same: nothing left the stock then, so nothing goes back now.
{
  const order = sale([line(1, 100, "41", "أسود", 1, { newSize: true })]);
  const products = shop(); (products.get(1)!.sheet as StockSheet).colorVariants[0].sizeInventory["41"] = 0;
  const r = run(order, (ask) => { ask.items[0].size = "38"; ask.items[0].newSize = false; }, products);
  assert.deepEqual([r.left(1, "أسود", "41"), r.left(1, "أسود", "38"), r.order.items[0].newSize], [0, 1, undefined]);
  // And the other way: she sold a 41 that is on no shelf. It stands on the product with none left.
  const other = run(sale([line(1, 100, "38", "أسود")]), (ask) => { ask.items[0].size = "41"; ask.items[0].newSize = true; });
  assert.deepEqual([other.left(1, "أسود", "41"), other.left(1, "أسود", "38"), other.order.items[0].newSize], [0, 3, true]);
  assert.ok(other.products.get(1)!.sheet.colorVariants[0].sizes.includes("41"));
  // Changing its price alone moves no stock.
  assert.equal(run(other.order, (ask) => { ask.items[0].price = 70; }, other.products).left(1, "أسود", "41"), 0);
  fails(sale([line(1, 100, "38", "أسود")]), (ask) => { ask.items[0].size = "41"; }, "EDIT_SIZE_REQUIRED");
}

// Paid by card, not in cash; in two parts; and one part of nothing is one way.
{
  const order = sale([line(2, 200, "38", "بني")]);
  const card = run(order, () => ({ method: "card" }));
  assert.deepEqual([card.order.paymentMethod, card.order.cashAmount, card.order.cardAmount, card.event.pieces.length], ["card", "0.00", "200.00", 0]);
  assert.deepEqual(card.event.payment, { from: { method: "cash", cash: "200.00", card: "0.00" }, to: { method: "card", cash: "0.00", card: "200.00" } });
  const both = run(order, () => ({ method: "split", cash: "50" }));
  assert.deepEqual([both.order.paymentMethod, both.order.cashAmount, both.order.cardAmount], ["split", "50.00", "150.00"]);
  assert.deepEqual(invoicePaid(both.order), { cash: 50, card: 150 });
  assert.equal(run(order, () => ({ method: "split", cash: 0 })).order.paymentMethod, "card");
  fails(order, () => ({ method: "split", cash: 200 }), "EDIT_NOTHING"); // all of it in cash: as it was
  fails(order, () => ({ method: "split", cash: 201 }), "EDIT_BAD_PAYMENT");
  fails(order, () => ({ method: "split", cash: -1 }), "EDIT_BAD_PAYMENT");
}

// Paid by card, and in a swap 50 was handed back in cash: its cash stands below zero, and it can still be put right.
{
  const order = sale([line(1, 150, "38", "أسود")], { paymentMethod: "split", cashAmount: "-50.00", cardAmount: "200.00" });
  const r = run(order, (ask) => { ask.items[0].size = "39"; });
  assert.deepEqual([r.order.cashAmount, r.order.cardAmount, r.order.paymentMethod], ["-50.00", "200.00", "split"]);
  assert.deepEqual([run(order, (ask) => { ask.items[0].price = 140; return { cash: -60 }; }).order.cashAmount], ["-60.00"]);
}

// Sold in the shop and marked as a delivery by mistake, and a note that was wrong.
{
  const order = sale([line(3, 80, "36", "وردي")], { saleChannel: "delivery", deliveryRegion: "west", deliveryCity: "رام الله", deliveryCustomer: "ريم", note: "هدية" });
  const r = run(order, () => ({ delivery: false, note: " " }));
  assert.deepEqual([r.order.saleChannel, r.order.deliveryCity, r.order.deliveryCustomer, r.order.note], ["store", null, null, null]);
  assert.deepEqual([r.event.delivery, r.event.note], [{ from: true, to: false }, { from: "هدية", to: "" }]);
  assert.ok(!("deliveryPhone" in r.order));
  assert.equal(run(r.order, () => ({ delivery: true })).order.saleChannel, "delivery");
}

// A product with sizes and no colours, and one with neither.
{
  const r = run(sale([line(5, 40, "38"), line(4, 60)]), (ask) => { ask.items[0].size = "37"; ask.items[1].quantity = 3; });
  assert.deepEqual([r.left(5, "", "37"), r.left(5, "", "38"), r.products.get(4)!.sheet.stockQuantity], [0, 5, 0]);
}

// A product that is no longer in the shop: its price and its number can be put right, a new size of it cannot.
{
  const order = sale([line(99, 100, "38", "أسود", 2)]);
  const r = run(order, (ask) => { ask.items[0].quantity = 1; ask.items[0].price = 90; });
  assert.deepEqual(short(r.order.items), ["99/38/أسود ×1 ₪90.00"]);
  fails(order, (ask) => { ask.items[0].size = "39"; }, "EDIT_PRODUCT_NOT_FOUND");
  fails(order, (ask) => { ask.items[0].quantity = 3; }, "EDIT_PRODUCT_NOT_FOUND");
}

// What it refuses.
{
  const order = sale([line(1, 100, "38", "أسود"), line(3, 80, "36", "وردي")]);
  fails(order, () => {}, "EDIT_NOTHING");
  fails(order, () => ({ items: [] }), "EDIT_EMPTY");
  fails(order, () => ({ discount: 181 }), "EDIT_BAD_DISCOUNT");
  fails(order, () => ({ discount: -1 }), "EDIT_BAD_DISCOUNT");
  fails(order, (ask) => { ask.items[0].quantity = 0; }, "EDIT_BAD_QUANTITY");
  fails(order, (ask) => { ask.items[0].quantity = 1.5; }, "EDIT_BAD_QUANTITY");
  fails(order, (ask) => { ask.items[0].price = "abc"; }, "EDIT_BAD_PRICE");
  fails(order, (ask) => { ask.items[0].price = -5; }, "EDIT_BAD_PRICE");
  fails(order, (ask) => { ask.items[0].color = "أزرق"; }, "EDIT_COLOR_REQUIRED");
  fails(order, (ask) => { ask.items[0].size = ""; }, "EDIT_SIZE_REQUIRED");
  fails(order, (ask) => ({ items: [ask.items[0], ask.items[0]] }), "EDIT_CHANGED");
  fails(order, (ask) => { ask.items[0].productId = 2; }, "EDIT_COLOR_REQUIRED"); // another product has colours of its own
  fails(order, (ask) => { ask.items[0].productId = 99; }, "EDIT_PRODUCT_NOT_FOUND");
  fails(order, (ask) => { ask.items[0].index = 9; }, "EDIT_CHANGED");
  fails({ ...order, cancelledAt: AT }, () => ({ discount: 5 }), "EDIT_CANCELLED");
  fails({ ...order, exchangeHistory: [{ exchangedAt: AT, returnedItems: [line(1, 100, "38", "أسود")] }] }, () => ({ discount: 5 }), "EDIT_LINKED");
  fails({ ...order, note: "فاتورة تبديل" }, () => ({ discount: 5 }), "EDIT_LINKED");
  fails({ ...order, returnHistory: [{ returnedAt: AT, items: [line(3, 80, "36", "وردي")], amount: "80" }] }, () => ({ discount: 5 }), "EDIT_LINKED");
  assert.equal(canEditInvoice(order), true); assert.equal(canEditInvoice({ ...order, cancelledAt: AT }), false);
}

// Everything free: the total is nothing, however it was said to be paid.
{
  const r = run(sale([line(3, 80, "36", "وردي")]), () => ({ discount: 80, method: "split", cash: 0 }));
  assert.deepEqual([r.order.totalAmount, r.order.paymentMethod, posSale(r.order).net], ["0.00", "cash", 0]);
}

// Together with the rest: a swap, then a correction, then a piece that comes back, then that undone.
{
  const products = shop(), by = { at: "2026-12-25T10:00:00.000Z", id: 1, name: "سارة", role: "employee" };
  const order = sale([line(1, 100, "38", "أسود"), line(3, 80, "36", "وردي", 2)]);
  const swapped = { ...order, ...planSwap(order, [{ itemIndex: 0, expected: { productId: 1, size: "38", color: "أسود" }, quantity: 1, replacements: [{ productId: 2, size: "38", color: "بني" }] }], (id) => products.get(id), by).set } as any;
  assert.equal(swapped.totalAmount, "360.00");
  const edited = run(swapped, (ask) => { ask.items[0].price = 180; return { discount: 20 }; }, products).order;
  assert.deepEqual([edited.totalAmount, edited.swapHistory.length, laterMoves(edited).length], ["320.00", 1, 1]); // the swap's own money stays where it was
  const plan = planReturn(edited, [{ index: 1, quantity: 1 }]);
  assert.equal(plan.amount, (80 - (20 * 80) / 340).toFixed(2));
  const returned = { ...edited, ...plan.set, pieceReturns: [{ at: AT, whole: false, items: plan.items, amount: plan.amount, card: plan.card, discount: plan.discount }] } as any;
  assert.equal(canEditInvoice(returned), true); // it can be put right afterwards too
  const undone = { ...returned, ...planReturnUndo(returned).set } as any;
  assert.deepEqual([undone.totalAmount, short(undone.items)], [edited.totalAmount, short(edited.items)]);
  assert.equal(invoiceRevision({ ...returned }), 3);
}

console.log("Correcting an invoice: all checks passed");
