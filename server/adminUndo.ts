import type { Express, Request, Response, NextFunction } from "express";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import { products, categories, subcategories } from "@shared/schema";

type Entity = "product" | "category" | "subcategory" | "setting";
type Operation = "create" | "update" | "delete";
/** `keys` is used for site settings (the content page and every other setting), which have no id. */
type UndoSpec = { entity: Entity; operation: Operation; ids: number[]; keys?: string[] };
type Row = Record<string, any>;

/** Why an undo cannot be done, in both admin languages (the toast shows the admin's language). */
class UndoError extends Error {
  messageAr: string;
  status: number;
  constructor(messageAr: string, messageEn: string, status = 409) {
    super(messageEn);
    this.name = "UndoError";
    this.messageAr = messageAr;
    this.status = status;
  }
}

let tablePromise: Promise<void> | null = null;
export function ensureAdminUndoTable(): Promise<void> {
  if (!tablePromise) {
    tablePromise = db.execute(sql`
      CREATE TABLE IF NOT EXISTS admin_undo_history (
        id bigserial PRIMARY KEY,
        created_at timestamptz NOT NULL DEFAULT now(),
        undone_at timestamptz,
        actor_id integer NOT NULL,
        undone_by integer,
        entity_type text NOT NULL,
        operation text NOT NULL,
        entity_name text,
        before_state jsonb NOT NULL,
        after_state jsonb NOT NULL
      )
    `).then(() => undefined).catch((error) => {
      tablePromise = null;
      throw error;
    });
  }
  return tablePromise;
}

function selectSpec(req: Request): UndoSpec | null {
  const path = req.path;
  const method = req.method;
  const productId = path.match(/^\/api\/products\/(\d+)$/);
  const categoryId = path.match(/^\/api\/categories\/(\d+)$/);
  const subcategoryId = path.match(/^\/api\/subcategories\/(\d+)$/);
  if (path === "/api/products" && method === "POST") {
    return { entity: "product", operation: "create", ids: [] };
  }
  // Publishing many products at once (the R2 upload) is one entry, undone in one step.
  if (path === "/api/admin/bulk-create" && method === "POST") {
    return { entity: "product", operation: "create", ids: [] };
  }
  if (path === "/api/categories" && method === "POST") {
    return { entity: "category", operation: "create", ids: [] };
  }
  if (path === "/api/subcategories" && method === "POST") {
    return { entity: "subcategory", operation: "create", ids: [] };
  }
  if (productId && method === "PUT") {
    return { entity: "product", operation: "update", ids: [Number(productId[1])] };
  }
  if (method === "PATCH" && ["/api/products/bulk-edit", "/api/products/bulk-flags"].includes(path)) {
    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids: number[] = rawIds.map(Number).filter((v) => Number.isInteger(v) && v > 0);
    if (!ids.length || ids.length > 500) return null;
    return { entity: "product", operation: "update", ids: [...new Set(ids)] };
  }
  if (categoryId && method === "PATCH") {
    return { entity: "category", operation: "update", ids: [Number(categoryId[1])] };
  }
  if (subcategoryId && method === "PATCH") {
    return { entity: "subcategory", operation: "update", ids: [Number(subcategoryId[1])] };
  }
  // The content page and every other admin setting (banners, photos, videos, texts,
  // delivery prices, switches…) are saved as site settings, one key or many at a time.
  if (method === "POST" && path === "/api/site-settings") {
    const key = String(req.body?.key || "");
    return key ? { entity: "setting", operation: "update", ids: [], keys: [key] } : null;
  }
  if (method === "POST" && path === "/api/site-settings/bulk") {
    const keys = req.body && typeof req.body === "object" ? Object.keys(req.body).slice(0, 2000) : [];
    return keys.length ? { entity: "setting", operation: "update", ids: [], keys } : null;
  }
  return null;
}

/** Current value of each setting key (null when the key does not exist yet), sorted by key. */
async function getSettings(conn: any, keys: string[]): Promise<Row[]> {
  if (!keys.length) return [];
  const found = await conn.execute(sql`SELECT key, value FROM site_settings WHERE key = ANY(${sql.raw("ARRAY[" + keys.map((k) => "'" + k.replace(/'/g, "''") + "'").join(",") + "]::text[]")})`);
  const map = new Map<string, string>(((found as any).rows || []).map((r: any) => [r.key, r.value]));
  return [...new Set(keys)].sort().map((key) => ({ key, value: map.has(key) ? map.get(key) : null }));
}

