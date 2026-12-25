import assert from "node:assert/strict";
import { DEFAULT_CART_OFFERS } from "../shared/cartOffers";
import { orderMoney, pointsFor, repriceOrder, type CartLine } from "../shared/orderMoney";
import { orderDiscounts } from "../shared/orderDiscounts";

/* What a website order comes to, at the checkout, on the server, and after the admin changes it.
   Run with: node_modules/.bin/tsx script/test-order-money.ts */

const offers = { ...DEFAULT_CART_OFFERS, deliveryOver: 300 };
const line = (price: number, quantity = 1, more: Record<string, unknown> = {}): CartLine => ({ product: { price: String(price), categoryId: 1, ...more }, quantity });
const code = (discountPercent: number, more: Record<string, unknown> = {}) => ({ code: "TEN", discountPercent, ...more });

/* ── Placing it ── */
{
  const plain = orderMoney({ lines: [line(100), line(59.9, 2)], offers, region: "westBank", shipping: 20 });
  assert.deepEqual([plain.subtotal, plain.discount, plain.shipping, plain.total], [219.8, 0, 20, 239.8]);
  // A sale price counts only when it is a real one.
  assert.equal(orderMoney({ lines: [line(100, 1, { discountPrice: "80" }), line(100, 1, { discountPrice: "120" }), line(100, 1, { discountPrice: "0" })], offers, shipping: 0 }).subtotal, 280);
  // Free delivery from 300, after the code: 330 less 10% is under it.
  assert.equal(orderMoney({ lines: [line(330)], offers, region: "westBank", shipping: 20 }).shipping, 0);
  const under = orderMoney({ lines: [line(330)], code: code(10), offers, region: "westBank", shipping: 20 });
  assert.deepEqual([under.codeDiscount, under.shipping, under.total], [33, 20, 317]);
  // The Interior gets ₪30 off its delivery, and pickup has none.
  assert.equal(orderMoney({ lines: [line(400)], offers, region: "interior", shipping: 75 }).shipping, 45);
  assert.equal(orderMoney({ lines: [line(100)], offers, region: "interior", shipping: 75, pickup: true }).total, 100);
}
/* ── A code limited to a category or a subcategory covers only its pieces, by card as in cash ── */
{
  const lines = [line(200), line(100, 1, { categoryId: 2, subcategoryId: 7, subcategoryIds: [7, 9] }), line(50, 2, { categoryId: 3 })];
  const off = (limit: Record<string, unknown>) => orderMoney({ lines, code: code(20, limit), offers, shipping: 0 }).codeDiscount;
  assert.equal(off({ categoryIds: [2] }), 20);
  assert.equal(off({ subcategoryIds: [9] }), 20);
  assert.equal(off({ categoryIds: [3], subcategoryIds: [7] }), 40, "in either list");
  assert.equal(off({ categoryExcludeIds: [1] }), 40);
  assert.equal(off({ categoryIds: [1, 2], subcategoryExcludeIds: [9] }), 40, "what is left out stays out");
  assert.equal(off({ categoryIds: [], subcategoryIds: null }), 80);
  assert.equal(off({}), 80);
}
/* ── The quantity offer and her points ── */
{
  const bundle = { ...offers, deliveryOn: false, bundleOn: true, bundleQty: 3, bundlePercent: 10 };
  const q = orderMoney({ lines: [line(100, 3)], code: code(10), offers: bundle, region: "westBank", shipping: 20, credit: 1000 });
  assert.deepEqual([q.codeDiscount, q.bundleDiscount, q.discount, q.creditMost, q.credit, q.total], [30, 27, 57, 243, 243, 20], "points pay for the pieces, never for the delivery");
  assert.equal(orderMoney({ lines: [line(100)], offers, shipping: 20, credit: 15.5 }).total, 104.5);
  assert.equal(orderMoney({ lines: [line(100)], offers, shipping: 20, credit: -5 }).total, 120);
}
/* ── Whatever is in the cart, the parts add up, to the agora ── */
for (let i = 0; i < 4000; i++) {
  const r = (n: number) => Math.floor(Math.random() * n);
  const lines = Array.from({ length: 1 + r(5) }, () => line((100 + r(40000)) / 100, 1 + r(3), r(2) ? { discountPrice: String(r(30000) / 100) } : {}));
  const q = orderMoney({ lines, code: r(2) ? code(1 + r(90)) : null, offers: { ...offers, bundleOn: !!r(2), deliveryOver: 50 + r(400) }, region: ["westBank", "interior"][r(2)], shipping: r(80), credit: r(50000) / 100 });
  assert.ok(Math.abs(q.subtotal - q.discount - q.credit + q.shipping - q.total) < 0.001);
  assert.ok(q.total >= 0 && q.credit <= q.creditMost && q.shipping >= 0);
  // The admin's page reads the same figures back from the order.
  const read = orderDiscounts({ totalAmount: String(q.total), shippingCost: String(q.shipping), discountCode: q.codeDiscount ? "TEN" : null, discountAmount: q.discount ? String(q.discount) : null, creditUsed: q.credit ? String(q.credit) : null, cartOffer: q.offer.applied ?? "none", shippingDiscount: String(q.offer.shippingDiscount), bundleDiscount: String(q.bundleDiscount) });
  assert.deepEqual([read.subtotal, read.codeDiscount, read.bundleDiscount, read.credit, read.shippingFull], [q.subtotal, q.codeDiscount, q.bundleDiscount, q.credit, q.shippingFull]);
}

