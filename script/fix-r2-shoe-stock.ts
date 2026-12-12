/**
 * One-time fix for the shoes published from the R2 upload without a category
 * (December 2026). With no category the upload gave them no sizes, so they went on
 * the site with 0 stock. Each colour of such a shoe gets the new-shoes stock that the
 * R2 upload and Add Product use for shoes: 36:1, 37:2, 38:2, 39:2, 40:1.
 *
 * Only the product numbers given with --ids are changed (595-606, or 595,596,600).
 * A listed product is still left as it is when it already has sizes (its real stock is
 * never overwritten) or when it is in a category other than Shoes. Running it again is
 * safe: a fixed shoe has sizes and is skipped. The change goes into the admin undo log
 * ("تعديل N منتج"), so it can be taken back from سجل التراجع while nothing was sold.
 *
 *   node_modules/.bin/tsx script/fix-r2-shoe-stock.ts --ids=595-606           shows what it would change
 *   node_modules/.bin/tsx script/fix-r2-shoe-stock.ts --ids=595-606 --apply   changes it
 *   node_modules/.bin/tsx script/fix-r2-shoe-stock.ts                         lists shoes with no sizes (changes nothing)
 *
 * Run it from the site folder (it reads DATABASE_URL from .env).
 */
import "dotenv/config";
import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { db, pool } from "../server/db";
import { ensureAdminUndoTable } from "../server/adminUndo";
import { categories, products, subcategories } from "@shared/schema";

const NEW_SHOE_STOCK: Record<string, number> = { "36": 1, "37": 2, "38": 2, "39": 2, "40": 1 };
const SIZES = Object.keys(NEW_SHOE_STOCK);
const PER_COLOUR = Object.values(NEW_SHOE_STOCK).reduce((sum, qty) => sum + qty, 0);

const apply = process.argv.includes("--apply");
const idsArg = process.argv.find((arg) => arg.startsWith("--ids="))?.slice("--ids=".length) ?? "";

/** "595-606", "595,596,600" or "#0595" → product ids. */
function parseIds(text: string): number[] {
  const ids = new Set<number>();
  for (const part of text.split(",").map((p) => p.trim().replace(/#/g, "")).filter(Boolean)) {
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])].sort((a, b) => a - b);
      if (to - from > 500) throw new Error(`The range ${part} is too long.`);
      for (let id = from; id <= to; id++) ids.add(id);
    } else if (/^\d+$/.test(part)) {
      ids.add(Number(part));
    } else {
      throw new Error(`"${part}" is not a product number.`);
    }
  }
  return [...ids].filter((id) => id > 0).sort((a, b) => a - b);
}

const isEmpty = (value: unknown) =>
  value == null || (Array.isArray(value) ? value.length === 0 : typeof value === "object" && Object.keys(value as object).length === 0);

/** True when neither the product nor any of its colours has a single size. */
function hasNoSizes(p: any): boolean {
  const variants: any[] = Array.isArray(p.colorVariants) ? p.colorVariants : [];
  const variantSizes = variants.some((v) => !isEmpty(v?.sizeInventory) || !isEmpty(v?.sizes));
  return !variantSizes && isEmpty(p.sizeInventory) && isEmpty(p.sizes);
}

function withShoeStock(p: any) {
  const variants: any[] = Array.isArray(p.colorVariants) ? p.colorVariants : [];
  const colours = Math.max(variants.length, 1);
  return {
    colorVariants: variants.map((v) => ({ ...v, sizes: [...SIZES], sizeInventory: { ...NEW_SHOE_STOCK } })),
    sizes: [...SIZES],
    sizeInventory: Object.fromEntries(SIZES.map((size) => [size, NEW_SHOE_STOCK[size] * colours])),
    stockQuantity: PER_COLOUR * colours,
  };
}

const num = (id: number) => "#" + String(id).padStart(4, "0");
const colourCount = (p: any) => Math.max(Array.isArray(p.colorVariants) ? p.colorVariants.length : 0, 1);