async function getRows(conn: any, entity: Entity, ids: number[], lock = false): Promise<Row[]> {
  if (!ids.length) return [];
  const table = entity === "product" ? products : entity === "category" ? categories : subcategories;
  const query = conn.select().from(table).where(inArray(table.id, ids));
  // Inside an undo the rows are locked, so a sale at the same moment cannot be overwritten.
  const rows: any[] = lock ? await query.for("update") : await query;
  return JSON.parse(JSON.stringify(rows.sort((a, b) => a.id - b.id)));
}

function stableJSON(value: any): string {
  return JSON.stringify(value, (_key, val) => {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      return Object.keys(val).sort().reduce((acc: any, key) => {
        acc[key] = val[key];
        return acc;
      }, {});
    }
    return val;
  });
}

function same(a: unknown, b: unknown): boolean {
  return stableJSON(a ?? null) === stableJSON(b ?? null);
}

/* ── Fields ──────────────────────────────────────────────────────────── */

/** Made in the background from the product's own photos (see autoViews.ts): never restored, never in the way of an undo. */
const BACKGROUND_FIELDS = new Set(["autoViews"]);
/** Never changed by an edit. */
const FIXED_FIELDS = new Set(["id", "createdAt", "updatedAt"]);
/** A colour's stock moves with every sale, so it is compared apart from the colour's name and photos. */
const VARIANT_STOCK = "colorVariants:stock";
const STOCK_FIELDS = new Set(["stockQuantity", "sizeInventory", VARIANT_STOCK]);

const FIELD_LABELS: Record<string, [string, string]> = {
  name: ["الاسم", "name"],
  nameAr: ["الاسم العربي", "Arabic name"],
  nameEn: ["الاسم الإنجليزي", "English name"],
  description: ["الوصف", "description"],
  descriptionEn: ["الوصف الإنجليزي", "English description"],
  price: ["السعر", "price"],
  discountPrice: ["سعر الخصم", "sale price"],
  costPrice: ["التكلفة", "cost"],
  categoryId: ["الفئة", "category"],
  subcategoryId: ["الفئة الفرعية", "subcategory"],
  subcategoryIds: ["الفئات الفرعية", "subcategories"],
  mainImage: ["الصورة الرئيسية", "main photo"],
  images: ["الصور", "photos"],
  videoUrl: ["الفيديو", "video"],
  colorVariants: ["الألوان وصورها", "colours and their photos"],
  [VARIANT_STOCK]: ["مخزون الألوان", "colour stock"],
  stockQuantity: ["المخزون", "stock"],
  sizeInventory: ["مخزون المقاسات", "stock per size"],
  sizes: ["المقاسات", "sizes"],
  colors: ["الألوان", "colours"],
  brand: ["الماركة", "brand"],
  barcode: ["الباركود", "barcode"],
  isFeatured: ["مميز", "featured"],
  isNewArrival: ["جديد", "new arrival"],
  isBestSeller: ["الأكثر مبيعاً", "best seller"],
  slug: ["الرابط", "link"],
  image: ["الصورة", "picture"],
  showOnHome: ["الظهور في الرئيسية", "shown on the home page"],
  sizeGuide: ["دليل المقاسات", "size guide"],
  isActive: ["التفعيل", "active"],
};

function fieldLabel(field: string): { ar: string; en: string } {
  const label = FIELD_LABELS[field];
  return label ? { ar: label[0], en: label[1] } : { ar: field, en: field };
}

function variantLook(value: unknown): unknown {
  if (!Array.isArray(value)) return value ?? null;
  return value.map((variant) => {
    if (!variant || typeof variant !== "object") return variant;
    const { sizeInventory: _stock, ...look } = variant as Row;
    return look;
  });
}

function variantStock(value: unknown): unknown {
  if (!Array.isArray(value)) return value ?? null;
  return value.map((variant) => (variant && typeof variant === "object" ? (variant as Row).sizeInventory ?? null : null));
}

/** The fields an undo looks at, taken from the recorded rows: a product's colours count twice, for their look and for their stock. */
function comparableFields(entity: Entity, rows: Row[]): string[] {
  const keys = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row || {})) keys.add(key);
  const out: string[] = [];
  for (const key of keys) {
    if (FIXED_FIELDS.has(key) || BACKGROUND_FIELDS.has(key)) continue;
    out.push(key);
    if (entity === "product" && key === "colorVariants") out.push(VARIANT_STOCK);
  }
  return out;
}

