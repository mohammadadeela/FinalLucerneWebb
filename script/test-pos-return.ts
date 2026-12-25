import assert from "node:assert/strict";
import { invoiceDiscount, invoiceLines, invoicePaid, invoiceTotal, isDeliverySale, isPosCancelled, laterMoves, posSale } from "../shared/posMath";
import {
  hasExchangeInvoice, movedTotals, planReturn, planReturnUndo, putBack, standingReturns, stockFields, stockSheet, takeOut, type PaidBy, type PieceReturn, type ReturnRequest,
} from "../shared/posReturn";

/* Pieces that come back to the till (a delivery nobody took, a return at the shop), and what an invoice
   is worth: the invoice, the stock and the reports.
   Run with: node_modules/.bin/tsx script/test-pos-return.ts */

// The reports' own sums are used below, with orders made up here: the file wants a database's
// address to load, and none is opened.
process.env.DATABASE_URL ||= "postgres://nobody:nothing@127.0.0.1:5432/none";
const { buildDataset, posOrderRow } = await import("../server/reports");

const line = (productId: number, price: number, quantity = 1, size = "38", color = "أسود") => ({ productId, name: `حذاء ${productId}`, barcode: null, quantity, price: price.toFixed(2), size, color });
const sale = (items: any[], more: Record<string, unknown> = {}) => {
  const sum = items.reduce((s, i) => s + parseFloat(i.price) * i.quantity, 0);
  const off = Number(more.discountAmount ?? 0);
  return { id: 1, saleChannel: "delivery", paymentMethod: "cash", items, subtotalAmount: sum.toFixed(2), totalAmount: (sum - off).toFixed(2), cashAmount: (sum - off).toFixed(2), cardAmount: null, createdAt: "2026-12-20T10:00:00.000Z", ...more } as any;
};
const code = (run: () => unknown) => { try { run(); } catch (e: any) { return e.message; } return "nothing was refused"; };
/** What the server writes: the fields on the invoice, and the return in its list. */
const apply = (order: any, wanted?: ReturnRequest[], paidBy?: PaidBy) => {
  const plan = planReturn(order, wanted, paidBy);
  const event: PieceReturn = { at: "2026-12-21T10:00:00.000Z", whole: plan.whole, items: plan.items, amount: plan.amount, card: plan.card, discount: plan.discount };
  return { ...order, ...plan.set, ...(plan.whole ? { cancelledAt: event.at } : {}), pieceReturns: [...(order.pieceReturns ?? []), event] };
};
const undo = (order: any) => {
  const { position, set } = planReturnUndo(order);
  return { ...order, ...set, pieceReturns: order.pieceReturns.map((r: any, i: number) => (i === position ? { ...r, undoneAt: "2026-12-22T10:00:00.000Z" } : r)) };
};
const money = (o: any) => [o.totalAmount, o.subtotalAmount, o.discountAmount ?? null, o.cashAmount ?? null, o.cardAmount ?? null];

/* ── The whole order came back: cancelled, with its lines and its total still to be read ── */
{
  const order = sale([line(1, 119), line(2, 139, 2, "31")], { discountAmount: "20.00" });
  const plan = planReturn(order);
  assert.equal(plan.whole, true);
  assert.equal(plan.pieces, 3);
  assert.equal(plan.amount, "377.00");
  assert.deepEqual(plan.set, {});
  const after = apply(order);
  assert.ok(isPosCancelled(after));
  assert.deepEqual(after.items, order.items);
  assert.deepEqual(money(after), money(order));
  // Pressed twice, it is refused, not taken in again.
  assert.equal(code(() => planReturn(after)), "RETURN_CANCELLED");
  const again = undo(after);
  assert.ok(!isPosCancelled(again));
  assert.equal(standingReturns(again).length, 0);
  assert.equal(code(() => planReturnUndo(again)), "RETURN_NONE");
  // Saying every piece by hand is the same as "all of it".
  assert.equal(planReturn(order, [{ index: 0, quantity: 1 }, { index: 1, quantity: 2 }]).whole, true);
}

