import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SITE_PATHS, isSitePath, movedTo } from "../shared/sitePaths";

/* Which addresses the shop has, and where the others lead.
   Run with: node_modules/.bin/tsx script/test-site-paths.ts */

const app = readFileSync(new URL("../client/src/App.tsx", import.meta.url), "utf8");
const drawn = Array.from(app.matchAll(/<Route path="([^"]+)"/g), (m) => m[1]);
assert.ok(drawn.length > 20);
assert.deepEqual([...SITE_PATHS].sort(), [...drawn].sort(), "the server's list and the app's routes are the same");

for (const path of ["/", "/shop", "/shop/", "/Shop", "/dresses", "/product/12", "/category/abayas", "/category/%D8%A3%D8%B7%D9%81%D8%A7%D9%84", "/admin/pos", "/order-confirmation/77"]) assert.ok(isSitePath(path), path);
for (const path of ["/product", "/product/12/more", "/anything", "/shopping", "/admin/none", "/category"]) assert.ok(!isSitePath(path), path);

const categories = [{ slug: "abayas", name: "Abayas" }, { slug: "tall-boots", name: "Tall Boots" }, { slug: "dresses", name: "Dresses" }, { slug: null, name: "Nameless" }];
for (const [from, to] of [
  ["/products", "/shop"], ["/Products/", "/shop"], ["/home", "/"], ["/sale", "/sales"], ["/login", "/auth"], ["/about-us", "/our-location"], ["/track-order", "/profile"],
  ["/abayas", "/category/abayas"], ["/category/dresses", "/dresses"], ["/dress", "/dresses"], ["/Tall-Boots", "/category/tall-boots"], ["/tall%20boots", "/category/tall-boots"], ["/shop/abayas", "/category/abayas"], ["/categories/tall_boots", "/category/tall-boots"],
  ["/index.html", "/"], ["/index.php", "/"], ["/shop.html", "/shop"], ["/Contact-us.htm", "/contact"], ["/abayas.html", "/category/abayas"],
] as const) assert.equal(movedTo(from, categories), to, from);
for (const path of ["/", "/nothing", "/category/abayas", "/category/none", "/product/999999", "/%E0%A4%A", "/nameless", "/wp-admin"]) assert.equal(movedTo(path, categories), null, path);
// Where they lead is a page of the shop, so nobody is sent round in a circle.
for (const from of ["home", "products", "sale", "login", "orders", "favorites", "bag", "contact-us", "about", "faqs", "returns", "privacy", "terms", "tracking"]) assert.ok(isSitePath(movedTo(`/${from}`, [])!), from);

console.log("site paths: all checks passed");
