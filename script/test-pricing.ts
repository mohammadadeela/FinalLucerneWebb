import assert from "node:assert/strict";
import { estimatedCostIls, formulaPriceIls, fullCostIls, parseCostUsd, suggestedPriceIls } from "../shared/pricing";

/* The shop's pricing formula. Run with: node_modules/.bin/tsx script/test-pricing.ts */

// (cost $ + $1 shipping + $1 buyer) × 3.5 = full cost in shekels; × 2 = the formula's price.
assert.equal(fullCostIls(20), 77);
assert.equal(formulaPriceIls(20), 154);
assert.equal(fullCostIls(12.5), 50.75);
assert.equal(formulaPriceIls(12.5), 101.5);

// The price to sell at is rounded UP to the next ₪10; a price already on a ten stays.
assert.equal(suggestedPriceIls(20), 160); // 154 → 160
assert.equal(suggestedPriceIls(20.15), 160); // 155.05 → 160
assert.equal(suggestedPriceIls(18), 140); // exactly 140
assert.equal(suggestedPriceIls(18.01), 150); // 140.07 → 150
assert.equal(suggestedPriceIls(12.5), 110); // 101.5 → 110
for (let cents = 1; cents <= 20000; cents++) {
  const cost = cents / 100;
  const formula = formulaPriceIls(cost);
  const suggested = suggestedPriceIls(cost);
  assert.equal(suggested % 10, 0, `cost ${cost}: ${suggested} is not a multiple of 10`);
  assert.ok(suggested >= formula && suggested - formula < 10, `cost ${cost}: ${formula} → ${suggested}`);
}

// A product with no cost typed in: its full cost is half of its selling price.
assert.equal(estimatedCostIls(150), 75);
assert.equal(estimatedCostIls(159.9), 79.95);
// …which is the same thing as the formula run backwards.
assert.equal(estimatedCostIls(formulaPriceIls(20)), fullCostIls(20));

// What counts as "a cost was typed in".
assert.equal(parseCostUsd("20"), 20);
assert.equal(parseCostUsd("20.50"), 20.5);
assert.equal(parseCostUsd(12), 12);
for (const empty of ["", "  ", null, undefined, "abc", "0", "-5", 0]) assert.equal(parseCostUsd(empty), null);

console.log("pricing: all checks passed");