/* ── She kept a part: the pieces that came back leave with their share of the discount ── */
{
  const order = sale([line(1, 100), line(2, 200, 2, "31")], { discountAmount: "50.00" });
  assert.equal(order.totalAmount, "450.00");
  const after = apply(order, [{ index: 1, quantity: 1 }]);
  assert.ok(!isPosCancelled(after));
  assert.deepEqual(after.items.map((i: any) => [i.productId, i.quantity]), [[1, 1], [2, 1]]);
  assert.deepEqual(money(after), ["270.00", "300.00", "30.00", "270.00", null]);
  // Undone, the invoice is exactly what it was.
  const back = undo(after);
  assert.deepEqual(back.items, order.items);
  assert.deepEqual(money(back), money(order));

  // A line that is gone from the invoice comes back whole.
  const gone = apply(order, [{ index: 0, quantity: 1 }]);
  assert.deepEqual(gone.items.map((i: any) => i.productId), [2]);
  const home = undo(gone);
  assert.deepEqual(home.items.map((i: any) => [i.productId, i.quantity, i.size, i.price]).sort(), [[1, 1, "38", "100.00"], [2, 2, "31", "200.00"]]);
  assert.deepEqual(money(home), money(order));

  // First a part, then the rest: cancelled. Undone one at a time, the last one first.
  const rest = apply(after);
  assert.ok(isPosCancelled(rest));
  assert.equal(rest.pieceReturns[1].amount, "270.00");
  assert.deepEqual(rest.pieceReturns[1].items.map((i: any) => i.quantity), [1, 1]);
  const one = undo(rest);
  assert.ok(!isPosCancelled(one));
  assert.deepEqual(money(one), money(after));
  assert.deepEqual(money(undo(one)), money(order));
}

/* ── Agorot: nothing is lost to rounding, however the pieces come back ── */
for (const off of [0, 0.01, 7.77, 33.33, 99.99]) {
  const order = sale([line(1, 33.33), line(2, 66.67), line(3, 19.99, 3)], { discountAmount: off.toFixed(2) });
  let now = order;
  let left = 0;
  for (const wanted of [[{ index: 0, quantity: 1 }], [{ index: 1, quantity: 2 }]]) {
    now = apply(now, wanted);
    left += parseFloat(standingReturns(now).at(-1)!.amount);
    assert.ok(Math.abs(parseFloat(now.totalAmount) + left - parseFloat(order.totalAmount)) < 0.005, `discount ${off}`);
    const lines = now.items.reduce((s: number, i: any) => s + parseFloat(i.price) * i.quantity, 0);
    assert.ok(Math.abs(lines - parseFloat(now.discountAmount ?? "0") - parseFloat(now.totalAmount)) < 0.011, `discount ${off}: the lines less the discount are the total`);
    assert.equal(now.cashAmount, now.totalAmount);
  }
  assert.deepEqual(money(undo(undo(now))).slice(0, 2), money(order).slice(0, 2));
}

/* ── Paid by card, or part cash and part card ── */
{
  const card = sale([line(1, 100), line(2, 200)], { paymentMethod: "card", cashAmount: "0", cardAmount: "300.00" });
  assert.deepEqual(money(apply(card, [{ index: 0, quantity: 1 }])), ["200.00", "200.00", null, "0", "200.00"]);
  const split = sale([line(1, 100), line(2, 200)], { paymentMethod: "split", cashAmount: "60.00", cardAmount: "240.00" });
  assert.deepEqual(money(apply(split, [{ index: 0, quantity: 1 }])), ["200.00", "200.00", null, "0.00", "200.00"]);
}

/* ── What the "returns" button took in before is in stock already ── */
{
  const order = sale([line(1, 100, 2)], { returnHistory: [{ items: [{ productId: 1, size: "38", color: "أسود", quantity: 1 }] }] });
  assert.deepEqual(invoiceLines(order).map((l) => l.out), [1]);
  const plan = planReturn(order);
  assert.equal(plan.whole, true);
  assert.equal(plan.pieces, 1);
  assert.equal(code(() => planReturn(order, [{ index: 0, quantity: 2 }])), "RETURN_BAD_QUANTITY");
  // All of it came back that way: cancelling only takes it out of the sales.
  const all = sale([line(1, 100)], { returnHistory: [{ items: [{ productId: 1, size: "38", color: "أسود", quantity: 1 }] }] });
  assert.deepEqual([planReturn(all).whole, planReturn(all).pieces], [true, 0]);
}