function readField(entity: Entity, row: Row | undefined, field: string): unknown {
  if (!row) return null;
  if (entity === "product" && field === "colorVariants") return variantLook(row.colorVariants);
  if (entity === "product" && field === VARIANT_STOCK) return variantStock(row.colorVariants);
  return row[field] ?? null;
}

type ItemName = { ar: string; en: string };
const ARABIC = /[؀-ۿ]/;

/**
 * An item's name in each admin language. The English one never holds Arabic letters (the
 * English admin shows English only, and its error toast drops a message with Arabic in it):
 * a product without an English name is called by its number.
 */
function itemName(entity: Entity, row: Row | undefined, id: number): ItemName {
  const short = (s: string) => (s.length > 60 ? s.slice(0, 60) + "…" : s);
  const main = String(row?.name || "").trim();
  const ar = entity === "product" ? main : String(row?.nameAr || "").trim() || main;
  const enName = entity === "product" ? String(row?.nameEn || "").trim() || main : main;
  const fallback = entity === "product" ? `product #${String(id).padStart(4, "0")}` : `#${id}`;
  return {
    ar: ar ? short(ar) : "#" + String(id).padStart(4, "0"),
    en: enName && !ARABIC.test(enName) ? short(enName) : fallback,
  };
}

/* ── Reverting ───────────────────────────────────────────────────────── */

function conflictError(name: ItemName, field: string): UndoError {
  if (STOCK_FIELDS.has(field)) {
    return new UndoError(
      `لا يمكن التراجع: تغيّر مخزون «${name.ar}» بعد هذه العملية (بيع أو تعديل مخزون)، والتراجع لا يُرجع المخزون إلى الوراء.`,
      `Can't undo: the stock of "${name.en}" changed after this action (a sale or a stock edit), and an undo never moves stock back.`,
    );
  }
  const label = fieldLabel(field);
  return new UndoError(
    `لا يمكن التراجع: تغيّر «${label.ar}» في «${name.ar}» بعد هذه العملية. تراجع أولاً عن التعديل الأحدث (أعلى القائمة) ثم أعد المحاولة.`,
    `Can't undo: the ${label.en} of "${name.en}" changed after this action. Undo the newer change first (it is higher in the list), then try again.`,
  );
}

/**
 * What to write to put back what one recorded edit changed, field by field. A field is
 * restored while it still holds the value the edit gave it, so other changes made since
 * (a sale, the automatic photo views, an edit of another field) never stop the undo and
 * are kept. A field the edit changed and something changed again later stops it, so a
 * newer change is never lost.
 */
function planUpdate(entity: Entity, before: Row, after: Row, current: Row | undefined, id: number): Row {
  const name = itemName(entity, current ?? after ?? before, id);
  if (!current) {
    throw new UndoError(`لا يمكن التراجع: «${name.ar}» حُذف بعد هذه العملية.`, `Can't undo: "${name.en}" was deleted after this action.`);
  }
  const restore = new Set<string>();
  for (const field of comparableFields(entity, [before, after])) {
    const was = readField(entity, before, field);
    const made = readField(entity, after, field);
    if (same(was, made)) continue; // this action did not change it
    const now = readField(entity, current, field);
    if (same(now, made)) restore.add(field);
    else if (same(now, was)) continue; // already back to the old value
    else throw conflictError(name, field);
  }

  const patch: Row = {};
  for (const field of restore) {
    if (field === "colorVariants" || field === VARIANT_STOCK) continue;
    patch[field] = before[field] ?? null;
  }
  if (restore.has("colorVariants") || restore.has(VARIANT_STOCK)) {
    const lookFrom = restore.has("colorVariants") ? before.colorVariants : current.colorVariants;
    const stockFrom = restore.has(VARIANT_STOCK) ? before.colorVariants : current.colorVariants;
    if (lookFrom === stockFrom) {
      patch.colorVariants = lookFrom ?? [];
    } else {
      // Only one of the two is put back (the colours' look, or their stock): joined colour by colour.
      const looks: Row[] = Array.isArray(lookFrom) ? lookFrom : [];
      const stocks: Row[] = Array.isArray(stockFrom) ? stockFrom : [];
      if (looks.length !== stocks.length) throw conflictError(name, VARIANT_STOCK);
      patch.colorVariants = looks.map((variant, index) => ({ ...variant, sizeInventory: stocks[index]?.sizeInventory ?? {} }));
    }
  }
  return patch;
}

