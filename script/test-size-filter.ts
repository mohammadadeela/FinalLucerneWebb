// The size filter shows what can be bought.   npx tsx script/test-size-filter.ts
import assert from "node:assert/strict";
import { productInSizes, sizesLeft, sizesOf } from "../client/src/lib/sizeFilter";

const variant = (name: string, sizeInventory: Record<string, number>, sizes = Object.keys(sizeInventory)) => ({ name, colorCode: "#000000", colorTags: [], sizes, sizeInventory });
const sandal = { stockQuantity: 5, colorVariants: [variant("بني", { "36": 0, "37": 2 }), variant("أسود", { "36": 3, "38": 0 })] };
assert.deepEqual(sizesLeft(sandal).sort(), ["36", "37"]);
assert.equal(productInSizes(sandal, ["36"]), true, "the black one has a 36");
assert.equal(productInSizes(sandal, ["36"], ["brown"]), false, "the brown one has no 36 left");
assert.equal(productInSizes(sandal, ["36"], ["black"]), true);
assert.equal(productInSizes(sandal, ["38"]), false, "38 is sold");
assert.equal(productInSizes(sandal, ["38", "37"]), true, "one of the picked sizes is enough");
assert.equal(productInSizes(sandal, []), true, "no size picked");

// No colours: the product's own sizes. Sizes with no count follow the product's stock.
assert.deepEqual(sizesLeft({ stockQuantity: 2, sizes: ["S", "M"], sizeInventory: { S: 0, M: 2 } }), ["M"]);
assert.deepEqual(sizesLeft({ stockQuantity: 2, sizes: ["S", "M"], sizeInventory: {} }), ["S", "M"]);
assert.deepEqual(sizesLeft({ stockQuantity: 0, sizes: ["S", "M"], sizeInventory: null }), []);
assert.deepEqual(sizesLeft({ stockQuantity: 0, colorVariants: [variant("أسود", { "36": 0 })] }), []);
assert.deepEqual(sizesOf([sandal, { stockQuantity: 1, sizes: ["40"], sizeInventory: { "40": 1 } }]).sort(), ["36", "37", "40"]);
console.log("size filter: all checks passed");