/* ── What is refused ── */
{
  const order = sale([line(1, 100), line(2, 200)]);
  assert.equal(code(() => planReturn(order, [])), "RETURN_NOTHING");
  assert.equal(code(() => planReturn(order, [{ index: 0, quantity: 0 }])), "RETURN_NOTHING");
  for (const bad of [{ index: 5, quantity: 1 }, { index: 0, quantity: 2 }, { index: 0, quantity: -1 }, { index: 0, quantity: 0.5 }]) assert.equal(code(() => planReturn(order, [bad])), "RETURN_BAD_QUANTITY");
  assert.equal(code(() => planReturn(order, [{ index: 0, quantity: 1 }, { index: 0, quantity: 1 }])), "RETURN_BAD_QUANTITY");
  assert.ok(hasExchangeInvoice({ exchangeHistory: [{}] }) && hasExchangeInvoice({ note: "── فاتورة تبديل ──" }) && !hasExchangeInvoice(order));
  assert.equal(code(() => planReturn({ ...order, exchangeHistory: [{ returnedItems: [] }] })), "RETURN_EXCHANGED");
  assert.ok(isDeliverySale({ sale_channel: "delivery" }) && isPosCancelled({ cancelled_at: "2026-12-21" }) && !isPosCancelled(order));
}

/* ── Stock: what goes in comes out again, and a colour's sizes add up to the product ── */
{
  const product = { sizes: ["37", "38"], sizeInventory: { "37": 1, "38": 3 }, stockQuantity: 4, colorVariants: [{ name: "أسود", sizes: ["37", "38"], sizeInventory: { "37": 1, "38": 0 } }, { name: "بيج", sizes: ["38"], sizeInventory: { "38": 3 } }] };
  const sheet = stockSheet(product);
  assert.equal(putBack(sheet, { color: "أسود", size: "38", quantity: 2 }), 2);
  const fields: any = stockFields(sheet);
  assert.deepEqual(fields.sizeInventory, { "37": 1, "38": 5 });
  assert.equal(fields.stockQuantity, 6);
  assert.equal(fields.colorVariants[0].sizeInventory["38"], 2);
  assert.equal(product.colorVariants[0].sizeInventory["38"], 0, "the product itself is not touched");
  assert.equal(takeOut(sheet, { color: "أسود", size: "38", quantity: 2 }), 2);
  assert.equal((stockFields(sheet) as any).stockQuantity, 4);
  // Short: nothing is taken, and the number that is there is told.
  assert.equal(takeOut(sheet, { color: "أسود", size: "37", quantity: 2 }), 1);
  assert.equal((stockFields(sheet) as any).stockQuantity, 4);
  // A colour that was deleted since can't take the piece in; a size that was can.
  assert.equal(putBack(sheet, { color: "أحمر", size: "38", quantity: 1 }), 0);
  assert.equal(putBack(sheet, { color: "بيج", size: "41", quantity: 1 }), 1);
  assert.deepEqual((stockFields(sheet) as any).sizes, ["37", "38", "41"]);
  // Products with sizes and no colours, and with neither.
  const sized = stockSheet({ sizes: ["36"], sizeInventory: { "36": 0 }, stockQuantity: 0, colorVariants: [] });
  putBack(sized, { size: "36", quantity: 1 });
  assert.deepEqual(stockFields(sized), { sizeInventory: { "36": 1 }, sizes: ["36"], stockQuantity: 1 });
  const plain = stockSheet({ stockQuantity: 2 });
  putBack(plain, { quantity: 1 });
  assert.deepEqual(stockFields(plain), { stockQuantity: 3 });
}