const REFERENCE_LABELS: Record<string, [string, string]> = {
  order_items: ["طلبات من الموقع", "website orders"],
  cart_items: ["سلة أحد الزبائن", "a customer's cart"],
  wishlist: ["مفضلة أحد الزبائن", "a customer's wishlist"],
  reviews: ["تقييمات", "reviews"],
  exchange_requests: ["طلبات استبدال", "exchange requests"],
  products: ["منتجات", "products"],
  subcategories: ["فئات فرعية", "subcategories"],
};

function referencedError(name: ItemName, ar: string, en: string): UndoError {
  return new UndoError(
    `لا يمكن التراجع عن الإضافة: «${name.ar}» مرتبط بـ${ar}.`,
    `Can't undo the addition: "${name.en}" is linked to ${en}.`,
  );
}

async function tableExists(tx: any, table: string): Promise<boolean> {
  const found = await tx.execute(sql`SELECT to_regclass(${"public." + table}) AS relation`);
  return !!(found as any).rows?.[0]?.relation;
}

// Before undoing a creation, check every database foreign-key reference,
// including CASCADE references, so removing the new record never silently
// removes a subsequent order, wishlist item or other related data.
async function assertNotReferenced(tx: any, entity: Entity, id: number, name: ItemName): Promise<void> {
  const table = entity === "product" ? "products" : entity === "category" ? "categories" : "subcategories";
  const refs = await tx.execute(sql`
    SELECT ns.nspname AS schema_name, cl.relname AS table_name, att.attname AS column_name
    FROM pg_constraint fk
    JOIN pg_class cl ON cl.oid = fk.conrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace
    JOIN pg_attribute att ON att.attrelid = cl.oid AND att.attnum = fk.conkey[1]
    WHERE fk.contype = 'f'
      AND fk.confrelid = to_regclass(${"public." + table})
      AND array_length(fk.conkey, 1) = 1
  `);
  for (const ref of ((refs as any).rows || [])) {
    const identifier = (v: string) => '"' + v.replace(/"/g, '""') + '"';
    const relatedTable = sql.raw(identifier(ref.schema_name) + "." + identifier(ref.table_name));
    const relatedColumn = sql.raw(identifier(ref.column_name));
    const found = await tx.execute(sql`
      SELECT EXISTS(SELECT 1 FROM ${relatedTable} WHERE ${relatedColumn} = ${id}) AS in_use
    `);
    if ((found as any).rows?.[0]?.in_use) {
      const label = REFERENCE_LABELS[String(ref.table_name)] || ["بيانات أخرى", "other records"];
      throw referencedError(name, label[0], label[1]);
    }
  }
  if (entity === "product") {
    // POS invoices store item references in JSONB, not as foreign keys.
    // Prevent deleting a product with POS history even though PostgreSQL
    // would otherwise allow it and leave the invoice referring to a missing ID.
    if (await tableExists(tx, "pos_orders")) {
      const pos = await tx.execute(sql`
        SELECT EXISTS(
          SELECT 1 FROM pos_orders
          WHERE items @> ${JSON.stringify([{ productId: id }])}::jsonb
        ) AS in_use
      `);
      if ((pos as any).rows?.[0]?.in_use) throw referencedError(name, "فاتورة في نقطة البيع", "a POS invoice");
    }
    if (await tableExists(tx, "product_groups")) {
      const groups = await tx.execute(sql`
        SELECT EXISTS(SELECT 1 FROM product_groups WHERE ${id} = ANY(product_ids)) AS in_use
      `);
      if ((groups as any).rows?.[0]?.in_use) throw referencedError(name, "مجموعة منتجات", "a product group");
    }
  }
  if (entity === "subcategory") {
    // A product can be in a subcategory through its list of subcategories, which has no foreign key.
    const used = await tx.execute(sql`SELECT EXISTS(SELECT 1 FROM products WHERE ${id} = ANY(subcategory_ids)) AS in_use`);
    if ((used as any).rows?.[0]?.in_use) throw referencedError(name, "منتجات", "products");
  }
  if (entity === "category" || entity === "subcategory") {
    // Discount codes keep the categories they apply to (or skip) in lists, without a foreign key.
    // Only columns that exist are read: a failed statement would end the whole undo.
    const prefix = entity === "category" ? "category" : "subcategory";
    const columns = await tx.execute(sql`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'discount_codes'
        AND column_name IN (${prefix + "_ids"}, ${prefix + "_exclude_ids"})
    `);
    for (const column of ((columns as any).rows || []).map((row: any) => String(row.column_name))) {
      const used = await tx.execute(sql`
        SELECT EXISTS(SELECT 1 FROM discount_codes WHERE ${id} = ANY(${sql.raw('"' + column + '"')})) AS in_use
      `);
      if ((used as any).rows?.[0]?.in_use) throw referencedError(name, "كود خصم", "a discount code");
    }
  }
}

/** Takes back an addition: each added item is removed again, unless it was used or edited since. */
async function undoCreate(tx: any, entity: Entity, added: Row[]): Promise<void> {
  const ids = added.map((row) => Number(row.id)).filter((id) => Number.isInteger(id) && id > 0);
  const current = new Map((await getRows(tx, entity, ids, true)).map((row) => [Number(row.id), row]));
  for (const row of added) {
    const id = Number(row.id);
    const now = current.get(id);
    if (!now) continue; // already removed since
    const name = itemName(entity, now, id);
    // An edit made after the addition stops the undo (stock and the automatic photo views aside).
    const editedSince = comparableFields(entity, [row])
      .some((field) => !STOCK_FIELDS.has(field) && !same(readField(entity, row, field), readField(entity, now, field)));
    if (editedSince) {
      throw new UndoError(
        `لا يمكن التراجع عن الإضافة: «${name.ar}» عُدّل بعد إضافته. تراجع أولاً عن تعديلاته الأحدث (أعلى القائمة)، أو احذفه من صفحته.`,
        `Can't undo the addition: "${name.en}" was edited after it was added. Undo its newer edits first (higher in the list), or delete it from its page.`,
      );
    }
    await assertNotReferenced(tx, entity, id, name);
  }
  for (const id of ids) {
    if (!current.has(id)) continue;
    if (entity === "product") {
      // Its view and add-to-cart counts (kept without a foreign key) go with it.
      if (await tableExists(tx, "product_events")) await tx.execute(sql`DELETE FROM product_events WHERE product_id = ${id}`);
      await tx.delete(products).where(eq(products.id, id));
    } else if (entity === "category") {
      await tx.delete(categories).where(eq(categories.id, id));
    } else {
      await tx.delete(subcategories).where(eq(subcategories.id, id));
    }
  }
}

function restoreDates(row: Row): Row {
  const copy = { ...row };
  if (typeof copy.createdAt === "string") copy.createdAt = new Date(copy.createdAt);
  return copy;
}

/* ── What changed, for the log ───────────────────────────────────────── */

type Names = { category: Map<number, { ar: string; en: string }>; subcategory: Map<number, { ar: string; en: string }> };
type Shown = { ar: string | null; en: string | null };
type Change = { field: string; labelAr: string; labelEn: string; item?: string; itemEn?: string; before: string | null; after: string | null; beforeEn?: string | null; afterEn?: string | null };

function plainText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return s.length > 600 ? s.slice(0, 600) + "…" : s;
}

