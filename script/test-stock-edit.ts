import assert from "node:assert/strict";
import { editedSizes, editedStock } from "../shared/stockEdit";

/* Saving a product's page while the shop goes on selling.
   Run with: node_modules/.bin/tsx script/test-stock-edit.ts */

// Nothing sold meanwhile: exactly what was typed.
assert.deepEqual(editedSizes({ 36: 5, 37: 2 }, { 36: 10, 37: 2, 38: 4 }, { 36: 5, 37: 2 }), { 36: 10, 37: 2, 38: 4 });
// One sold meanwhile: 5 made 10 is five more on top of the 4 there are.
assert.deepEqual(editedSizes({ 36: 4, 37: 1 }, { 36: 10, 37: 2 }, { 36: 5, 37: 2 }), { 36: 9, 37: 1 });
// Never below zero; a size taken off the page is off; one that came back meanwhile stays.
assert.deepEqual(editedSizes({ 36: 1, 37: 3, 40: 1 }, { 36: 0 }, { 36: 5, 37: 3 }), { 36: 0, 40: 1 });

const black = { name: "أسود", sizes: ["36", "37"], sizeInventory: { 36: 2, 37: 3 }, mainImage: "a.webp" };
const red = { name: "أحمر", sizes: ["36"], sizeInventory: { 36: 7 }, mainImage: "b.webp" };
const seen = [black, red].map(({ name, sizeInventory }) => ({ name, sizeInventory }));
const product = { colorVariants: [{ ...black, sizeInventory: { 36: 1, 37: 3 } }, red], sizeInventory: { 36: 8, 37: 3 }, sizes: ["36", "37"], stockQuantity: 11 };

// Only the photo and the name of a colour changed: the pair sold meanwhile stays sold.
let after = editedStock(product, [{ ...black, name: "أسود ملكي", mainImage: "c.webp" }, red], seen) as any;
assert.deepEqual(after.colorVariants.map((v: any) => [v.name, v.sizeInventory, v.mainImage]), [["أسود ملكي", { 36: 1, 37: 3 }, "c.webp"], ["أحمر", { 36: 7 }, "b.webp"]]);
assert.deepEqual([after.sizeInventory, after.stockQuantity], [{ 36: 8, 37: 3 }, 11]);
// A new colour in front, another taken off, and three more pairs of the black.
after = editedStock(product, [{ name: "أبيض", sizes: ["38"], sizeInventory: { 38: 4 } }, { ...black, sizeInventory: { 36: 5, 37: 3 } }], [null, seen[0]]);
assert.deepEqual(after.colorVariants.map((v: any) => [v.name, v.sizeInventory]), [["أبيض", { 38: 4 }], ["أسود", { 36: 4, 37: 3 }]]);
assert.deepEqual([after.stockQuantity, after.sizes.slice().sort()], [11, ["36", "37", "38"]]);
// The colour was taken off (or renamed) by someone else meanwhile: what the page says.
after = editedStock({ ...product, colorVariants: [red] }, [black], [seen[0]]);
assert.deepEqual(after.colorVariants[0].sizeInventory, { 36: 2, 37: 3 });
// A product without colours gets its first one on this page.
after = editedStock({ colorVariants: [], sizeInventory: { 36: 1 }, sizes: ["36"], stockQuantity: 1 }, [{ name: "Default", sizes: ["36"], sizeInventory: { 36: 2 } }], [{ name: null, sizeInventory: { 36: 2 } }]);
assert.deepEqual([after.colorVariants[0].sizeInventory, after.stockQuantity], [{ 36: 1 }, 1]);
console.log("stock edits: all checks passed");