/* ── Brought back to the shop: the same rules, and the money that goes back to the customer ── */
const near = (a: number, b: number, why = "") => assert.ok(Math.abs(a - b) < 0.006, `${why} ${a} is not ${b}`);
{
  const order = sale([line(1, 100), line(2, 200, 2, "31")], { saleChannel: "store", discountAmount: "50.00", cashAmount: "500.00" });
  assert.equal(invoiceTotal(order), 450);
  const plan = planReturn(order, [{ index: 0, quantity: 1 }]);
  assert.deepEqual([plan.whole, plan.amount, plan.card, plan.remaining], [false, "90.00", "0.00", "360.00"]);
  const after = apply(order, [{ index: 0, quantity: 1 }]);
  assert.deepEqual([posSale(after).units, posSale(after).kept], [2, 360]);
  const whole = apply(after);
  assert.ok(isPosCancelled(whole));
  assert.equal(whole.pieceReturns[1].amount, "360.00");
  assert.deepEqual([posSale(whole).units, posSale(whole).net, posSale(whole).kept], [0, 0, 0]);
  assert.deepEqual(money(undo(undo(whole))).slice(0, 3), money(order).slice(0, 3));

  // Part cash and part card: the cash goes back first, and undoing it puts both back as they were.
  const split = sale([line(1, 100), line(2, 200)], { saleChannel: "store", paymentMethod: "split", cashAmount: "60.00", cardAmount: "240.00" });
  const part = apply(split, [{ index: 0, quantity: 1 }]);
  assert.deepEqual([part.pieceReturns[0].amount, part.pieceReturns[0].card], ["100.00", "40.00"]);
  assert.deepEqual(money(undo(part)), money(split));
  assert.equal(planReturn(split).card, "240.00");
  const card = sale([line(1, 100), line(2, 200)], { saleChannel: "store", paymentMethod: "card", cashAmount: "0", cardAmount: "300.00" });
  assert.equal(planReturn(card, [{ index: 0, quantity: 1 }]).card, "100.00");
}

/* ── Invoices from before: what the old returns button took in is not sold ── */
{
  const back = (quantity: number) => ({ returnHistory: [{ returnedAt: "2026-12-21T09:00:00.000Z", amount: (90 * quantity).toFixed(2), items: [{ productId: 1, size: "38", color: "أسود", quantity, price: "90.00" }] }] });
  const order = sale([line(1, 100, 2), line(2, 200)], { saleChannel: "store", discountAmount: "40.00", ...back(1) });
  const sold = posSale(order);
  assert.equal(sold.units, 2);
  near(sold.net, 360 - 90); near(sold.kept, 270); near(sold.gross, 300);
  // The rest comes back now: only what is left is paid back.
  assert.equal(planReturn(order).amount, "270.00");
  // More was noted than there is (the button could be pressed again and again): never less than nothing.
  const twice = posSale({ ...order, ...back(5) });
  assert.equal(twice.units, 1); near(twice.net, 180);
}

/* ── An exchange made the old way, with a second invoice ── */
{
  const note = (credit: number, instead: number) => `── فاتورة تبديل ──\nالفاتورة الأصلية: #1\nرصيد المرتجع: ₪${credit.toFixed(2)}\nإجمالي القطع البديلة: ₪${instead.toFixed(2)}`;
  const first = (more = {}) => sale([line(1, 150), line(2, 200)], { saleChannel: "store", exchangeHistory: [{ returnedItems: [{ productId: 1, size: "38", color: "أسود", quantity: 1 }] }], ...more });
  const second = (price: number, more = {}) => sale([line(3, price)], { id: 2, saleChannel: "store", discountAmount: Math.min(150, price).toFixed(2), note: note(150, price), ...more });
  const both = (a: any, b: any) => { const find = (id: number) => [a, b].find((o) => o.id === id); return [posSale(a, find), posSale(b, find)]; };
  for (const [price, inTheTill] of [[150, 350], [180, 380], [100, 300]]) {
    const [one, two] = both(first(), second(price));
    assert.equal(one.units + two.units, 2);
    near(one.net + two.net, price + 200, "by the goods");
    near(one.kept + two.kept, inTheTill, "by the money");
    near(two.net, price, "the new piece sold for its price, not for the difference");
    near(one.cash + one.card, one.net); near(two.cash + two.card, two.net); near(two.keptCash + two.keptCard, two.kept);
  }
  // Paid by card the first time: the new piece was paid by card, but for the difference in cash.
  const [, two] = both(first({ paymentMethod: "card", cashAmount: "0", cardAmount: "350.00" }), second(180));
  near(two.card, 150); near(two.cash, 30);
}