function showValue(entity: Entity, field: string, value: unknown, names: Names): Shown {
  const both = (text: string | null): Shown => ({ ar: text, en: text });
  if (value === null || value === undefined || value === "") return both(null);
  // The cost stays behind its password, also in the log.
  if (field === "costPrice") return both("••••");
  if (typeof value === "boolean") return { ar: value ? "نعم" : "لا", en: value ? "Yes" : "No" };
  const named = (ids: unknown[], map: Names["category"]): Shown => {
    const list = ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).map((id) => map.get(id) ?? { ar: "#" + id, en: "#" + id });
    if (!list.length) return both(null);
    return { ar: list.map((n) => n.ar).join("، "), en: list.map((n) => n.en).join(", ") };
  };
  if (field === "categoryId" && entity !== "category") return named([value], names.category);
  if (entity === "product" && field === "subcategoryId") return named([value], names.subcategory);
  if (entity === "product" && field === "subcategoryIds" && Array.isArray(value)) return named(value, names.subcategory);
  if (entity === "product" && field === "colorVariants" && Array.isArray(value)) {
    const list = value.map((v: any) => {
      const photos = Array.isArray(v?.media) ? v.media.filter((m: any) => m?.type === "image").length : 0;
      const videos = Array.isArray(v?.media) ? v.media.filter((m: any) => m?.type === "video").length : 0;
      return { name: String(v?.name || "—"), photos, videos };
    });
    return {
      ar: list.map((v) => `${v.name} (${v.photos} صور${v.videos ? `، ${v.videos} فيديو` : ""})`).join(" · ") || null,
      en: list.map((v) => `${v.name} (${v.photos} photos${v.videos ? `, ${v.videos} videos` : ""})`).join(" · ") || null,
    };
  }
  if (entity === "product" && field === VARIANT_STOCK && Array.isArray(value)) {
    const total = value.reduce((sum: number, inv: any) => sum + Object.values(inv || {}).reduce((s: number, q: any) => s + (Number(q) || 0), 0), 0);
    return { ar: `${total} قطعة`, en: `${total} pieces` };
  }
  if (field === "sizeInventory" && value && typeof value === "object" && !Array.isArray(value)) {
    return both(Object.entries(value as Row).map(([size, qty]) => `${size}: ${qty}`).join(" · ") || null);
  }
  return both(plainText(value));
}

