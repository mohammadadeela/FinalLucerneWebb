import assert from "node:assert/strict";
import { excludedFromExchange, exchangeWindowDays, exchangeWindowLabel, parseIdList } from "../shared/exchangePolicy";

/* The exchange rules shown on the site. Run with: node_modules/.bin/tsx script/test-exchange-policy.ts */

// The period: what the admin saved, or 3 days (the same default the server enforces).
assert.equal(exchangeWindowDays("1"), 1);
assert.equal(exchangeWindowDays("3"), 3);
assert.equal(exchangeWindowDays(2), 2);
for (const unset of [undefined, null, "", "abc", "0", "-2"]) assert.equal(exchangeWindowDays(unset), 3);

assert.equal(exchangeWindowLabel(1, "ar"), "يوم واحد");
assert.equal(exchangeWindowLabel(2, "ar"), "يومين");
assert.equal(exchangeWindowLabel(3, "ar"), "3 أيام");
assert.equal(exchangeWindowLabel(10, "ar"), "10 أيام");
assert.equal(exchangeWindowLabel(14, "ar"), "14 يوم");
assert.equal(exchangeWindowLabel(1, "en"), "one day");
assert.equal(exchangeWindowLabel(3, "en"), "3 days");

assert.deepEqual(parseIdList("[1,8]"), [1, 8]);
assert.deepEqual(parseIdList('["3", 2]'), [3, 2]);
for (const bad of [undefined, "", "not json", "{}", 5]) assert.deepEqual(parseIdList(bad), []);

// What can't be exchanged — the shop as it is set up today: dresses and abayas, plus three
// dress subcategories that the excluded category already covers.
const categories = [
  { id: 1, name: "Dresses", nameAr: "فساتين" },
  { id: 4, name: "Shoes", nameAr: "أحذية" },
  { id: 8, name: "Abayas", nameAr: "عبايات" },
  { id: 9, name: "Belts", nameAr: null },
];
const subcategories = [
  { id: 1, name: "Formal Dresses", nameAr: "فساتين رسمي", categoryId: 1 },
  { id: 2, name: "Short Dresses", nameAr: "فساتين قصير", categoryId: 1 },
  { id: 3, name: "Modest Dresses", nameAr: "فساتين شرعي", categoryId: 1 },
  { id: 6, name: "Sneakers", nameAr: "سنيكرز", categoryId: 4 },
];
const today = { exchange_excluded_category_ids: "[1,8]", exchange_excluded_subcategory_ids: "[3,2,1]" };
assert.deepEqual(excludedFromExchange(today, categories, subcategories, "ar"), ["فساتين", "عبايات"]);
assert.deepEqual(excludedFromExchange(today, categories, subcategories, "en"), ["Dresses", "Abayas"]);

// The admin excludes more later: a whole category, and one subcategory of a category that stays exchangeable.
const later = { exchange_excluded_category_ids: "[1,8,9]", exchange_excluded_subcategory_ids: "[3,2,1,6]" };
assert.deepEqual(excludedFromExchange(later, categories, subcategories, "ar"), ["فساتين", "عبايات", "Belts", "سنيكرز (أحذية)"]);
assert.deepEqual(excludedFromExchange(later, categories, subcategories, "en"), ["Dresses", "Abayas", "Belts", "Sneakers (Shoes)"]);

// Nothing excluded, a category that was deleted, settings not loaded yet.
assert.deepEqual(excludedFromExchange({}, categories, subcategories, "ar"), []);
assert.deepEqual(excludedFromExchange({ exchange_excluded_category_ids: "[77]" }, categories, subcategories, "ar"), []);
assert.deepEqual(excludedFromExchange(undefined, [], [], "ar"), []);

console.log("exchange policy: all checks passed");
