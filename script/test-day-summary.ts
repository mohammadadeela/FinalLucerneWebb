import assert from "node:assert/strict";
import { mayCancelWithdrawal, withdrawalAmount } from "../shared/withdrawals";
import { dayIsEmpty, daySummary, daySummaryPapers } from "../client/src/lib/daySummary";

/* The day on paper: the admin's summary and the employee's cash count («جرد الصندوق»): what was sold, and
   the cash that should be in the drawer.
   Run with: node_modules/.bin/tsx script/test-day-summary.ts */

const now = new Date(2026, 11, 25, 21, 0);
const at = (daysAgo: number, hour = 12) => new Date(2026, 11, 25 - daysAgo, hour, 0).toISOString();
let next = 100;
const line = (productId: number, price: number, quantity = 1) => ({ productId, name: `حذاء ${productId}`, quantity, price: price.toFixed(2), size: "38", color: "أسود" });
const sale = (items: any[], more: Record<string, unknown> = {}): any => {
  const sum = items.reduce((s, i) => s + parseFloat(i.price) * i.quantity, 0), off = Number(more.discountAmount ?? 0), total = (sum - off).toFixed(2);
  const card = more.paymentMethod === "card";
  return { id: next++, saleChannel: "store", paymentMethod: "cash", items, subtotalAmount: sum.toFixed(2), totalAmount: total, cashAmount: card ? null : total, cardAmount: card ? total : null, createdAt: at(0), sellerName: "سارة", ...more };
};
const back = (day: string, items: any[], amount: number, more: Record<string, unknown> = {}) => ({ at: day, whole: false, items: items.map((i) => ({ ...i, index: 0 })), amount: amount.toFixed(2), discount: "0.00", ...more });
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.01, `${what}: ${a}, expected ${b}`);

/* ── A day with nothing in it ── */
{
  const day = daySummary([sale([line(1, 100)], { createdAt: at(1) }), sale([line(1, 100)], { createdAt: at(1), cancelledAt: at(1) })], [], now);
  assert.equal(dayIsEmpty(day), true, "yesterday's sales are not today's");
  assert.equal(day.drawer, 0);
}

/* ── Cash, card, both, a discount, a delivery, a cancelled invoice ── */
{
  const day = daySummary([
    sale([line(1, 100)]),
    sale([line(2, 150, 2)], { paymentMethod: "card", discountAmount: "30.00" }),
    sale([line(3, 200)], { paymentMethod: "split", cashAmount: "50.00", cardAmount: "150.00", sellerName: "مها" }),
    sale([line(4, 80)], { saleChannel: "delivery" }),
    sale([line(5, 500)], { cancelledAt: at(0) }),
    // The customer handed over 200 for 120: the drawer keeps 120.
    sale([line(6, 120)], { cashAmount: "200.00" }),
  ], [], now);
  assert.equal(day.invoices.length, 5);
  assert.equal(day.pieces, 6);
  near(day.total, 100 + 270 + 200 + 80 + 120, "sales of the day");
  near(day.discount, 30, "discounts");
  near(day.cashOnly.cash, 300, "cash invoices");
  near(day.cardOnly.card, 270, "card invoices");
  near(day.split.cash, 50, "the cash of a split invoice");
  near(day.drawer, 100 + 50 + 120, "the drawer has no delivery money in it");
  near(day.machine, 270 + 150, "the card machine");
  assert.deepEqual(day.cashiers.map((c) => [c.name, c.invoices]), [["سارة", 4], ["مها", 1]]);
  near(day.cashiers.reduce((s, c) => s + c.cash, 0), day.drawer, "the cashiers' cash adds up to the drawer");
}