function describeChanges(entity: Entity, operation: string, before: Row[], after: Row[], names: Names): Change[] {
  const out: Change[] = [];
  if (entity === "setting") {
    const prev = new Map(before.map((r) => [r.key, r.value]));
    for (const r of after.slice(0, 40)) {
      out.push({ field: String(r.key), labelAr: String(r.key), labelEn: String(r.key), before: plainText(prev.get(r.key)), after: plainText(r.value) });
    }
    return out;
  }
  const many = Math.max(before.length, after.length) > 1;
  if (operation === "create") {
    // An addition of several products lists which ones were added.
    if (!many) return [];
    for (const row of after.slice(0, 40)) {
      const name = itemName(entity, row, Number(row.id));
      out.push({ field: "name", labelAr: "منتج مضاف", labelEn: "Added product", before: null, after: name.ar, beforeEn: null, afterEn: name.en });
    }
    return out;
  }
  if (operation !== "update") return [];
  const beforeById = new Map(before.map((row) => [Number(row.id), row]));
  for (const made of after) {
    const was = beforeById.get(Number(made.id));
    if (!was) continue;
    // The main subcategory is the first of the list, so the list alone is shown when both changed.
    const listChanged = entity === "product" && !same(was.subcategoryIds, made.subcategoryIds);
    for (const field of comparableFields(entity, [was, made])) {
      if (listChanged && field === "subcategoryId") continue;
      const a = readField(entity, was, field);
      const b = readField(entity, made, field);
      if (same(a, b)) continue;
      const label = fieldLabel(field);
      const shownBefore = showValue(entity, field, a, names);
      const shownAfter = showValue(entity, field, b, names);
      out.push({
        field,
        labelAr: label.ar,
        labelEn: label.en,
        item: many ? itemName(entity, made, Number(made.id)).ar : undefined,
        itemEn: many ? itemName(entity, made, Number(made.id)).en : undefined,
        before: shownBefore.ar,
        after: shownAfter.ar,
        beforeEn: shownBefore.en,
        afterEn: shownAfter.en,
      });
      if (out.length >= 40) return out;
    }
  }
  return out;
}

async function loadNames(): Promise<Names> {
  const [cats, subs] = await Promise.all([db.select().from(categories), db.select().from(subcategories)]);
  const label = (row: any) => ({ ar: String(row.nameAr || row.name || "#" + row.id), en: String(row.name || row.nameAr || "#" + row.id) });
  return {
    category: new Map(cats.map((row: any) => [Number(row.id), label(row)])),
    subcategory: new Map(subs.map((row: any) => [Number(row.id), label(row)])),
  };
}

/* ── Recording ───────────────────────────────────────────────────────── */

