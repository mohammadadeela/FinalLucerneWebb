import assert from "node:assert/strict";

/* The capital of every category in the reports, and of its subcategories.
   Run with: node_modules/.bin/tsx script/test-capital.ts */

// The file wants a database's address to load; none is opened.
process.env.DATABASE_URL ||= "postgres://nobody:nothing@127.0.0.1:5432/none";
const { buildDataset, buildCapital, buildCategoryReportResponse } = await import("../server/reports");

const category = (id: number, name: string) => ({ id, name, nameAr: name, image: null });
const subcategory = (id: number, categoryId: number, name: string) => ({ id, categoryId, name, nameAr: name, isActive: true });
const [DRESSES, SHOES, EMPTY] = [1, 2, 3];
const [EVENING, CASUAL, HEELS, UNUSED] = [11, 12, 21, 22];
const homeOf: Record<number, number> = { [EVENING]: DRESSES, [CASUAL]: DRESSES, [HEELS]: SHOES, [UNUSED]: SHOES };
const product = (id: number, price: number, stock: number, categoryId: number | null, subcategoryIds: number[] = [], cost: number | null = null) => ({
  id, name: `p${id}`, price, cost, stock, categoryId, subcategoryIds, image: null, barcode: null,
  categoryIds: Array.from(new Set([categoryId, ...subcategoryIds.map((s) => homeOf[s])].filter((c): c is number => c !== null))),
});
const invoice = (id: number, productId: number, price: number) => ({ id, createdAt: new Date("2026-12-20T10:00:00Z"), saleChannel: "store", paymentMethod: "cash", totalAmount: String(price), cashAmount: String(price), items: [{ productId, quantity: 1, price: String(price), size: "38", color: "أسود" }] });

const ds = buildDataset({
  categories: [category(DRESSES, "Dresses"), category(SHOES, "Shoes"), category(EMPTY, "Empty")],
  subcategories: [subcategory(EVENING, DRESSES, "Evening"), subcategory(CASUAL, DRESSES, "Casual"), subcategory(HEELS, SHOES, "Heels"), subcategory(UNUSED, SHOES, "Unused")],
  products: [
    product(10, 200, 5, DRESSES, [EVENING], 80),          // 400 of capital
    product(11, 300, 2, DRESSES, [CASUAL]),               // no cost saved: half its price, 300
    product(12, 100, 10, DRESSES, [EVENING, CASUAL], 30), // in two subcategories: 300 in each, once in the category
    product(13, 150, 0, SHOES, [HEELS], 50),              // sold out: no capital
    product(14, 250, 1, SHOES),                           // in no subcategory, 125
    product(15, 60, 4, null),                             // in no category, 120
    product(16, 90, 2, DRESSES, [HEELS]),                 // a dress shown with the heels too: 90 in both, once in the total
  ],
  webOrders: [],
  posOrders: [invoice(1, 10, 180), invoice(2, 12, 90), invoice(3, 14, 250), invoice(4, 999, 40)],
});

const { total, inTwo, categories } = buildCapital(ds);
const top = (id: number) => categories.find((c) => c.id === id)!;
assert.equal(total.capital, 400 + 300 + 300 + 125 + 120 + 90, "each product once");
assert.equal(total.productCount, 7);
assert.equal(inTwo, true);
assert.deepEqual(categories.map((c) => c.id).sort(), [0, DRESSES, SHOES, EMPTY]);
assert.equal(top(DRESSES).capital, 400 + 300 + 300 + 90, "a category counts each of its products once");
assert.deepEqual(top(DRESSES).inside.map((c) => [c.id, c.capital, c.totalUnits]), [[EVENING, 700, 15], [CASUAL, 600, 12], [null, 90, 2]], "each subcategory holds all of its own");
assert.equal(top(SHOES).capital, 0 + 125 + 90);
assert.deepEqual(top(SHOES).inside.map((c) => [c.id, c.capital]), [[null, 125], [HEELS, 90], [UNUSED, 0]], "and what is in no subcategory has its own line");
assert.equal(top(SHOES).outOfStockCount, 1);
assert.equal(top(EMPTY).capital, 0);
assert.equal(top(0).capital, 120, "products with no category are not lost");
assert.equal(total.expectedProfit, total.sellingValue - total.capital);

// A category's own page is about every product in it: its stock and its sales.
const dresses = buildCategoryReportResponse(ds, DRESSES)!;
assert.equal(dresses.capital.paidUpCapital, 1090);
assert.equal(dresses.pos.revenue, 180 + 90);
assert.deepEqual(dresses.inside.map((c) => [c.id, c.capital, c.sales, c.profit]), [[EVENING, 700, 270, 160], [CASUAL, 600, 90, 60], [null, 90, 0, 0]]);
// Products in no category, with the sale of one that was deleted since.
const none = buildCategoryReportResponse(ds, 0)!;
assert.deepEqual([none.capital.paidUpCapital, none.pos.revenue], [120, 40]);
assert.equal(buildCategoryReportResponse(ds, 77), null);

console.log("capital: all checks passed");
