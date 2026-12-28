import assert from "node:assert/strict";
import { listen, partsWritten } from "../server/shopNews";
import { PUBLIC_PARTS, SHOP_PARTS, partsOf, type ShopPart } from "../shared/shopNews";

/* The news an open page brings its data again by: which part of the shop a statement changes, when it is said, and
   what each answer of the server is made of. Run with: node_modules/.bin/tsx script/test-shop-news.ts */

/* ── Statements ── */
const writes: [string, ShopPart[]][] = [
  [`insert into "pos_orders" ("id", "note") values (default, $1) returning "id"`, ["invoices"]],
  [`update "products" set "stock_quantity" = $1 where "products"."id" = $2`, ["products"]],
  [`delete from "categories" where "categories"."id" = $1`, ["categories"]],
  [`UPDATE products SET price = 5`, ["products"]],
  [`INSERT INTO public.site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2`, ["settings"]],
  [`insert into "site_visits" ("path") values ($1)`, ["visits"]],
  [`WITH gone AS (DELETE FROM orders WHERE id = 1 RETURNING id) INSERT INTO audit_logs (action) SELECT 'x' FROM gone`, ["orders", "activity"]],
  [`truncate table "reviews"`, ["reviews"]],
  [`insert into "a_new_table" ("id") values (1)`, ["other"]],
  // Nobody's page is made of these.
  [`UPDATE session SET expire = $1 WHERE sid = $2`, []],
  [`insert into "cart_items" ("user_id") values ($1)`, []],
  [`insert into catalog_backup_products select * from products`, []],
  // These write nothing.
  [`select "id", "update" from "products" where "name" = $1 for update`, []],
  [`SELECT * FROM products WHERE id = $1 FOR NO KEY UPDATE`, []],
];
for (const [statement, parts] of writes) assert.deepEqual(partsWritten(statement).sort(), [...parts].sort(), statement);

/* ── When it is said ── */
const said: ShopPart[][] = [];
const client = {
  query: (...args: any[]): any => {
    const statement = typeof args[0] === "string" ? args[0] : args[0].text;
    const back = args[args.length - 1];
    const result = { rowCount: /nothing/.test(statement) ? 0 : 1 };
    const error = /broken/.test(statement) ? new Error("broken") : null;
    if (typeof back === "function") return void back(error, result);
    return error ? Promise.reject(error) : Promise.resolve(result);
  },
};
listen(client, (parts) => said.push([...parts].sort()));
const heard = () => said.splice(0);

await client.query("update products set price = 1");
assert.deepEqual(heard(), [["products"]], "at once, outside a transaction");
await client.query({ text: "update products set price = 1 where 'nothing' = 'x'" });
assert.deepEqual(heard(), [], "a statement that found nothing changed nothing");
await client.query("select * from products");
assert.deepEqual(heard(), [], "reading isn't news");
await assert.rejects(client.query("update products set broken = 1"));
assert.deepEqual(heard(), [], "one that failed changed nothing");
await new Promise<void>((done) => client.query("delete from orders where id = $1", [1], () => done()));
assert.deepEqual(heard(), [["orders"]], "asked with a callback");
await new Promise<void>((done) => client.query("delete from orders where broken = 1", () => done()));
assert.deepEqual(heard(), []);

await client.query("begin");
await client.query("insert into pos_orders (id) values (1)");
await client.query("update products set stock_quantity = 0");
assert.deepEqual(heard(), [], "not before it is kept");
await client.query("commit");
assert.deepEqual(heard(), [["invoices", "products"]], "all of it at once, when it is kept");
await client.query("BEGIN");
await client.query("update products set price = 2");
await client.query("ROLLBACK");
assert.deepEqual(heard(), [], "taken back: nothing changed");
await client.query("begin isolation level serializable");
await client.query("savepoint sp1");
await client.query("update reviews set text = 'x'");
await client.query("rollback to savepoint sp1");
await client.query("update categories set name = 'x'");
await client.query("commit");
assert.ok(heard()[0].includes("categories"), "a part of it taken back doesn't end it");
await client.query("update products set price = 3");
assert.deepEqual(heard(), [["products"]], "and after it, at once again");

/* ── What each answer is made of ── */
const of = (...key: unknown[]) => partsOf(key);
assert.deepEqual(of("/api/products"), ["products", "categories"]);
assert.deepEqual(of("/api/products", 12), ["products", "categories"]);
assert.ok(of("/api/products/best-sellers?limit=8").includes("invoices"));
assert.ok(of("/api/pos/orders").includes("invoices"));
assert.deepEqual(of("/api/auth/user"), [], "who is signed in isn't asked again by every sale");
for (const part of SHOP_PARTS.filter((p) => p !== "visits" && p !== "activity")) assert.ok(of("/api/something-new").includes(part), "what isn't known is made of everything");
assert.ok(!of("/api/something-new").includes("visits"));
for (const part of PUBLIC_PARTS) assert.ok(["products", "categories", "settings", "reviews"].includes(part), "customers hear about the shop, not about its sales");

console.log("shop news: all checks passed");