// Capture the actual DB state before and after a successful admin mutation.
// This history is server-side, survives reloads, and never stores passwords
// or the customer's data. Stock/POS changes are deliberately not rewindable.
export async function adminUndoMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated() || (req.user as any)?.role !== "admin") return next();
  const spec = selectSpec(req);
  if (!spec) return next();
  try {
    await ensureAdminUndoTable();
    const before = spec.entity === "setting" ? await getSettings(db, spec.keys || []) : await getRows(db, spec.entity, spec.ids);
    const originalJson = res.json.bind(res);
    let handled = false;
    res.json = ((payload: any) => {
      if (handled || res.statusCode >= 400) return originalJson(payload);
      handled = true;
      void (async () => {
        try {
          if (spec.entity === "setting") {
            const afterAll = await getSettings(db, spec.keys || []);
            const prev = new Map(before.map((r) => [r.key, r.value]));
            // Only the settings that really changed are kept, so the log stays readable.
            const changed = afterAll.filter((r) => (prev.get(r.key) ?? null) !== (r.value ?? null));
            if (changed.length) {
              const beforeChanged = changed.map((r) => ({ key: r.key, value: prev.get(r.key) ?? null }));
              const name = changed.length === 1 ? String(changed[0].key) : changed.length + " settings";
              await db.execute(sql`
                INSERT INTO admin_undo_history
                  (actor_id, entity_type, operation, entity_name, before_state, after_state)
                VALUES (${Number((req.user as any).id)}, 'setting', 'update',
                        ${name.slice(0, 150)}, ${JSON.stringify(beforeChanged)}::jsonb, ${JSON.stringify(changed)}::jsonb)
              `);
            }
            return;
          }
          const createdIds = (): number[] => {
            const many = payload?.data?.ids ?? payload?.ids;
            if (Array.isArray(many)) return [...new Set(many.map(Number).filter((v: number) => Number.isInteger(v) && v > 0))];
            const one = Number(payload?.data?.id ?? payload?.id);
            return Number.isInteger(one) && one > 0 ? [one] : [];
          };
          const ids = spec.operation === "create" ? createdIds() : spec.ids;
          const after = await getRows(db, spec.entity, ids);
          if (ids.length && stableJSON(before) !== stableJSON(after)) {
            const first = after[0] ?? before[0];
            const name = ids.length > 1
              ? ids.length + " products"
              : String(first?.name || "#" + ids[0]).slice(0, 150);
            await db.execute(sql`
              INSERT INTO admin_undo_history
                (actor_id, entity_type, operation, entity_name, before_state, after_state)
              VALUES (${Number((req.user as any).id)}, ${spec.entity}, ${spec.operation},
                      ${name}, ${JSON.stringify(before)}::jsonb, ${JSON.stringify(after)}::jsonb)
            `);
          }
        } catch (error) {
          console.error("[admin-undo] Could not record change", error);
        } finally {
          if (!res.headersSent) originalJson(payload);
        }
      })();
      return res;
    }) as any;
    next();
  } catch (error) {
    console.error("[admin-undo] History unavailable", error);
    next();
  }
}

/* ── Routes ──────────────────────────────────────────────────────────── */