/* ── The admin changes it ── */
{
  const placed = (total: number, more = {}) => ({ totalAmount: String(total), shippingCost: "20", ...more });
  // 10% stays 10%: a second piece of 100 is 90 more.
  const ten = placed(110, { discountCode: "TEN", discountAmount: "10" });
  assert.deepEqual(repriceOrder(ten, [{ price: "100", quantity: 1 }], [{ price: "100", quantity: 1 }, { price: "100", quantity: 1 }], 10), { discount: 20, bundleDiscount: 0, credit: 0, creditBack: 0, total: 200 });
  // A piece the code does not cover adds its whole price, also when the code was changed or deleted since.
  assert.equal(repriceOrder(ten, [{ price: "100", quantity: 1 }], [{ price: "100", quantity: 1 }, { price: "80", quantity: 1, covered: false }], 50).total, 100 + 80 - 10 + 20);
  assert.equal(repriceOrder(ten, [{ price: "100", quantity: 1 }], [{ price: "100", quantity: 2 }], null).total, 200);
  // The code's 15% of 99.99 was rounded: twice as many is worked out from the percent, not from the rounding.
  assert.equal(repriceOrder(placed(104.99, { discountCode: "X", discountAmount: "15.00" }), [{ price: "99.99", quantity: 1 }], [{ price: "99.99", quantity: 3 }], 15).discount, 45);
  // The quantity offer follows as well.
  assert.deepEqual(repriceOrder(placed(290, { discountAmount: "30", bundleDiscount: "30" }), [{ price: "100", quantity: 3 }], [{ price: "100", quantity: 4 }]), { discount: 40, bundleDiscount: 40, credit: 0, creditBack: 0, total: 380 });
  // She had paid 80 of 100 with her points: with the cheaper piece 50 is all that is left to pay, and 30 go back.
  assert.deepEqual(repriceOrder(placed(40, { creditUsed: "80" }), [{ price: "100", quantity: 1 }], [{ price: "50", quantity: 1 }]), { discount: 0, bundleDiscount: 0, credit: 50, creditBack: 30, total: 20 });
  // An exchange's credit is the price of the piece that came back, whatever goes out instead.
  assert.equal(repriceOrder(placed(20, { discountCode: "EXCHANGE", discountAmount: "150" }), [{ price: "150", quantity: 1 }], [{ price: "180", quantity: 1 }]).total, 50);
  assert.equal(repriceOrder(placed(20, { discountCode: "EXCHANGE", discountAmount: "150" }), [{ price: "150", quantity: 1 }], [{ price: "120", quantity: 1 }]).total, 20);
  // Nothing changed: nothing changes, on an old order too that left something out.
  assert.equal(repriceOrder(placed(95), [{ price: "100", quantity: 1 }], [{ price: "100", quantity: 1 }]).total, 95);
}
for (let i = 0; i < 2000; i++) {
  const r = (n: number) => Math.floor(Math.random() * n);
  const lines = Array.from({ length: 1 + r(4) }, () => line((100 + r(30000)) / 100, 1 + r(3)));
  const q = orderMoney({ lines, code: code(1 + r(60)), offers: { ...offers, deliveryOn: false, bundleOn: !!r(2) }, shipping: 20, credit: r(20000) / 100 });
  const placed = lines.map((l) => ({ price: l.product.price, quantity: l.quantity }));
  const order = { totalAmount: q.total, shippingCost: q.shipping, discountCode: "TEN", discountAmount: q.discount, bundleDiscount: q.bundleDiscount, creditUsed: q.credit };
  const same = repriceOrder(order, placed, placed, undefined);
  assert.ok(Math.abs(same.total - q.total) < 0.011 && same.creditBack < 0.011, `${same.total} ${q.total}`);
}

assert.deepEqual([pointsFor({ totalAmount: "120", shippingCost: "20" }), pointsFor({ totalAmount: "101.9", shippingCost: 0 }), pointsFor({ totalAmount: 10, shippingCost: 20 })], [50, 50, 0]);
console.log("order money: all checks passed");