/* ── What moved today on invoices of earlier days ── */
{
  const pair = line(1, 90);
  const returnedToday = sale([line(2, 60)], { createdAt: at(1), pieceReturns: [back(at(0), [pair], 90)] });
  const returnedYesterday = sale([line(2, 60)], { createdAt: at(2), pieceReturns: [back(at(1), [pair], 90)] });
  const takenBack = sale([line(2, 60), pair], { createdAt: at(1), pieceReturns: [back(at(0), [pair], 90, { undoneAt: at(0) })] });
  const byCard = sale([line(2, 60)], { createdAt: at(1), paymentMethod: "card", pieceReturns: [back(at(0), [pair], 90)] });
  const swapped = sale([line(3, 140)], { createdAt: at(3), swapHistory: [{ from: line(1, 90), to: line(3, 140), toItems: [line(3, 140)], priceDifference: "50.00", swappedAt: at(0) }] });
  const courier = sale([line(2, 60)], { createdAt: at(1), saleChannel: "delivery", pieceReturns: [back(at(0), [pair], 90)] });
  const day = daySummary([returnedToday, returnedYesterday, takenBack, byCard, swapped, courier, sale([line(9, 300)])], [], now);
  assert.equal(day.invoices.length, 1, "they are not sales of today");
  near(day.total, 300, "sales of the day");
  near(day.returnsBefore.cash, -90, "a return of yesterday's invoice left the drawer today");
  near(day.returnsBefore.card, -90, "and one paid by card went back to the card");
  near(day.swapsBefore.cash, 50, "the difference of a swap came in today");
  near(day.drawer, 300 - 90 + 50, "the drawer");
  near(day.machine, -90, "the card machine");
  assert.deepEqual(day.returned.map((r) => r.number).sort(), [returnedToday, byCard, courier].map((o) => `#${o.id}`).sort(), "an undone return is not listed");
  assert.equal(day.swapped.length, 1);
  const [slip] = daySummaryPapers(day, { ar: true, detail: true });
  const swap = slip.slice(slip.indexOf('<div class="swap">'));
  assert.equal(swap.slice(0, swap.indexOf("</div>")).replace(/<[^>]+>/g, ""), "#1 ← #3+ ₪50.00", "a swap is the products' numbers and the difference, on one line");
}

/* ── A return of a sale of today: the sale itself is smaller, and nothing is taken off twice ── */
{
  const day = daySummary([sale([line(2, 60)], { pieceReturns: [back(at(0), [line(1, 90)], 90)] })], [], now);
  near(day.total, 60, "what stayed sold");
  near(day.drawer, 60, "the drawer");
  assert.equal(day.returnsBefore.count, 0);
  assert.equal(day.returned[0].today, true);
}

/* ── Paid by card and given back in cash: the machine keeps it and the drawer is short of it ── */
{
  const gone = back(at(0), [line(1, 200)], 200, { whole: true, card: "0.00" });
  const whole = sale([line(1, 200)], { paymentMethod: "card", cancelledAt: at(0), pieceReturns: [gone] });
  const part = sale([line(2, 150)], { paymentMethod: "split", totalAmount: "150.00", cashAmount: "-50.00", cardAmount: "200.00", pieceReturns: [back(at(0), [line(3, 50)], 50, { card: "0.00" })] });
  const sameWay = sale([line(4, 70)], { paymentMethod: "card", cancelledAt: at(0), pieceReturns: [back(at(0), [line(4, 70)], 70, { whole: true, card: "70.00" })] });
  const swap = sale([line(5, 130)], { createdAt: at(2), paymentMethod: "split", totalAmount: "130.00", cashAmount: "30.00", cardAmount: "100.00", swapHistory: [{ from: line(6, 100), to: line(5, 130), priceDifference: "30.00", paidBy: "cash", swappedAt: at(0) }] });
  const day = daySummary([whole, part, sameWay, swap, sale([line(9, 300)])], [], now);
  near(day.total, 450, "sales of the day");
  near(day.drawer, 300 - 200 - 50 + 30, "the drawer");
  near(day.machine, 200 + 200, "the machine");
  assert.equal(day.otherWay.count, 1, "one that went back the way it was paid is not listed");
  const [slip] = daySummaryPapers(day, { ar: true, detail: true });
  assert.ok(slip.includes("دُفع بالبطاقة وأُعيد نقداً") && slip.includes("- ₪50.00"), "the slip says so");
}