export function registerAdminUndoRoutes(app: Express): void {
  app.get("/api/admin/undo-history", async (req, res) => {
    if (!req.isAuthenticated() || (req.user as any).role !== "admin") {
      return res.status(401).json({ message: "Unauthorized" });
    }
    try {
      await ensureAdminUndoTable();
      const history = await db.execute(sql`
        SELECT id, created_at AS "createdAt", undone_at AS "undoneAt",
               entity_type AS "entityType", operation, entity_name AS "entityName",
               actor_id AS "actorId", undone_by AS "undoneBy",
               before_state AS "beforeState", after_state AS "afterState"
        FROM admin_undo_history ORDER BY id DESC LIMIT 120
      `);
      const names = await loadNames().catch((): Names => ({ category: new Map(), subcategory: new Map() }));
      res.setHeader("Cache-Control", "no-store");
      // Each entry carries what changed (old value → new value); the full snapshots stay on the server.
      return res.json(((history as any).rows ?? []).map((row: any) => {
        const { beforeState, afterState, ...rest } = row;
        let changes: Change[] = [];
        try {
          changes = describeChanges(row.entityType, row.operation, Array.isArray(beforeState) ? beforeState : [], Array.isArray(afterState) ? afterState : [], names);
        } catch {
          /* an unreadable old entry simply shows no details */
        }
        const count = Math.max(Array.isArray(beforeState) ? beforeState.length : 0, Array.isArray(afterState) ? afterState.length : 0);
        return { ...rest, itemCount: count, changes };
      }));
    } catch (error) {
      return res.status(500).json({ message: "Could not load undo history", messageAr: "تعذّر تحميل سجل التراجع" });
    }
  });

  app.post("/api/admin/undo-history/:id/undo", async (req, res) => {
    if (!req.isAuthenticated() || (req.user as any).role !== "admin") {
      return res.status(401).json({ message: "Unauthorized" });
    }
    const historyId = Number(req.params.id);
    if (!Number.isSafeInteger(historyId) || historyId <= 0) {
      return res.status(400).json({ message: "Invalid history item", messageAr: "عملية غير صالحة" });
    }
    try {
      await ensureAdminUndoTable();
      await db.transaction(async (tx) => {
        const response = await tx.execute(sql`
          SELECT * FROM admin_undo_history WHERE id = ${historyId} FOR UPDATE
        `);
        const entry = ((response as any).rows ?? [])[0];
        if (!entry) throw new UndoError("لم يُعثر على هذه العملية في السجل.", "This action was not found in the history.", 404);
        if (entry.undone_at) throw new UndoError("تم التراجع عن هذه العملية من قبل.", "This action was already undone.");
        const entity = entry.entity_type as Entity;
        const operation = entry.operation as Operation;
        const before: Row[] = Array.isArray(entry.before_state) ? entry.before_state : [];
        const after: Row[] = Array.isArray(entry.after_state) ? entry.after_state : [];

        if (entity === "setting") {
          const current = await getSettings(tx, after.map((r) => String(r.key)));
          const now = new Map(current.map((r) => [r.key, r.value]));
          const was = new Map(before.map((r) => [r.key, r.value]));
          // A setting is put back while it still holds the value this action gave it.
          // One changed again later stops the undo, so a newer edit is never lost.
          const restore: Row[] = [];
          for (const row of after) {
            const key = String(row.key);
            const nowValue = now.get(key) ?? null;
            const oldValue = was.get(key) ?? null;
            if (nowValue === (row.value ?? null)) restore.push({ key, value: oldValue });
            else if (nowValue !== oldValue) {
              throw new UndoError(
                `لا يمكن التراجع: تغيّر الإعداد «${key}» مرة أخرى بعد هذه العملية. تراجع أولاً عن التعديل الأحدث (أعلى القائمة).`,
                `Can't undo: the setting "${key}" changed again after this action. Undo the newer change first (it is higher in the list).`,
              );
            }
          }
          for (const row of restore) {
            if (row.value === null || row.value === undefined) {
              await tx.execute(sql`DELETE FROM site_settings WHERE key = ${String(row.key)}`);
            } else {
              await tx.execute(sql`
                INSERT INTO site_settings (key, value) VALUES (${String(row.key)}, ${String(row.value)})
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
              `);
            }
          }
        } else if (!["product", "category", "subcategory"].includes(entity)) {
          throw new UndoError("هذه العملية لا يمكن التراجع عنها.", "This action can't be undone.");
        } else if (operation === "create") {
          await undoCreate(tx, entity, after);
        } else if (operation === "update") {
          const ids = [...new Set([...before, ...after].map((row) => Number(row.id)))];
          const current = new Map((await getRows(tx, entity, ids, true)).map((row) => [Number(row.id), row]));
          const afterById = new Map(after.map((row) => [Number(row.id), row]));
          // Every item is checked before anything is written, so an undo is all or nothing.
          const plans = before.map((row) => {
            const id = Number(row.id);
            return { id, patch: planUpdate(entity, row, afterById.get(id) ?? row, current.get(id), id) };
          });
          for (const { id, patch } of plans) {
            if (!Object.keys(patch).length) continue;
            if (entity === "product") await tx.update(products).set(patch as any).where(eq(products.id, id));
            else if (entity === "category") await tx.update(categories).set(patch as any).where(eq(categories.id, id));
            else await tx.update(subcategories).set(patch as any).where(eq(subcategories.id, id));
          }
        } else if (operation === "delete") {
          for (const row of before) {
            if (entity === "product") await tx.insert(products).values(restoreDates(row) as any);
            else if (entity === "category") await tx.insert(categories).values(row as any);
            else await tx.insert(subcategories).values(row as any);
          }
        } else {
          throw new UndoError("هذه العملية لا يمكن التراجع عنها.", "This action can't be undone.");
        }

        await tx.execute(sql`
          UPDATE admin_undo_history SET undone_at = now(), undone_by = ${Number((req.user as any).id)}
          WHERE id = ${historyId}
        `);
      });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ success: true });
    } catch (error: any) {
      if (error instanceof UndoError) {
        return res.status(error.status).json({ message: error.message, messageAr: error.messageAr });
      }
      console.error("[admin-undo] Revert failed:", error);
      return res.status(500).json({
        message: "Something went wrong while undoing, and nothing was changed. Please try again.",
        messageAr: "حدث خطأ أثناء التراجع ولم يتغيّر شيء. حاول مرة أخرى.",
      });
    }
  });
}