async function main() {
  const [shoes] = await db.select().from(categories).where(eq(categories.slug, "shoes"));
  if (!shoes) {
    console.log("No category with the link 'shoes' was found. Nothing was changed.");
    return;
  }
  const shoeSubIds = new Set((await db.select({ id: subcategories.id }).from(subcategories)
    .where(eq(subcategories.categoryId, shoes.id))).map((row) => Number(row.id)));
  const inShoeSubcategory = (p: any) =>
    [p.subcategoryId, ...(Array.isArray(p.subcategoryIds) ? p.subcategoryIds : [])].some((id) => shoeSubIds.has(Number(id)));

  if (!idsArg) {
    // Without product numbers this only lists the shoes that have no sizes; it changes nothing.
    const shoeSubList = [...shoeSubIds];
    const inShoes = shoeSubList.length
      ? or(
          eq(products.categoryId, shoes.id),
          and(
            isNull(products.categoryId),
            or(
              inArray(products.subcategoryId, shoeSubList),
              sql`${products.subcategoryIds} && ARRAY[${sql.join(shoeSubList.map((id) => sql`${id}`), sql`, `)}]::integer[]`,
            ),
          ),
        )
      : eq(products.categoryId, shoes.id);
    const found = (await db.select().from(products)
      .where(and(inShoes, sql`COALESCE(${products.stockQuantity}, 0) = 0`, gte(products.createdAt, sql`now() - interval '30 days'`)))
      .orderBy(products.id)).filter(hasNoSizes);
    if (!found.length) console.log("No shoes without sizes were found.");
    for (const p of found) console.log(`  ${num(p.id)}  ${p.name}`);
    console.log("\nNothing was changed. To give stock, run it with --ids=<numbers> --apply.");
    return;
  }

  const ids = parseIds(idsArg);
  if (!ids.length) throw new Error("No product numbers were given.");
  const rows = new Map((await db.select().from(products).where(inArray(products.id, ids))).map((p) => [p.id, p]));

  const toFix: number[] = [];
  console.log(`Products ${idsArg}:`);
  for (const id of ids) {
    const p: any = rows.get(id);
    if (!p) {
      console.log(`  ${num(id)}  not found, skipped`);
    } else if (!hasNoSizes(p)) {
      console.log(`  ${num(id)}  ${p.name}  already has sizes (stock ${p.stockQuantity ?? 0}), left as it is`);
    } else if (p.categoryId != null && Number(p.categoryId) !== Number(shoes.id) && !inShoeSubcategory(p)) {
      console.log(`  ${num(id)}  ${p.name}  is in another category, not Shoes: left as it is`);
    } else {
      toFix.push(id);
      console.log(`  ${num(id)}  ${p.name}  -> ${colourCount(p)} colour(s) x ${PER_COLOUR} pieces (36:1 37:2 38:2 39:2 40:1)`);
    }
  }
  if (!toFix.length) {
    console.log("\nNothing to change.");
    return;
  }
  if (!apply) {
    console.log(`\nNothing was changed. Run again with --apply to give these ${toFix.length} product(s) this stock.`);
    return;
  }

  await ensureAdminUndoTable();
  await db.transaction(async (tx) => {
    // Read again inside the change, locked, so a sale at this moment is never overwritten.
    const locked = (await tx.select().from(products).where(inArray(products.id, toFix)).for("update")).filter(hasNoSizes);
    if (!locked.length) {
      console.log("\nNothing to change.");
      return;
    }
    const before = JSON.parse(JSON.stringify(locked.sort((a, b) => a.id - b.id)));
    for (const p of locked) {
      await tx.update(products).set(withShoeStock(p) as any).where(eq(products.id, p.id));
    }
    const lockedIds = locked.map((p) => p.id);
    const after = JSON.parse(JSON.stringify(
      (await tx.select().from(products).where(inArray(products.id, lockedIds))).sort((a, b) => a.id - b.id),
    ));
    // Shown in the admin undo log like a bulk edit, so it can be undone from there.
    const admin = await tx.execute(sql`SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`);
    const actorId = Number((admin as any).rows?.[0]?.id) || 0;
    const name = locked.length > 1 ? `${locked.length} products` : String(locked[0].name).slice(0, 150);
    await tx.execute(sql`
      INSERT INTO admin_undo_history (actor_id, entity_type, operation, entity_name, before_state, after_state)
      VALUES (${actorId}, 'product', 'update', ${name}, ${JSON.stringify(before)}::jsonb, ${JSON.stringify(after)}::jsonb)
    `);
    console.log(`\nDone: ${locked.length} product(s) now have the new-shoes stock.`);
  });
}

main()
  .catch((err) => {
    console.error("The stock fix failed, and nothing was changed:", err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