/* ── One department: the shoes (products 1 to 9) and everything else add up to the whole day ── */
{
  const mixed = sale([line(1, 100, 2), line(11, 300)], { discountAmount: "50.00", paymentMethod: "split", cashAmount: "150.00", cardAmount: "300.00" });
  const orders = [
    mixed, sale([line(2, 80)]), sale([line(12, 60)], { paymentMethod: "card" }), sale([line(13, 90), line(3, 90)], { saleChannel: "delivery" }), sale([]),
    sale([line(4, 70)], { createdAt: at(1), pieceReturns: [back(at(0), [line(5, 40), line(14, 120)], 160)] }),
    sale([line(15, 70)], { createdAt: at(2), swapHistory: [{ from: line(16, 50), to: line(15, 70), priceDifference: "20.00", swappedAt: at(0) }] }),
  ];
  const shoes = (id: number) => id >= 1 && id <= 9;
  const all = daySummary(orders, [], now), mine = daySummary(orders, [], now, [], shoes), rest = daySummary(orders, [], now, [], (id) => !shoes(id));
  near(mine.total, 450 * (200 / 500) + 80 + 90, "the shoes' part of a mixed invoice");
  assert.equal(mine.invoices.length, 3);
  assert.equal(mine.pieces, 4);
  near(mine.returnsBefore.cash, -40, "their part of what came back");
  assert.deepEqual([mine.swapped.length, rest.swapped.length], [0, 1]);
  for (const key of ["total", "discount", "pieces", "drawer", "machine"] as const) near(mine[key] + rest[key], all[key], key);
  for (const group of ["cashOnly", "cardOnly", "split", "delivery", "returnsBefore", "swapsBefore"] as const) near(mine[group].cash + rest[group].cash, all[group].cash, group);
  assert.ok(daySummaryPapers(mine, { ar: true, detail: false, department: "قسم الأحذية" })[0].includes("ملخص اليوم · قسم الأحذية"));
}

/* ── Sold with no connection: the money is in the drawer already ── */
{
  const body = { items: [line(1, 100)], paymentMethod: "cash", saleChannel: "store", subtotalAmount: "100.00", totalAmount: "100.00", cashAmount: "100.00" };
  const waiting = [
    { clientRef: "a", status: "pending", offlineNumber: "OFF-ABC-0001", soldAt: at(0), sellerName: "سارة", payload: body },
    { clientRef: "b", status: "failed", offlineNumber: "OFF-ABC-0002", soldAt: at(0), sellerName: "سارة", payload: body },
    { clientRef: "c", status: "synced", offlineNumber: "OFF-ABC-0003", soldAt: at(0), sellerName: "سارة", payload: body },
    // Reached the server a moment ago: the list on this device doesn't know yet.
    { clientRef: "d", status: "pending", offlineNumber: "OFF-ABC-0004", soldAt: at(0), sellerName: "سارة", payload: body },
  ];
  const day = daySummary([sale([line(1, 100)], { clientRef: "c" }), sale([line(1, 100)], { clientRef: "d" })], waiting, now);
  assert.equal(day.invoices.length, 4, "each sale once");
  near(day.drawer, 400, "the drawer");
  assert.ok(day.invoices.some((o) => o.number === "OFF-ABC-0002" && o.waiting));
}

