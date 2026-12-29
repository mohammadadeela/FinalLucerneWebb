// How many barcode labels a product takes: one for every piece of each colour, which is what its sizes add up to.
import assert from "node:assert/strict";
import { labelsIn, labelsOf } from "../client/src/lib/barcodeLabels";

const counts = (product: Parameters<typeof labelsOf>[0]) => labelsOf(product).map((l) => [l.color ?? null, l.barcode, l.count]);
const boots = { name: "بوت", barcode: "100", price: "120", discountPrice: null };

assert.deepEqual(counts({ ...boots, colorVariants: [{ name: "أسود", barcode: "101", sizeInventory: { "37": 1, "38": 2, "39": 0 } }, { name: "بيج", barcode: null, sizeInventory: { "38": 1 } }] }), [["أسود", "101", 3], ["بيج", "100", 1]]);
// A colour that is sold out has none, as long as another is there; a product that is sold out has one of each.
assert.deepEqual(counts({ ...boots, colorVariants: [{ name: "أسود", sizeInventory: { "38": 0 } }, { name: "بيج", sizeInventory: { "38": 4 } }] }), [["أسود", "100", 0], ["بيج", "100", 4]]);
assert.deepEqual(counts({ ...boots, colorVariants: [{ name: "أسود", sizeInventory: { "38": 0 } }, { name: "بيج", sizeInventory: {} }] }), [["أسود", "100", 1], ["بيج", "100", 1]]);
// One colour, no colours, no sizes at all (a belt), and nothing left.
assert.deepEqual(counts({ ...boots, colorVariants: [{ name: "أسود", barcode: "101", sizeInventory: { "38": 2 } }], sizeInventory: { "38": 2 }, stockQuantity: 2 }), [[null, "100", 2]]);
assert.deepEqual(counts({ ...boots, colorVariants: null, sizeInventory: { S: 3, M: 1 }, stockQuantity: 4 }), [[null, "100", 4]]);
assert.deepEqual(counts({ ...boots, colorVariants: [], sizeInventory: {}, stockQuantity: 6 }), [[null, "100", 6]]);
assert.deepEqual(counts({ ...boots, colorVariants: [], sizeInventory: null, stockQuantity: 0 }), [[null, "100", 1]]);
// The same colour written twice is one colour.
assert.deepEqual(counts({ ...boots, colorVariants: [{ name: "أسود ", sizeInventory: { "38": 1 } }, { name: "أسود", sizeInventory: { "39": 1 } }, { name: "بيج", sizeInventory: { "38": 1 } }] }).map((c) => c[2]), [2, 1]);
assert.equal(labelsIn(labelsOf({ ...boots, colorVariants: [{ name: "أسود", sizeInventory: { "38": 5 } }, { name: "بيج", sizeInventory: { "38": 2 } }] })), 7);
assert.deepEqual(labelsOf({ ...boots, barcode: " " }), []);

console.log("the barcode labels: ok");