/* ── Totals of invoices saved in the ways of before ── */
{
  const old = { subtotalAmount: null, discountAmount: null };
  // The discount was not saved: it is what the money is short of the pieces.
  const short = { ...sale([line(1, 100)]), ...old, totalAmount: "80.00", cashAmount: "100.00" };
  assert.deepEqual([invoiceDiscount(short), invoiceTotal(short)], [20, 80]);
  const card = { ...sale([line(1, 100)]), ...old, paymentMethod: "card", cashAmount: null, cardAmount: "75.00" };
  assert.deepEqual([invoiceDiscount(card), invoiceTotal(card)], [25, 100 - 25]);
  // The total was saved without its discount.
  assert.equal(invoiceTotal({ ...sale([line(1, 100)]), discountAmount: "10.00", totalAmount: "100.00" }), 90);
  // Cash and card that don't add up to the total are taken in their proportion.
  const split = invoicePaid({ ...sale([line(1, 100)]), paymentMethod: "split", cashAmount: "60.00", cardAmount: "60.00", discountAmount: "10.00", totalAmount: "90.00" });
  near(split.cash, 45); near(split.card, 45);
  // Keys as the database writes them, and a line with no number on it.
  assert.equal(posSale({ sale_channel: "store", total_amount: "50", payment_method: "cash", items: [{ product_id: 1, price: "50" }] }).units, 1);
}

/* ── Money that moved after the day of the sale (the day's drawer) ── */
{
  const order = sale([line(1, 100), line(2, 200)], { saleChannel: "store", swapHistory: [
    { swappedAt: "2026-12-21T08:00:00.000Z", quantity: 1, from: { productId: 2, price: "200.00" }, priceDifference: "-30.00" },
    { swappedAt: "2026-12-21T09:00:00.000Z", quantity: 1, from: { productId: 1, price: "100.00" }, priceDifference: "0.00" },
  ] });
  const after = apply(order, [{ index: 0, quantity: 1 }]);
  assert.deepEqual(laterMoves(after).map((m) => [m.kind, m.cash, m.card, m.products.map((p) => p.id)]), [["swap", -30, 0, [2]], ["return", -100, 0, [1]]]);
  // A return that was undone moved nothing, and a delivery's money is with the courier.
  assert.equal(laterMoves(undo(after)).length, 1);
  assert.equal(laterMoves({ ...after, saleChannel: "delivery" }).length, 0);
  const byCard = apply({ ...sale([line(1, 100), line(2, 200)], { saleChannel: "store" }), paymentMethod: "card", cashAmount: "0", cardAmount: "300.00" }, [{ index: 0, quantity: 1 }]);
  assert.deepEqual(laterMoves(byCard).map((m) => [m.cash, m.card]), [[0, -100]]);
}

/* ── Money that moves another way than the invoice was paid ── */
{
  const paid = (order: any) => [order.paymentMethod, order.totalAmount, order.cashAmount ?? null, order.cardAmount ?? null];
  const lines = [line(1, 100), line(2, 200)];
  const card = { ...sale(lines, { saleChannel: "store" }), paymentMethod: "card", cashAmount: null, cardAmount: "300.00" };
  // Paid by card, given back in cash: the machine keeps its 300 and the drawer is 100 short.
  const inCash = apply(card, [{ index: 0, quantity: 1 }], "cash");
  assert.deepEqual(paid(inCash), ["split", "200.00", "-100.00", "300.00"]);
  assert.deepEqual([posSale(inCash).keptCash, posSale(inCash).keptCard, posSale(inCash).net], [-100, 300, 200]);
  assert.deepEqual(laterMoves(inCash).map((m) => [m.cash, m.card]), [[-100, 0]]);
  // Undone, it is what it was: all of it on the card.
  assert.deepEqual(paid(undo(inCash)), ["card", "300.00", "0.00", "300.00"]);
  // The rest comes back too, in cash as well: the event says so, for the day's count.
  const whole = planReturn(inCash, undefined, "cash");
  assert.deepEqual([whole.whole, whole.amount, whole.card], [true, "200.00", "0.00"]);
  // The way it was paid is the way it goes back when nobody says otherwise.
  assert.deepEqual(paid(apply(card, [{ index: 0, quantity: 1 }])), ["card", "200.00", null, "200.00"]);
  // Cash and card: all of it in cash, or cash first and then the card.
  const both = { ...sale(lines, { saleChannel: "store" }), paymentMethod: "split", cashAmount: "50.00", cardAmount: "250.00" };
  assert.deepEqual(paid(apply(both, [{ index: 0, quantity: 1 }], "cash")), ["split", "200.00", "-50.00", "250.00"]);
  assert.deepEqual(paid(apply(both, [{ index: 0, quantity: 1 }])), ["split", "200.00", "0.00", "200.00"]);
  assert.deepEqual(paid(undo(apply(both, [{ index: 0, quantity: 1 }]))), ["split", "300.00", "50.00", "250.00"]);
  // A dearer piece in an exchange: 50 more on the card of a cash invoice, and in cash on one paid by card.
  const cash = sale(lines, { saleChannel: "store" });
  assert.deepEqual(movedTotals(cash, 5000, "card"), { totalAmount: "350.00", paymentMethod: "split", cashAmount: "300.00", cardAmount: "50.00" });
  assert.deepEqual(movedTotals(card, 5000, "cash"), { totalAmount: "350.00", paymentMethod: "split", cashAmount: "50.00", cardAmount: "300.00" });
  assert.deepEqual(movedTotals(cash, 5000, "cash"), movedTotals(cash, 5000), "the same way changes nothing");
  // Moved there and back, it is one way again.
  assert.equal(movedTotals({ ...cash, ...movedTotals(cash, 5000, "card") }, -5000, "card").paymentMethod, "cash");
  // Whatever way it goes, cash and card add up to the total.
  for (const order of [cash, card, both]) for (const by of [-30000, -12345, -50, 0, 50, 20000]) for (const paidBy of [undefined, "cash", "card"] as const) {
    const after = invoicePaid({ ...order, ...movedTotals(order, by, paidBy) });
    near(after.cash + after.card, Math.max(0, 300 + by / 100));
  }
}