/* ── Cash taken out of the drawer ── */
{
  const out = (amount: string, more: Record<string, unknown> = {}): any => ({ amount, reason: null, byName: "سارة", createdAt: at(0, 15), cancelledAt: null, ...more });
  const taken = [out("50.00", { reason: "مصاريف المحل" }), out("20.5", { byName: "Admin", createdAt: at(0, 11) }), out("70.00", { cancelledAt: at(0, 16) }), out("500.00", { createdAt: at(1) })];
  const orders = [sale([line(1, 300)]), sale([line(2, 100)], { paymentMethod: "card" })];
  const day = daySummary(orders, [], now, taken);
  near(day.withdrawn, 70.5, "what was taken out today, without the cancelled one and yesterday's");
  near(day.drawer, 300 - 70.5, "the drawer is short of it");
  near(day.machine, 100, "the card machine is not");
  near(day.total, 400, "and it is no part of the sales");
  assert.deepEqual(day.withdrawals.map((w) => [w.name, w.amount]), [["Admin", 20.5], ["سارة", 50]], "in the order it was taken");
  const text = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const [slip] = daySummaryPapers(day, { ar: true, detail: true });
  assert.ok(text(slip).includes("سحوبات من الصندوق (2) - ₪70.50"), "the sums say so");
  assert.ok(text(slip).includes("15:00 · سارة · مصاريف المحل ₪50.00"), "and each one is named");
  assert.ok(text(slip).includes("النقدي في الدرج ₪229.50"));
  assert.ok(!text(slip).includes("حذاء"), "no products on it");
  assert.ok(!text(slip).includes("بدون اتصال") && text(daySummaryPapers(day, { ar: true, detail: true, offline: true })[0]).includes("بدون اتصال"), "printed with no connection, it says so");
  assert.equal(dayIsEmpty(daySummary([], [], now, [out("10.00")])), false, "a day with nothing but a withdrawal is not empty");
  near(daySummary([], [], now, [out("10.00")]).drawer, -10, "taken from what the drawer started with");

  assert.deepEqual([" 50 ", "0", "", "-5", "12.345", "abc", "2000000000274", null, 99.5].map(withdrawalAmount), [50, null, null, null, 12.35, null, null, null, 99.5]);
  const mine = { byId: 7, createdAt: "2026-12-26T12:00:00Z", cancelledAt: null }, later = new Date("2026-12-26T20:00:00Z");
  assert.equal(mayCancelWithdrawal(mine, { id: 7, role: "employee" }, later), true, "his own, the same day");
  assert.equal(mayCancelWithdrawal(mine, { id: 8, role: "employee" }, later), false, "not a colleague's");
  assert.equal(mayCancelWithdrawal(mine, { id: 7, role: "employee" }, new Date("2026-12-26T22:30:00Z")), false, "it is half past midnight in the shop: another day");
  assert.equal(mayCancelWithdrawal(mine, { id: 1, role: "admin" }, new Date("2027-01-20T10:00:00Z")), true, "an admin's to cancel any day");
  assert.equal(mayCancelWithdrawal({ ...mine, cancelledAt: later }, { id: 1, role: "admin" }, later), false, "once");
}

/* ── The slip ── */
{
  const orders = [sale([line(1, 100)], { sellerName: `سارة<img src=x onerror="alert(1)">` }), sale([line(2, 50)], { sellerName: "مها" })];
  const evil: any = { amount: "5.00", reason: "<b>قهوة</b>", byName: "مها", createdAt: at(0), cancelledAt: null };
  const [slip] = daySummaryPapers(daySummary(orders, [], now, [evil]), { ar: true, detail: true, printedBy: "سارة" });
  assert.ok(!slip.includes("<img src=x") && !slip.includes("<b>قهوة"), "a name is only text");
  for (const word of ["جرد الصندوق", "النقدي في الدرج", "₪145.00", "فواتير اليوم", "حسب الكاشير", "مها"]) assert.ok(slip.includes(word), word);
  const [summary] = daySummaryPapers(daySummary(orders, [], now), { ar: true, detail: false });
  assert.ok(summary.includes("ملخص اليوم") && !summary.includes("فواتير اليوم"), "the admin's has no invoices on it");

  // The day before a feast: every invoice once, over papers a printer can take.
  const busy = Array.from({ length: 200 }, (_, i) => sale([line(1000 + i, 100), line(2000 + i, 50)], i % 3 ? {} : { discountAmount: "10.00" }));
  const day = daySummary(busy, [], now);
  const papers = daySummaryPapers(day, { ar: true, detail: true });
  assert.ok(papers.length > 1, "more than one paper");
  for (const o of busy) assert.equal(papers.join("").split(`>#${o.id}<`).length, 2, `invoice ${o.id} is there once`);
  assert.equal(papers.join("").split("النقدي في الدرج").length, 2, "the sums are on the first paper only");
  assert.ok(papers[1].includes(`2/${papers.length}`));
  assert.equal(daySummaryPapers(day, { ar: true, detail: true, linesOnPaper: Infinity }).length, 1, "the browser cuts it itself");
}

console.log("day summary: all checks passed");
