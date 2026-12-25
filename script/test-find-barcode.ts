// A scanned code finds its product, and the colour when the code is that colour's own.
import assert from "node:assert/strict";
import { findByBarcode } from "../client/src/lib/findByBarcode";

const products = [
  { id: 1, barcode: "2000000001370", colorVariants: [{ name: "أسود", barcode: "2000000001371" }, { name: "أبيض", barcode: null }] },
  { id: 2, barcode: "012345678905", colorVariants: null },
  { id: 3, barcode: "0036000291452", colorVariants: [] },
  { id: 245, barcode: null, colorVariants: [{ name: "وردي" }] },
  { id: 246, barcode: "ABC-9", colorVariants: [] },
];
const found = (code: string) => {
  const hit = findByBarcode(products, code);
  return hit && [hit.product.id, hit.color ?? null];
};

assert.deepEqual(found("2000000001370"), [1, null]);
assert.deepEqual(found(" 2000000001371 "), [1, "أسود"]);
assert.deepEqual(found("abc-9"), [246, null]);
// The same American code, with the zero before it (a camera) and without it (a scanner).
assert.deepEqual(found("0012345678905"), [2, null]);
assert.deepEqual(found("036000291452"), [3, null]);
// The label of a product with no barcode carries its number; a product that has one is not found by its number.
assert.deepEqual(found("245"), [245, null]);
assert.equal(found("246"), null);
assert.equal(found("1"), null);
assert.equal(found(""), null);
assert.equal(found("9999999999999"), null);
console.log("✓ scanned codes");
