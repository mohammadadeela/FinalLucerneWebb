import assert from "node:assert/strict";
import { invoiceNumber } from "../shared/invoiceNumber";
import { daySummary } from "../client/src/lib/daySummary";

/* The number of an invoice sold with no connection: what is on the customer's paper is the invoice's own number.
   Run with: node_modules/.bin/tsx script/test-invoice-number.ts */

// One till: it printed 1235, 1236 and 1237 while it was alone. Each invoice takes the number on its paper.
assert.deepEqual(invoiceNumber({ number: 1235, printed: 1237, last: 1234, taken: false }), { id: 1235, pass: 1 });
assert.deepEqual(invoiceNumber({ number: 1236, printed: 1237, last: 1235, taken: false }), { id: 1236, pass: 1 });
assert.deepEqual(invoiceNumber({ number: 1237, printed: 1237, last: 1236, taken: false }), { id: 1237, pass: 1 });

// The first one to arrive isn't the first that was sold: the numbers before it stay for theirs.
assert.deepEqual(invoiceNumber({ number: 1237, printed: 1237, last: 1234, taken: false }), { id: 1237, pass: 3 });
assert.deepEqual(invoiceNumber({ number: 1235, printed: 1237, last: 1237, taken: false }), { id: 1235, pass: 0 });

// Another till sold 1235 and 1236 meanwhile. Those two papers' invoices get numbers after every paper this till printed,
// so the third keeps its own.
assert.deepEqual(invoiceNumber({ number: 1235, printed: 1237, last: 1236, taken: true }), { id: null, pass: 1 });
assert.deepEqual(invoiceNumber({ number: 1236, printed: 1237, last: 1238, taken: true }), { id: null, pass: 0 });
assert.deepEqual(invoiceNumber({ number: 1237, printed: 1237, last: 1239, taken: false }), { id: 1237, pass: 0 });

// The shop's first invoice.
assert.deepEqual(invoiceNumber({ number: 1, printed: 1, last: 0, taken: false }), { id: 1, pass: 1 });

// Numbers that can't be: far away, zero, not whole. The invoice takes the next one, and the series is not moved by them.
for (const number of [9_999_999, 473_337_472, 0, -3, 12.5, NaN]) assert.deepEqual(invoiceNumber({ number, printed: number, last: 1234, taken: false }), { id: null, pass: 0 });

// On the cash count it is written as every other invoice; a paper from before keeps its name.
const sold = (offlineNumber: string) => ({ clientRef: offlineNumber, status: "pending", offlineNumber, soldAt: new Date(2026, 11, 28, 12).toISOString(), payload: { items: [{ productId: 1, name: "حذاء", quantity: 1, price: "100.00" }], totalAmount: "100.00", subtotalAmount: "100.00", paymentMethod: "cash", cashAmount: "100.00" } });
const day = daySummary([], [sold("1235"), sold("OFF-9WA-0004")], new Date(2026, 11, 28, 20));
assert.deepEqual(day.invoices.map((i) => i.number), ["#1235", "OFF-9WA-0004"]);

console.log("invoice numbers: all checks passed");