/* ── The reports: a cancelled order is no sale at all ── */
{
  const products = [{ id: 1, name: "a", price: 100, cost: 40, categoryId: 1, categoryIds: [1], stock: 5, image: null, barcode: null }, { id: 2, name: "b", price: 200, cost: 80, categoryId: 1, categoryIds: [1], stock: 5, image: null, barcode: null }];
  const report = (orders: any[]) => {
    const rows = orders.map(posOrderRow).filter((o): o is NonNullable<typeof o> => !!o);
    const ds = buildDataset({ products, categories: [], webOrders: [], posOrders: rows });
    return { orders: ds.orders.length, sales: ds.lines.reduce((s, l) => s + l.net, 0), profit: ds.lines.reduce((s, l) => s + l.profit, 0), units: ds.lines.reduce((s, l) => s + l.qty, 0) };
  };
  const stands = sale([line(1, 100)], { id: 7 });
  const order = sale([line(1, 100), line(2, 200)], { id: 8 });
  assert.deepEqual(report([stands, order]), { orders: 2, sales: 400, profit: 240, units: 3 });
  assert.deepEqual(report([stands, apply(order)]), report([stands]));
  assert.deepEqual(report([stands, undo(apply(order))]), report([stands, order]));
  assert.deepEqual(report([stands, apply(order, [{ index: 1, quantity: 1 }])]), { orders: 2, sales: 200, profit: 120, units: 2 });
  // A return at the shop, the new way and the way of before, leaves the same figures.
  const shop = sale([line(1, 100), line(2, 200)], { id: 9, saleChannel: "store" });
  const before = { ...shop, returnHistory: [{ returnedAt: "2026-12-21T09:00:00.000Z", items: [{ productId: 2, size: "38", color: "أسود", quantity: 1 }] }] };
  assert.deepEqual(report([before]), { orders: 1, sales: 100, profit: 60, units: 1 });
  assert.deepEqual(report([before]), report([apply(shop, [{ index: 1, quantity: 1 }])]));

  // The website: only delivered orders, and an order sent out for an exchange is no second sale.
  const web = (id: number, more: any) => ({ id, status: "Delivered", createdAt: new Date("2026-12-20T10:00:00Z"), total: 120, shipping: 20, credit: 0, paymentMethod: "Cash on delivery", exchange: false, region: "westBank", city: "نابلس", items: [{ productId: 1, qty: 1, price: 100 }], ...more });
  const ds = buildDataset({ products, categories: [], posOrders: [], webOrders: [web(1, {}), web(2, { status: "Pending", items: [] }), web(3, { exchange: true, total: 20 })] });
  assert.deepEqual([ds.lines.length, ds.lines[0].net, ds.lines[0].profit], [1, 100, 60]);
}

console.log("what comes back to the till: all checks passed");
