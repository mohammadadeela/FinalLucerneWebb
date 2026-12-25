import { users, categories, subcategories, products, orders, orderItems, wishlist, cartItems, reviews, discountCodes, siteSettings, posOrders, productEvents, exchangeRequests, notifications, pendingPayments, productGroups, type User, type InsertUser, type Category, type InsertCategory, type Subcategory, type InsertSubcategory, type Product, type InsertProduct, type Order, type InsertOrder, type OrderItem, type InsertOrderItem, type Wishlist, type InsertWishlist, type CartItemRow, type InsertCartItem, type Review, type InsertReview, type DiscountCode, type InsertDiscountCode, type SiteSetting, type PosOrder, type InsertPosOrder, type InsertProductEvent, type ExchangeRequest, type InsertExchangeRequest, type Notification, type InsertNotification, type ProductGroup } from "@shared/schema";
import { discountCoversProduct } from "@shared/discountCodes";
import { db } from "./db";
import { colorFamiliesOf } from "../client/src/lib/colorFamilies";
import { saleOriginalPrice } from "@shared/orderDiscounts";
import { invoiceRevision, isDeliverySale, isPosCancelled, movedTotals, pieceReturnsOf, planReturn, planReturnUndo, putBack, stockFields, stockSheet, takeOut, type PaidBy, type PieceReturn, type ReturnRequest, type StockSheet } from "@shared/posReturn";
import { posSale } from "@shared/posMath";
import { editedSizes, editedStock, type SeenStock } from "@shared/stockEdit";
import { pointsFor, POINTS_PER_SHEKEL, POINTS_TO_CONVERT, repriceOrder } from "@shared/orderMoney";
import { pickBestSellers, pickNewSeason } from "./home-rows";
import { salePriceOf, sellingPrice } from "@shared/pricing";
import { eq, desc, and, or, sql, inArray, ne, gte } from "drizzle-orm";

function quotePgIdentifier(value: string): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function quotePgQualifiedName(schemaName: string, tableName: string): string {
  return `${quotePgIdentifier(schemaName)}.${quotePgIdentifier(tableName)}`;
}


// Older POS exchanges (created before exchange_history was added) are still
// recoverable because the replacement invoice note contains the original
// invoice number and the returned product lines. This keeps old invoices from
// becoming exchangeable again after the new tracking column is deployed.
function inferLegacyPosExchangeHistory(rawOrders: PosOrder[]): PosOrder[] {
  const byId = new Map<number, PosOrder>();
  rawOrders.forEach((order) => byId.set(Number(order.id), order));
  const inferred = new Map<number, any[]>();

  for (const exchangeInvoice of rawOrders) {
    const note = String((exchangeInvoice as any).note || "");
    if (!note.includes("فاتورة تبديل") && !note.includes("EXCHANGE INVOICE")) continue;

    const idMatch = note.match(/(?:الفاتورة الأصلية|Original invoice)\s*:\s*#?(\d+)/i);
    if (!idMatch) continue;
    const originalId = Number(idMatch[1]);
    const original = byId.get(originalId);
    if (!original) continue;

    const sectionMatch = note.match(
      /(?:القطع المرتجعة|المرتجع|Returned items|Returned)\s*:\s*\n([\s\S]*?)(?=\n(?:رصيد المرتجع|Return credit)\s*:)/i,
    );
    const returnedItems: any[] = [];
    if (sectionMatch) {
      const originalItems = Array.isArray((original as any).items) ? (original as any).items : [];
      for (const line of sectionMatch[1].split(/\r?\n/)) {
        const lineMatch = line.match(/^\s*•\s*(.*?)\s+×\s+(\d+)\s+—/);
        if (!lineMatch) continue;
        const descriptor = lineMatch[1].trim();
        const quantity = Math.max(0, Number(lineMatch[2]) || 0);
        if (!quantity) continue;
        const descriptorMatch = descriptor.match(/^(.*?)(?:\s+\((.*?)\))?$/);
        const name = (descriptorMatch?.[1] || descriptor).trim();
        const variantParts = (descriptorMatch?.[2] || "")
          .split("·")
          .map((v) => v.trim())
          .filter(Boolean);
        const originalItem = originalItems.find((item: any) => {
          if (String(item.name || "").trim() !== name) return false;
          if (item.size && !variantParts.includes(String(item.size))) return false;
          if (item.color && !variantParts.includes(String(item.color))) return false;
          return true;
        });
        returnedItems.push({
          productId: Number(originalItem?.productId ?? originalItem?.product_id ?? 0),
          name,
          quantity,
          size: originalItem?.size || undefined,
          color: originalItem?.color || undefined,
          price: originalItem?.price != null ? String(originalItem.price) : undefined,
        });
      }
    }

    const events = inferred.get(originalId) || [];
    events.push({
      exchangedAt: String((exchangeInvoice as any).createdAt || (exchangeInvoice as any).created_at || new Date(0).toISOString()),
      returnedItems,
      replacementItems: [],
      override: false,
      byRole: "legacy",
      sourceOrderId: Number(exchangeInvoice.id),
    });
    inferred.set(originalId, events);
  }

  return rawOrders.map((order) => {
    const stored = Array.isArray((order as any).exchangeHistory) ? (order as any).exchangeHistory : [];
    return {
      ...order,
      exchangeHistory: stored.length > 0 ? stored : (inferred.get(Number(order.id)) || []),
    } as any;
  });
}

// ── Cached schema introspection for product deletion ───────────────────────
// Deleting a product previously ran ~20 sequential catalog/existence queries
// EVERY time (checking which tables exist + discovering every foreign key that
// references products). The schema never changes while the server runs, so we
// compute this once and reuse it. This is what made each delete take seconds.
type ProductFkInfo = {
  existingTables: Set<string>;
  // Foreign keys (other than the core order/exchange ones handled explicitly)
  fkColumns: Array<{ schema_name: string; table_name: string; column_name: string; not_null: boolean }>;
};
let _productSchemaCache: ProductFkInfo | null = null;

async function loadProductSchemaInfo(tx: any): Promise<ProductFkInfo> {
  if (_productSchemaCache) return _productSchemaCache;

  const candidateTables = [
    "order_items",
    "exchange_requests",
    "wishlist",
    "reviews",
    "cart_items",
    "product_events",
    "product_groups",
  ];
  const existingTables = new Set<string>();
  for (const t of candidateTables) {
    const result = await tx.execute(sql`SELECT to_regclass(${`public.${t}`}) AS table_regclass`);
    if (((result as any).rows ?? [])[0]?.table_regclass) existingTables.add(t);
  }

  const fkResult = await tx.execute(sql`
    SELECT
      n.nspname AS schema_name,
      c.relname AS table_name,
      a.attname AS column_name,
      a.attnotnull AS not_null
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN unnest(con.conkey) WITH ORDINALITY AS cols(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = cols.attnum
    WHERE con.contype = 'f'
      AND con.confrelid = 'products'::regclass
      AND array_length(con.conkey, 1) = 1
  `);
  const fkColumns = (((fkResult as any).rows ?? []) as Array<{
    schema_name: string;
    table_name: string;
    column_name: string;
    not_null: boolean;
  }>);

  _productSchemaCache = { existingTables, fkColumns };
  return _productSchemaCache;
}

function cleanMediaUrl(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function dedupeUrls(values: unknown, exclude: Set<string> = new Set()): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const url = cleanMediaUrl(value);
    if (!url || exclude.has(url) || seen.has(url)) continue;
    seen.add(url);
    result.push(url);
  }
  return result;
}

function getVideoPosterUrl(url: unknown): string | undefined {
  const value = cleanMediaUrl(url);
  if (!value) return undefined;
  if (value.includes("media.lucerne-boutique.com") && /\/media\/videos\/[^/]+\/video\.mp4(?:[?#].*)?$/i.test(value)) {
    return value.replace(/\/video\.mp4(?:[?#].*)?$/i, "/video.jpg");
  }
  if (value.includes("res.cloudinary.com")) {
    return value
      .replace(/\/upload\/[^/]+\//, "/upload/so_0,f_jpg,q_auto,w_720/")
      .replace(/\.[^./?]+(\?.*)?$/, ".jpg");
  }
  if (value.startsWith("/uploads/")) {
    const base = value.replace(/_opt\.mp4$/i, "").replace(/\.[^/.?#]+(?:[?#].*)?$/i, "");
    return `${base}_poster.webp`;
  }
  return undefined;
}

function normalizeStringArray(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(new Set(values.map(cleanMediaUrl).filter(Boolean)));
}

function normalizeSizeInventory(input: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return result;
  for (const [rawSize, rawQty] of Object.entries(input as Record<string, unknown>)) {
    const size = String(rawSize || "").trim();
    if (!size) continue;
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    result[size] = qty;
  }
  return result;
}

function sanitizeColorVariantMedia(input: any): any {
  const variant = { ...(input || {}) };
  const mediaWasProvided = Object.prototype.hasOwnProperty.call(variant, "media") && Array.isArray(variant.media);
  const rawMedia = mediaWasProvided ? variant.media : [];
  const seenMedia = new Set<string>();
  const media: any[] = [];

  for (const raw of rawMedia) {
    if (!raw || (raw.type !== "image" && raw.type !== "video")) continue;
    const url = cleanMediaUrl(raw.url);
    if (!url) continue;
    const key = `${raw.type}:${url}`;
    if (seenMedia.has(key)) continue;
    seenMedia.add(key);
    media.push({
      ...raw,
      url,
      poster: cleanMediaUrl(raw.poster) || (raw.type === "video" ? getVideoPosterUrl(url) : undefined),
    });
  }

  let mainImage = cleanMediaUrl(variant.mainImage);

  if (!mediaWasProvided) {
    const legacyImages = dedupeUrls(variant.images, new Set(mainImage ? [mainImage] : []));
    const legacyMedia: any[] = [];
    if (mainImage) legacyMedia.push({ type: "image", url: mainImage, isPrimary: true });
    legacyImages.forEach((url) => legacyMedia.push({ type: "image", url }));
    media.push(...legacyMedia);
  } else if (mainImage && !media.some((item) => item.type === "image" && item.url === mainImage)) {
    media.unshift({ type: "image", url: mainImage });
  }

  const firstImage = media.find((item) => item.type === "image" && item.isPrimary) || media.find((item) => item.type === "image");
  if (!mainImage) {
    mainImage = cleanMediaUrl(firstImage?.url) || cleanMediaUrl(media.find((item) => item.type === "video" && item.poster)?.poster) || "";
  }

  let primaryIndex = media.findIndex((item) => item.type === "image" && item.isPrimary);
  if (primaryIndex < 0 && mainImage) primaryIndex = media.findIndex((item) => item.type === "image" && item.url === mainImage);
  if (primaryIndex < 0) primaryIndex = media.findIndex((item) => item.type === "image");
  if (primaryIndex < 0) primaryIndex = media.findIndex((item) => item.type === "video" && item.isPrimary);
  if (primaryIndex < 0 && media.length > 0) primaryIndex = 0;
  media.forEach((item, index) => {
    if (index === primaryIndex) item.isPrimary = true;
    else if (Object.prototype.hasOwnProperty.call(item, "isPrimary")) delete item.isPrimary;
  });

  const imageUrls = media
    .filter((item) => item.type === "image")
    .map((item) => cleanMediaUrl(item.url))
    .filter(Boolean);

  variant.name = typeof variant.name === "string" ? variant.name.trim() : String(variant.name || "").trim();
  variant.colorCode = typeof variant.colorCode === "string" && variant.colorCode.trim() ? variant.colorCode.trim() : "#000000";
  variant.mainImage = mainImage;
  variant.images = dedupeUrls(
    mediaWasProvided ? imageUrls : variant.images,
    new Set(mainImage ? [mainImage] : []),
  );
  variant.sizes = normalizeStringArray(variant.sizes);
  variant.sizeInventory = normalizeSizeInventory(variant.sizeInventory);
  if (variant.sizes.length === 0) variant.sizes = Object.keys(variant.sizeInventory);
  // The colour's name decides its filter; see colorFamiliesOf.
  variant.colorTags = colorFamiliesOf(variant);
  variant.media = media;
  return variant;
}

function sanitizeProductMedia<T extends Record<string, any>>(input: T): T {
  const product: Record<string, any> = { ...input };

  if (Array.isArray(product.colorVariants)) {
    product.colorVariants = product.colorVariants.map(sanitizeColorVariantMedia);
  } else if (Object.prototype.hasOwnProperty.call(product, "colorVariants")) {
    product.colorVariants = [];
  }

  let productVideoUrl = cleanMediaUrl(product.videoUrl);
  if (!productVideoUrl && Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
    // The legacy videoUrl field mirrors ONLY color variant #0's video.
    // This used to flatMap across every variant's media, which meant a
    // secondary color's video could be pulled up and grafted onto the main
    // color (variant #0) below — resurrecting a deleted main-color video
    // from whichever other color still had one, on every read or write.
    const firstVariantMedia = Array.isArray(product.colorVariants[0]?.media) ? product.colorVariants[0].media : [];
    productVideoUrl = cleanMediaUrl(
      firstVariantMedia.find((item: any) => item?.type === "video")?.url,
    );
  }
  if (productVideoUrl) {
    product.videoUrl = productVideoUrl;
    if (Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
      const first = { ...product.colorVariants[0] };
      const firstMedia = Array.isArray(first.media) ? [...first.media] : [];
      if (!firstMedia.some((item: any) => item?.type === "video" && cleanMediaUrl(item?.url) === productVideoUrl)) {
        firstMedia.push({ type: "video", url: productVideoUrl, poster: getVideoPosterUrl(productVideoUrl) });
        product.colorVariants[0] = sanitizeColorVariantMedia({ ...first, media: firstMedia });
      }
    }
  } else if (Object.prototype.hasOwnProperty.call(product, "videoUrl")) {
    product.videoUrl = null;
  }

  let mainImage = cleanMediaUrl(product.mainImage);
  if (!mainImage && product.colorVariants?.length) {
    mainImage = cleanMediaUrl(product.colorVariants[0]?.mainImage);
  }
  if (!mainImage && productVideoUrl) {
    mainImage = getVideoPosterUrl(productVideoUrl) || "";
  }
  if (mainImage || Object.prototype.hasOwnProperty.call(product, "mainImage")) {
    product.mainImage = mainImage;
  }

  if (Object.prototype.hasOwnProperty.call(product, "images")) {
    product.images = dedupeUrls(product.images, new Set(mainImage ? [mainImage] : []));
  }
  if (Object.prototype.hasOwnProperty.call(product, "sizes")) product.sizes = normalizeStringArray(product.sizes);
  if (Object.prototype.hasOwnProperty.call(product, "colors")) product.colors = normalizeStringArray(product.colors);
  if (Object.prototype.hasOwnProperty.call(product, "sizeInventory")) product.sizeInventory = normalizeSizeInventory(product.sizeInventory);
  if (Object.prototype.hasOwnProperty.call(product, "subcategoryIds")) {
    product.subcategoryIds = Array.isArray(product.subcategoryIds)
      ? Array.from(new Set(product.subcategoryIds.map((x: any) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0)))
      : [];
  }

  return product as T;
}

export interface IStorage {
  // User
  getUser(id: number): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByPhone(phone: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: number, data: Partial<InsertUser>): Promise<User | undefined>;
  updateLastLogin(id: number): Promise<void>;
  getAllUsers(): Promise<(User & { orderCount: number; deliveredCount: number; cancelledCount: number })[]>;
  deleteUser(id: number): Promise<boolean>;

  // Category
  getCategories(): Promise<Category[]>;
  createCategory(category: InsertCategory): Promise<Category>;
  updateCategory(id: number, data: Partial<InsertCategory>): Promise<Category | undefined>;
  deleteCategory(id: number): Promise<boolean>;

  // Subcategory
  getSubcategories(): Promise<Subcategory[]>;
  getSubcategoriesByCategory(categoryId: number): Promise<Subcategory[]>;
  createSubcategory(sub: InsertSubcategory): Promise<Subcategory>;
  updateSubcategory(id: number, data: Partial<InsertSubcategory>): Promise<Subcategory | undefined>;
  deleteSubcategory(id: number): Promise<boolean>;

  // Product
  getProducts(categoryIds?: number[]): Promise<Product[]>;
  getBestSellers(limit?: number): Promise<Product[]>;
  getMostOrdered(limit?: number, days?: number): Promise<Product[]>;
  getNewArrivalsMixed(limit?: number, freshDays?: number, visit?: number, seen?: number): Promise<Product[]>;
  getProduct(id: number): Promise<Product | undefined>;
  createProduct(product: InsertProduct): Promise<Product>;
  updateProduct(id: number, product: Partial<InsertProduct>, seen?: SeenStock[]): Promise<Product | undefined>;
  setSizes(id: number, colour: string | null, sent: Record<string, number>, seen?: Record<string, number>): Promise<Product | undefined>;
  deleteProduct(id: number): Promise<boolean>;

  // Order
  getOrders(): Promise<(Order & { items: { id: number; productId: number; product: { categoryId: number | null; subcategoryId: number | null; subcategoryIds: number[] } | null }[] })[]>;
  getUserOrders(userId: number): Promise<(Order & { items: { id: number; productId: number; product: { categoryId: number | null; subcategoryId: number | null; subcategoryIds: number[] } | null }[] })[]>;
  getOrder(id: number): Promise<{order: Order, items: (OrderItem & {product?: Product})[]} | undefined>;
  getOrderForUser(id: number, userId: number): Promise<Order | undefined>;
  createOrder(order: InsertOrder, items: Omit<InsertOrderItem, 'orderId'>[], opts?: { paid?: boolean }): Promise<Order>;
  createPaidOrder(reference: string, order: InsertOrder, items: Omit<InsertOrderItem, 'orderId'>[]): Promise<{ order: Order; created: boolean } | undefined>;
  getOrderByClientRef(ref: string): Promise<Order | undefined>;
  discountUses(code: string, userId: number): Promise<number>;
  updateOrderStatus(id: number, status: string): Promise<Order | undefined>;
  deleteOrders(ids: number[]): Promise<number>;
  // Admin-only order editing: add/replace/remove a single line item on an
  // existing order, keeping stock and the order total in sync.
  addOrderItem(orderId: number, item: { productId: number; quantity: number; size?: string | null; color?: string | null }): Promise<{order: Order, items: (OrderItem & {product?: Product})[]}>;
  updateOrderItem(orderId: number, itemId: number, changes: { productId?: number; quantity?: number; size?: string | null; color?: string | null }): Promise<{order: Order, items: (OrderItem & {product?: Product})[]}>;
  removeOrderItem(orderId: number, itemId: number): Promise<{order: Order, items: (OrderItem & {product?: Product})[]}>;

  // Product Events / Recommendations
  recordProductEvent(event: InsertProductEvent): Promise<void>;
  getProductRecommendations(productId: number): Promise<number[]>;

  // Stats
  getStats(): Promise<{totalProducts: number, totalUsers: number, totalOrders: number, totalSales: number, lowStockCount: number}>;

  // Wishlist
  getWishlist(userId: number): Promise<Wishlist[]>;
  getWishlistWithProducts(userId: number): Promise<(Wishlist & { product: Product | null })[]>;
  addToWishlist(userId: number, productId: number, color?: string | null): Promise<Wishlist>;
  removeFromWishlist(id: number, userId: number): Promise<boolean>;
  isInWishlist(userId: number, productId: number): Promise<boolean>;

  // Cart
  getCartItems(userId: number): Promise<(CartItemRow & { product: Product })[]>;
  upsertCartItem(userId: number, productId: number, quantity: number, size?: string | null, color?: string | null): Promise<void>;
  updateCartItemQty(userId: number, productId: number, quantity: number, size?: string | null, color?: string | null): Promise<void>;
  removeCartItem(userId: number, productId: number, size?: string | null, color?: string | null): Promise<void>;
  clearUserCart(userId: number): Promise<void>;
  mergeGuestCart(userId: number, guestItems: Array<{ productId: number; quantity: number; size?: string | null; color?: string | null }>): Promise<void>;

  // Reviews
  getReviews(productId: number): Promise<Review[]>;
  createReview(review: InsertReview): Promise<Review>;

  // Discount Codes
  validateDiscountCode(code: string): Promise<DiscountCode | undefined>;
  getAllDiscountCodes(): Promise<DiscountCode[]>;
  createDiscountCode(data: InsertDiscountCode): Promise<DiscountCode>;
  updateDiscountCode(id: number, data: Partial<InsertDiscountCode>): Promise<DiscountCode | undefined>;
  deleteDiscountCode(id: number): Promise<boolean>;

  // Site Settings
  getSiteSettings(): Promise<SiteSetting[]>;
  getSiteSetting(key: string): Promise<string | undefined>;
  setSiteSetting(key: string, value: string): Promise<SiteSetting>;

  // Exchange Requests
  getOrderItem(id: number): Promise<OrderItem | undefined>;
  createExchangeRequest(userId: number, data: InsertExchangeRequest): Promise<ExchangeRequest>;
  getUserExchangeRequests(userId: number): Promise<(ExchangeRequest & { product: Product | null; order: Order | null })[]>;
  getAllExchangeRequests(): Promise<(ExchangeRequest & { product: Product | null; order: Order | null; user: User | null })[]>;
  getExchangeRequestById(id: number): Promise<(ExchangeRequest & { product: Product | null; order: Order | null; user: User | null }) | undefined>;
  decideExchange(id: number, status: "approved" | "denied", adminNote: string | null, pickupCode?: string): Promise<ExchangeRequest | undefined>;

  // POS
  getProductByBarcode(barcode: string): Promise<Product | undefined>;
  createPosOrder(order: InsertPosOrder): Promise<PosOrder>;
  createPosOrderAtomic(order: InsertPosOrder, items: Array<{ productId: number; color?: string; size?: string; quantity: number; newSize?: boolean }>): Promise<PosOrder>;
  getPosOrders(): Promise<PosOrder[]>;
  getPosOrderById(id: number): Promise<PosOrder | undefined>;
  getPosOrderByClientRef(ref: string): Promise<PosOrder | undefined>;
  getPosOrderByOfflineNumber(offlineNumber: string): Promise<PosOrder | undefined>;
  swapPosOrderItem(
    orderId: number,
    input: {
      itemIndex: number;
      expected: { productId: number; size?: string | null; color?: string | null };
      quantity: number;
      replacements: Array<{ productId: number; size?: string | null; color?: string | null; quantity?: number }>;
      keepTotal?: boolean;
      paidBy?: PaidBy;
    },
    actor: { id: number; name: string; role: string },
  ): Promise<PosOrder>;
  updatePosOrderPaymentMethod(
    id: number,
    method: "cash" | "card" | "split",
    splitAmounts?: { cashAmount: number; cardAmount: number },
  ): Promise<PosOrder | undefined>;
  updatePosOrdersTransferred(ids: number[], transferred: boolean): Promise<PosOrder[]>;
  deleteAllPosOrders(): Promise<number>;
  deletePosOrdersByIds(ids: number[]): Promise<number>;

  // Notifications
  createNotification(data: InsertNotification): Promise<Notification>;
  getUserNotifications(userId: number): Promise<Notification[]>;
  markAllNotificationsRead(userId: number): Promise<void>;

  // Product Groups
  getProductGroups(): Promise<ProductGroup[]>;
  createProductGroup(name: string, productIds: number[]): Promise<ProductGroup>;
  addProductsToGroup(id: number, newProductIds: number[]): Promise<ProductGroup | undefined>;
  deleteProductGroup(id: number): Promise<boolean>;
}

/** A row of the products table as the site uses it: clean photos, and a sale price only when it is one. */
const asProduct = (row: typeof products.$inferSelect): Product =>
  ({ ...(sanitizeProductMedia(row as any) as Product), discountPrice: salePriceOf(row) === null ? null : row.discountPrice });

export class DatabaseStorage implements IStorage {
  async getUser(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    // "Sara@Gmail.com" and "sara@gmail.com" are one inbox (a phone writes the first letter big by itself).
    const wanted = String(email || "").trim();
    if (!wanted) return undefined;
    const matches = await db.select().from(users).where(sql`LOWER(${users.email}) = ${wanted.toLowerCase()}`).orderBy(users.id);
    return matches.find((user) => user.email === wanted) || matches[0];
  }

  async getUserByPhone(phone: string): Promise<User | undefined> {
    let digits = String(phone || "").replace(/\D/g, "");
    if (digits.startsWith("00")) digits = digits.slice(2);
    if (digits.length > 9) digits = digits.slice(-9);
    if (digits.length < 8) return undefined;

    const matches = await db
      .select()
      .from(users)
      .where(sql`RIGHT(REGEXP_REPLACE(COALESCE(${users.phone}, ''), '[^0-9]', '', 'g'), ${digits.length}) = ${digits}`);

    // A real phone-auth account is the correct match when the same number was
    // also saved on an email account during checkout/profile completion.
    return matches.find((user) => String(user.email || "").toLowerCase().endsWith("@phone.lucerne"))
      || matches.find((user) => user.phone === phone)
      || matches[0];
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async updateUser(id: number, data: Partial<InsertUser>): Promise<User | undefined> {
    const [user] = await db.update(users).set(data).where(eq(users.id, id)).returning();
    return user;
  }

  async updateLastLogin(id: number): Promise<void> {
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, id));
  }

  async getAllUsers(): Promise<(User & { orderCount: number; deliveredCount: number; cancelledCount: number; lastCity: string | null; totalSpent: string | null })[]> {
    const result = await db
      .select({
        id: users.id,
        email: users.email,
        password: users.password,
        role: users.role,
        fullName: users.fullName,
        phone: users.phone,
        address: users.address,
        isVerified: users.isVerified,
        isBlocked: users.isBlocked,
        verificationCode: users.verificationCode,
        points: users.points,
        credit: users.credit,
        createdAt: users.createdAt,
        lastLoginAt: users.lastLoginAt,
        orderCount: sql<number>`cast(count(${orders.id}) as int)`,
        deliveredCount: sql<number>`cast(count(case when ${orders.status} = 'Delivered' then 1 end) as int)`,
        cancelledCount: sql<number>`cast(count(case when ${orders.status} = 'Cancelled' then 1 end) as int)`,
        lastCity: sql<string | null>`(SELECT city FROM orders WHERE user_id = ${users.id} ORDER BY created_at DESC LIMIT 1)`,
        // What she bought: the pieces of the orders she received, however she paid for them (as the reports count it).
        totalSpent: sql<string | null>`cast(sum(case when ${orders.status} = 'Delivered' then ${orders.totalAmount} - ${orders.shippingCost} + coalesce(${orders.creditUsed}, 0) end) as text)`,
      })
      .from(users)
      .leftJoin(orders, eq(orders.userId, users.id))
      .groupBy(users.id)
      .orderBy(desc(users.createdAt));
    return result;
  }

  async deleteUser(id: number): Promise<boolean> {
    // Remove all dependent records before deleting the user
    await db.delete(notifications).where(eq(notifications.userId, id));
    await db.delete(cartItems).where(eq(cartItems.userId, id));
    await db.delete(wishlist).where(eq(wishlist.userId, id));
    await db.delete(reviews).where(eq(reviews.userId, id));
    await db.delete(productEvents).where(eq(productEvents.userId, id));
    await db.delete(exchangeRequests).where(eq(exchangeRequests.userId, id));
    // Delete order items first, then orders
    const userOrders = await db.select({ id: orders.id }).from(orders).where(eq(orders.userId, id));
    if (userOrders.length > 0) {
      const orderIds = userOrders.map(o => o.id);
      await db.delete(orderItems).where(inArray(orderItems.orderId, orderIds));
    }
    await db.delete(orders).where(eq(orders.userId, id));
    const result = await db.delete(users).where(eq(users.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async getCategories(): Promise<Category[]> {
    return await db.select().from(categories);
  }

  async createCategory(category: InsertCategory): Promise<Category> {
    const [newCategory] = await db.insert(categories).values(category).returning();
    return newCategory;
  }

  async updateCategory(id: number, data: Partial<InsertCategory>): Promise<Category | undefined> {
    const [updated] = await db.update(categories).set(data).where(eq(categories.id, id)).returning();
    return updated;
  }

  async deleteCategory(id: number): Promise<boolean> {
    await db.update(products).set({ categoryId: null, subcategoryId: null }).where(eq(products.categoryId, id));
    await db.delete(subcategories).where(eq(subcategories.categoryId, id));
    const result = await db.delete(categories).where(eq(categories.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async getSubcategories(): Promise<Subcategory[]> {
    return await db.select().from(subcategories);
  }

  async getSubcategoriesByCategory(categoryId: number): Promise<Subcategory[]> {
    return await db.select().from(subcategories).where(eq(subcategories.categoryId, categoryId));
  }

  async createSubcategory(sub: InsertSubcategory): Promise<Subcategory> {
    const [newSub] = await db.insert(subcategories).values(sub).returning();
    return newSub;
  }

  async updateSubcategory(id: number, data: Partial<InsertSubcategory>): Promise<Subcategory | undefined> {
    const [updated] = await db.update(subcategories).set(data).where(eq(subcategories.id, id)).returning();
    return updated;
  }

  async deleteSubcategory(id: number): Promise<boolean> {
    const result = await db.delete(subcategories).where(eq(subcategories.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async getProducts(categoryIds?: number[]): Promise<Product[]> {
    let rows;
    if (categoryIds && categoryIds.length > 0) {
      // A product belongs to a category through its main category and also through any of
      // its subcategories, so one put in a subcategory is always on that category's page.
      const subIds = (await db.select({ id: subcategories.id }).from(subcategories)
        .where(inArray(subcategories.categoryId, categoryIds))).map((row) => Number(row.id));
      const inCategory = subIds.length > 0
        ? or(
            inArray(products.categoryId, categoryIds),
            inArray(products.subcategoryId, subIds),
            sql`${products.subcategoryIds} && ARRAY[${sql.join(subIds.map((id) => sql`${id}`), sql`, `)}]::integer[]`,
          )
        : inArray(products.categoryId, categoryIds);
      rows = await db.select().from(products).where(inCategory).orderBy(desc(products.createdAt));
    } else {
      rows = await db.select().from(products).orderBy(desc(products.createdAt));
    }
    return rows.map(asProduct);
  }

  /**
   * What really sells, counted from every channel: website orders (cancelled ones excluded)
   * and POS invoices (shop and delivery). One row per product with the pieces sold in total
   * and in the last `recentDays` days. Kept for two minutes so the home page stays fast.
   */
  private salesCache: { at: number; days: number; rows: Map<number, { all: number; recent: number }> } | null = null;

  /** Pieces sold per product (website + POS), for the cart suggestions. */
  async getSalesSnapshot(recentDays = 45): Promise<Record<number, { all: number; recent: number }>> {
    const rows = await this.salesByProduct(recentDays);
    const out: Record<number, { all: number; recent: number }> = {};
    rows.forEach((v, k) => { out[k] = v; });
    return out;
  }

  private async salesByProduct(recentDays = 45): Promise<Map<number, { all: number; recent: number }>> {
    if (this.salesCache && this.salesCache.days === recentDays && Date.now() - this.salesCache.at < 120_000) return this.salesCache.rows;
    const since = Date.now() - recentDays * 86400000;
    const rows = new Map<number, { all: number; recent: number }>();
    const add = (productId: number, pieces: number, at: unknown) => {
      if (!productId || pieces <= 0) return;
      const row = rows.get(productId) ?? { all: 0, recent: 0 };
      row.all += pieces;
      if (+new Date(at as any) >= since) row.recent += pieces;
      rows.set(productId, row);
    };
    // The website: cancelled orders are out, and so are exchange orders (the piece was sold on the first one).
    const web = await db.execute(sql`
      SELECT oi.product_id, oi.quantity, (o.created_at AT TIME ZONE 'UTC') AS sold_at
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status <> 'Cancelled' AND COALESCE(o.discount_code, '') <> 'EXCHANGE'
    `);
    for (const r of web.rows as any[]) add(Number(r.product_id), Number(r.quantity) || 0, r.sold_at);
    // The till: every piece that is still with its customer (returns and exchanged pieces are out).
    for (const order of await this.getPosOrders()) for (const line of posSale(order).lines) add(line.productId, line.out, order.createdAt);
    this.salesCache = { at: Date.now(), days: recentDays, rows };
    return rows;
  }

  /**
   * Turns a ranked list into a row that looks natural on the home page: the order of the
   * ranking is kept, but one category may fill at most half of the row and never appears
   * more than twice in a row, so the best pieces of every category are seen.
   */
  private mixCategories<T extends { categoryId?: number | null }>(ranked: T[], limit: number): T[] {
    const cap = Math.max(2, Math.ceil(limit / 2));
    const used = new Map<number, number>();
    const left = [...ranked];
    const out: T[] = [];
    while (out.length < limit && left.length) {
      const lastTwoSame = out.length >= 2 && out[out.length - 1].categoryId === out[out.length - 2].categoryId ? out[out.length - 1].categoryId : undefined;
      let index = left.findIndex((p) => (used.get(Number(p.categoryId)) || 0) < cap && (lastTwoSame === undefined || p.categoryId !== lastTwoSame));
      if (index < 0) index = left.findIndex((p) => (used.get(Number(p.categoryId)) || 0) < cap);
      if (index < 0) index = 0; // every category is at its cap: fill with the best that is left
      const [picked] = left.splice(index, 1);
      used.set(Number(picked.categoryId), (used.get(Number(picked.categoryId)) || 0) + 1);
      out.push(picked);
    }
    return out;
  }

  /** In-stock products with real sales, best first, each with its sales score. */
  private async scoredBySales(score: (s: { all: number; recent: number }) => number, recentDays = 45): Promise<{ p: Product; score: number }[]> {
    const [sales, all] = await Promise.all([this.salesByProduct(recentDays), this.getProducts()]);
    return all
      .filter((p) => (p.stockQuantity ?? 0) > 0 && sales.has(p.id))
      .map((p) => ({ p, score: score(sales.get(p.id)!) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || +new Date(b.p.createdAt || 0) - +new Date(a.p.createdAt || 0));
  }

  private async rankedBySales(score: (s: { all: number; recent: number }) => number, recentDays = 45): Promise<Product[]> {
    return (await this.scoredBySales(score, recentDays)).map((x) => x.p);
  }

  /**
   * Best sellers: the pieces customers have bought most, from the shop, delivery orders and
   * the website together. Nothing is hand-picked. All-time sales count, with what sold in the
   * last weeks counting extra. Every category that sells keeps its places in the row (shoes
   * included) — the rules are in home-rows.ts.
   */
  async getBestSellers(limit = 8): Promise<Product[]> {
    const ranked = await this.scoredBySales((s) => s.all + s.recent * 2);
    if (ranked.length > 0) return pickBestSellers(ranked, limit);
    // A brand-new shop with no sales yet: show the featured pieces instead of an empty row.
    const fallback = await db.select().from(products).where(eq(products.isFeatured, true)).limit(limit);
    return fallback.map(asProduct);
  }

  /**
   * "Most ordered": what is selling right now. Sales of the last `days` days decide the
   * order; older sales only break ties and fill the row when recent sales are few.
   */
  async getMostOrdered(limit = 8, days = 30): Promise<Product[]> {
    const ranked = await this.rankedBySales((s) => s.recent * 10 + s.all * 0.1, days);
    return this.mixCategories(ranked, limit);
  }

  /**
   * New Season row: only categories that really received new pieces lately, taking turns.
   * `visit` moves the row on to other new pieces each time the same customer comes back.
   * The rules are in home-rows.ts.
   */
  async getNewArrivalsMixed(limit = 8, freshDays = 30, visit = 0, seen = limit): Promise<Product[]> {
    return pickNewSeason(await this.getProducts(), limit, freshDays, Date.now(), visit, seen);
  }

  async getProduct(id: number): Promise<Product | undefined> {
    const [product] = await db.select().from(products).where(eq(products.id, id));
    return product ? asProduct(product) : undefined;
  }

  async createProduct(product: InsertProduct): Promise<Product> {
    const cleanProduct = sanitizeProductMedia(product as any) as InsertProduct;
    if (cleanProduct.discountPrice != null && salePriceOf(cleanProduct) === null) cleanProduct.discountPrice = null;
    const [newProduct] = await db.insert(products).values(cleanProduct).returning();
    return asProduct(newProduct);
  }

  /**
   * Saves changes to a product. `seen` is the stock its page was opened with, colour by colour as in
   * `update.colorVariants`: what was sold or came back since then stays (shared/stockEdit.ts).
   */
  async updateProduct(id: number, update: Partial<InsertProduct>, seen?: SeenStock[]): Promise<Product | undefined> {
    const saved = await db.transaction(async (tx) => {
      const [now] = await tx.select().from(products).where(eq(products.id, id)).for("update");
      if (!now) return undefined;
      let clean: Partial<InsertProduct> = { ...update };
      if (["mainImage", "images", "videoUrl", "colorVariants"].some((key) => Object.prototype.hasOwnProperty.call(update, key))) {
        const merged = sanitizeProductMedia({ ...now, ...update } as any);
        clean = { ...clean, mainImage: merged.mainImage, images: merged.images, colorVariants: merged.colorVariants, videoUrl: merged.videoUrl };
      }
      if (seen && update.colorVariants) Object.assign(clean, editedStock(now, clean.colorVariants as any[], seen));

      // A sale price is always under the product's own price: when either of them changes and it no
      // longer is, the sale ends (and a sale of 0 never was one).
      if (clean.price !== undefined || clean.discountPrice != null) {
        const after = { price: clean.price ?? now.price, discountPrice: clean.discountPrice === undefined ? now.discountPrice : clean.discountPrice };
        if (after.discountPrice != null && salePriceOf(after) === null) clean.discountPrice = null;
      }
      const [row] = Object.keys(clean).length > 0 ? await tx.update(products).set(clean).where(eq(products.id, id)).returning() : [now];
      return row;
    });
    return saved ? asProduct(saved) : undefined;
  }

  /** The stock window of one colour (or of a product without colours): `seen` is what it was opened with. */
  async setSizes(id: number, colour: string | null, sent: Record<string, number>, seen?: Record<string, number>): Promise<Product | undefined> {
    const saved = await db.transaction(async (tx) => {
      const [now] = await tx.select().from(products).where(eq(products.id, id)).for("update");
      if (!now) return undefined;
      const sheet = stockSheet(now);
      const shelf = sheet.colorVariants.length > 0 ? sheet.colorVariants.find((v) => v.name === colour) : sheet;
      if (!shelf) return undefined;
      shelf.sizeInventory = seen ? editedSizes(shelf.sizeInventory, sent, seen) : sent;
      shelf.sizes = Object.keys(shelf.sizeInventory);
      if (sheet.colorVariants.length > 0) sheet.sizes = Array.from(new Set(sheet.colorVariants.flatMap((v) => v.sizes as string[])));
      const [row] = await tx.update(products).set(stockFields(sheet) as any).where(eq(products.id, id)).returning();
      return row;
    });
    return saved ? asProduct(saved) : undefined;
  }

  async deleteProduct(id: number): Promise<boolean> {
    return await db.transaction(async (tx) => {
      const [existing] = await tx.select({ id: products.id }).from(products).where(eq(products.id, id));
      if (!existing) return false;

      // Schema introspection is cached after the first delete, so subsequent
      // deletes skip all the table-existence + foreign-key discovery queries
      // that previously made every delete slow.
      const { existingTables, fkColumns } = await loadProductSchemaInfo(tx);

      const deleteByProductId = async (tableName: string) => {
        if (!existingTables.has(tableName)) return;
        const tableRef = quotePgQualifiedName("public", tableName);
        await tx.execute(sql`DELETE FROM ${sql.raw(tableRef)} WHERE product_id = ${id}`);
      };

      // Delete exchange requests before order_items because exchange_requests can
      // reference the same product both directly and through order_item_id.
      let productOrderItemIds: number[] = [];
      if (existingTables.has("order_items")) {
        const orderItemRows = await tx.execute(sql`SELECT id FROM order_items WHERE product_id = ${id}`);
        productOrderItemIds = (((orderItemRows as any).rows ?? []) as Array<{ id: number }>).map((item) => Number(item.id));
      }

      if (existingTables.has("exchange_requests")) {
        await tx.execute(sql`DELETE FROM exchange_requests WHERE product_id = ${id}`);
        if (productOrderItemIds.length > 0) {
          await tx.execute(sql`DELETE FROM exchange_requests WHERE order_item_id = ANY(${productOrderItemIds})`);
        }
      }

      // Known application tables.
      for (const tableName of ["wishlist", "reviews", "cart_items", "product_events"]) {
        await deleteByProductId(tableName);
      }

      // Product groups store IDs in an array rather than a foreign key. Use SQL
      // array_remove so legacy NULL/empty arrays cannot crash deletion.
      if (existingTables.has("product_groups")) {
        await tx.execute(sql`
          UPDATE product_groups
          SET product_ids = COALESCE(array_remove(product_ids, ${id}), '{}'::integer[])
          WHERE product_ids IS NOT NULL AND product_ids @> ARRAY[${id}]::integer[]
        `);
      }

      // Clear any remaining foreign keys pointing at products(id) (discovered
      // once and cached). Order so exchange_requests is cleared before
      // order_items; everything else in between.
      const orderedFkRows = fkColumns.slice().sort((a, b) => {
        const priority = (row: { table_name: string }) =>
          row.table_name === "exchange_requests" ? 0 : row.table_name === "order_items" ? 2 : 1;
        return priority(a) - priority(b);
      });

      for (const row of orderedFkRows) {
        const tableRef = quotePgQualifiedName(row.schema_name, row.table_name);
        const columnRef = quotePgIdentifier(row.column_name);
        if (row.not_null) {
          await tx.execute(sql`DELETE FROM ${sql.raw(tableRef)} WHERE ${sql.raw(columnRef)} = ${id}`);
        } else {
          await tx.execute(sql`UPDATE ${sql.raw(tableRef)} SET ${sql.raw(columnRef)} = NULL WHERE ${sql.raw(columnRef)} = ${id}`);
        }
      }

      const [deleted] = await tx.delete(products).where(eq(products.id, id)).returning({ id: products.id });
      return !!deleted;
    });
  }

  private async _attachItemsToOrders(orderList: Order[]) {
    if (orderList.length === 0) return orderList.map(o => ({ ...o, items: [] as { id: number; productId: number; quantity: number; price: string; originalPrice: string | null; size: string | null; color: string | null; name: string | null; barcode: string | null; mainImage: string | null; product: { categoryId: number | null; subcategoryId: number | null; subcategoryIds: number[] } | null }[] }));
    const orderIds = orderList.map(o => o.id);
    const allItems = await db.select({
      id: orderItems.id,
      orderId: orderItems.orderId,
      productId: orderItems.productId,
      quantity: orderItems.quantity,
      price: orderItems.price,
      originalPrice: orderItems.originalPrice,
      size: orderItems.size,
      color: orderItems.color,
      productDbId: products.id,
      categoryId: products.categoryId,
      subcategoryId: products.subcategoryId,
      subcategoryIds: products.subcategoryIds,
      productName: products.name,
      barcode: products.barcode,
      mainImage: products.mainImage,
    })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(inArray(orderItems.orderId, orderIds));
    const itemsByOrderId = new Map<number, typeof allItems>();
    for (const item of allItems) {
      if (!itemsByOrderId.has(item.orderId)) itemsByOrderId.set(item.orderId, []);
      itemsByOrderId.get(item.orderId)!.push(item);
    }
    return orderList.map(o => ({
      ...o,
      items: (itemsByOrderId.get(o.id) ?? []).map(i => ({
        id: i.id,
        productId: i.productId,
        quantity: i.quantity,
        price: i.price,
        originalPrice: i.originalPrice ?? null,
        size: i.size,
        color: i.color,
        name: i.productName ?? null,
        barcode: i.barcode ?? null,
        mainImage: i.mainImage ?? null,
        // null when the product has been deleted (leftJoin found no match)
        product: i.productDbId == null ? null : { categoryId: i.categoryId ?? null, subcategoryId: i.subcategoryId ?? null, subcategoryIds: (i.subcategoryIds ?? []) as number[] },
      })),
    }));
  }

  async getOrders() {
    const allOrders = await db.select().from(orders).orderBy(desc(orders.createdAt));
    return this._attachItemsToOrders(allOrders);
  }

  async getUserOrders(userId: number) {
    const userOrders = await db.select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt));
    return this._attachItemsToOrders(userOrders);
  }

  async getOrder(id: number): Promise<{order: Order, items: (OrderItem & {product?: Product})[]} | undefined> {
    const [order] = await db.select().from(orders).where(eq(orders.id, id));
    if (!order) return undefined;
    
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, id));
    // Batch-fetch all products in one query instead of N+1
    const productIds = Array.from(new Set(items.map((i) => i.productId)));
    const prods = productIds.length > 0
      ? await db.select().from(products).where(inArray(products.id, productIds))
      : [];
    const prodById = new Map(prods.map((p) => [p.id, p]));
    const itemsWithProducts = items.map((item) => ({
      ...item,
      product: prodById.get(item.productId),
    }));

    return { order, items: itemsWithProducts };
  }

  // Scoped lookup: returns the order ONLY if it belongs to userId.
  // A non-existent order and an order owned by someone else are
  // indistinguishable at the data layer (both resolve to undefined),
  // which prevents order-number enumeration via the chatbot.
  async getOrderForUser(id: number, userId: number): Promise<Order | undefined> {
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.userId, userId)));
    return order;
  }

  /**
   * Saves an order and everything that goes with it, or nothing at all: its pieces leave the stock, its code
   * is counted and the points she spends leave her account.
   * Throws STOCK_ERROR:<left>|<piece>, CODE_ENDED (used up or over since she typed it), CODE_USED (by her,
   * as often as it may be) and CREDIT_CHANGED (she spent her points elsewhere).
   * `paid`: the money was taken already (by card), so the order is made whatever happened in the meantime,
   * and what is missing is written on it.
   */
  async createOrder(order: InsertOrder, items: Omit<InsertOrderItem, 'orderId'>[], { paid = false } = {}): Promise<Order> {
    return await db.transaction((tx) => this.placeOrder(tx, order, items, paid));
  }

  /**
   * The order of a card payment that went through. A payment makes one order, however many times it is asked for
   * (the page reloaded, the money seen by the check in server/checkout.ts at the same moment): `created` says
   * whether this call made it. undefined: no such payment.
   */
  async createPaidOrder(reference: string, order: InsertOrder, items: Omit<InsertOrderItem, 'orderId'>[]): Promise<{ order: Order; created: boolean } | undefined> {
    return await db.transaction(async (tx) => {
      const [payment] = await tx.select().from(pendingPayments).where(eq(pendingPayments.reference, reference)).for("update");
      if (!payment) return undefined;
      if (payment.orderId) {
        const [made] = await tx.select().from(orders).where(eq(orders.id, payment.orderId));
        return made ? { order: made, created: false } : undefined;
      }
      const [owner] = order.userId ? await tx.select({ id: users.id }).from(users).where(eq(users.id, order.userId)) : [];
      const made = await this.placeOrder(tx, { ...order, userId: owner?.id ?? null }, items, true);
      // Her details are on the order now: they are not kept twice.
      await tx.update(pendingPayments).set({ orderId: made.id, data: {} }).where(eq(pendingPayments.reference, reference));
      return { order: made, created: true };
    });
  }

  /** The order a browser placed under this mark of its own, if it did (see clientRef). */
  async getOrderByClientRef(ref: string): Promise<Order | undefined> {
    const [order] = await db.select().from(orders).where(eq(orders.clientRef, ref));
    return order;
  }

  private async placeOrder(tx: any, order: InsertOrder, items: Omit<InsertOrderItem, 'orderId'>[], paid: boolean): Promise<Order> {
    const short = await this.movePieces(tx, items.map((it) => ({ ...it, by: -it.quantity })), paid);
    if (order.discountCode) {
      const stands = and(
        eq(discountCodes.isActive, true),
        sql`(${discountCodes.maxUses} IS NULL OR COALESCE(${discountCodes.usedCount}, 0) < ${discountCodes.maxUses})`,
        sql`(${discountCodes.expiresAt} IS NULL OR ${discountCodes.expiresAt} > NOW())`,
      );
      // Two orders with the code at once wait for each other here, so neither can slip past its limits.
      const [counted] = await tx.update(discountCodes).set({ usedCount: sql`COALESCE(${discountCodes.usedCount}, 0) + 1` }).where(and(eq(discountCodes.code, order.discountCode), paid ? undefined : stands)).returning();
      if (!counted && !paid) throw new Error("CODE_ENDED");
      if (counted?.maxUsesPerUser && !paid && order.userId && (await this.discountUses(counted.code, order.userId, tx)) >= counted.maxUsesPerUser) throw new Error("CODE_USED");
    }
    const credit = Number(order.creditUsed || 0);
    if (credit > 0 && order.userId) {
      const taken = await tx.execute(sql`UPDATE users SET credit = GREATEST(0, credit::numeric - ${credit}) WHERE id = ${order.userId} AND (${paid} OR credit::numeric >= ${credit}) RETURNING id`);
      if (taken.rows.length === 0 && !paid) throw new Error("CREDIT_CHANGED");
    }
    const notes = short.length > 0 ? [order.notes, `[مدفوع بالبطاقة، والمخزون ناقص: ${short.join("، ")}]`].filter(Boolean).join("\n") : order.notes;
    const [made] = await tx.insert(orders).values({ ...order, notes }).returning();
    await tx.insert(orderItems).values(items.map((item) => ({ ...item, orderId: made.id })));
    return made;
  }

  /** How often this account used a code. A cancelled order does not count. (Codes are for accounts: a guest has none.) */
  async discountUses(code: string, userId: number, tx: any = db): Promise<number> {
    const [row] = await tx.select({ n: sql<number>`cast(count(*) as int)` }).from(orders).where(and(sql`upper(${orders.discountCode}) = upper(${code})`, ne(orders.status, "Cancelled"), eq(orders.userId, userId)));
    return Number(row?.n) || 0;
  }

  /**
   * Moves the pieces of an order: `by` of each back onto the shelf (+) or off it (−). When there are fewer
   * than asked, nothing moves and STOCK_ERROR:<left>|<piece> is thrown; with `anyway` it takes what is there
   * and says what was missing.
   */
  private async movePieces(tx: any, pieces: { productId: number; size?: string | null; color?: string | null; by: number }[], anyway = false): Promise<string[]> {
    const short: string[] = [];
    await this.moveStock(tx, pieces.map((it) => it.productId), (sheets, names) => {
      // What comes back first: a piece can be changed for another of the same size.
      for (const it of [...pieces].sort((a, b) => b.by - a.by)) {
        const sheet = sheets.get(it.productId);
        if (!sheet || !it.by) continue;
        const piece = { size: it.size ?? undefined, color: it.color ?? undefined, quantity: Math.abs(it.by) };
        if (it.by > 0) {
          putBack(sheet, piece);
          continue;
        }
        const there = takeOut(sheet, piece);
        if (there >= piece.quantity) continue;
        const label = [names.get(it.productId), it.color, it.size].filter(Boolean).join(" · ");
        if (!anyway) throw new Error(`STOCK_ERROR:${there}|${label}`);
        if (there > 0) takeOut(sheet, { ...piece, quantity: there });
        short.push(`${label} ×${piece.quantity - there}`);
      }
    });
    return short;
  }

  /**
   * The admin changes the pieces of an order that was placed. The stock moves with it, and the order's sums
   * are worked out again (shared/orderMoney.ts): the code and the quantity offer follow the pieces, points
   * that are no longer needed go back to her, and a delivered order's own points follow its new total.
   * Throws ORDER_NOT_FOUND, ORDER_CANCELLED and whatever `change` throws; then nothing changed at all.
   */
  private async editOrder(orderId: number, change: (tx: any, items: OrderItem[]) => Promise<void>): Promise<{order: Order, items: (OrderItem & {product?: Product})[]}> {
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
      if (!order) throw new Error("ORDER_NOT_FOUND");
      if (order.status === "Cancelled") throw new Error("ORDER_CANCELLED");
      const lines = () => tx.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.id);
      const before = await lines();
      await change(tx, before);
      const after = await lines();

      const code = order.discountCode && order.discountCode !== "EXCHANGE" ? await this.codeNamed(order.discountCode) : undefined;
      const ids = Array.from(new Set([...before, ...after].map((it) => it.productId)));
      const inOrder = new Map((await tx.select({ id: products.id, categoryId: products.categoryId, subcategoryId: products.subcategoryId, subcategoryIds: products.subcategoryIds }).from(products).where(inArray(products.id, ids))).map((p) => [p.id, p] as const));
      const placed = (list: OrderItem[]) => list.map((it) => ({ price: it.price, quantity: it.quantity, covered: !code || discountCoversProduct(code, inOrder.get(it.productId)) }));
      const sums = repriceOrder(order, placed(before), placed(after), code?.discountPercent);
      const orNull = (n: number) => (n > 0 ? n.toFixed(2) : null);
      const [updated] = await tx.update(orders).set({
        totalAmount: sums.total.toFixed(2), discountAmount: orNull(sums.discount), bundleDiscount: orNull(sums.bundleDiscount), creditUsed: orNull(sums.credit),
      }).where(eq(orders.id, orderId)).returning();
      if (sums.creditBack > 0 && order.userId) await tx.execute(sql`UPDATE users SET credit = credit::numeric + ${sums.creditBack} WHERE id = ${order.userId}`);
      if (order.status === "Delivered" && order.userId && order.pointsAwarded != null && order.pointsAwarded > 0) {
        const points = pointsFor(updated);
        await tx.update(orders).set({ pointsAwarded: points }).where(eq(orders.id, orderId));
        await tx.execute(sql`UPDATE users SET points = GREATEST(0, points + ${points - order.pointsAwarded}) WHERE id = ${order.userId}`);
      }
    });
    return (await this.getOrder(orderId))!;
  }

  /** Admin-only: adds a piece to an order, at the price it sells for today. */
  async addOrderItem(
    orderId: number,
    item: { productId: number; quantity: number; size?: string | null; color?: string | null },
  ): Promise<{order: Order, items: (OrderItem & {product?: Product})[]}> {
    return this.editOrder(orderId, async (tx) => {
      const [product] = await tx.select().from(products).where(eq(products.id, item.productId));
      if (!product) throw new Error("PRODUCT_NOT_FOUND");
      await this.movePieces(tx, [{ ...item, by: -item.quantity }]);
      await tx.insert(orderItems).values({
        orderId, productId: item.productId, quantity: item.quantity, price: String(sellingPrice(product)), originalPrice: saleOriginalPrice(product), size: item.size ?? null, color: item.color ?? null,
      });
    });
  }

  /**
   * Admin-only: another product, colour, size or number on a line of an order. The same product keeps the price
   * it was sold at; another one takes today's.
   */
  async updateOrderItem(
    orderId: number,
    itemId: number,
    changes: { productId?: number; quantity?: number; size?: string | null; color?: string | null },
  ): Promise<{order: Order, items: (OrderItem & {product?: Product})[]}> {
    return this.editOrder(orderId, async (tx, items) => {
      const line = items.find((it) => it.id === itemId);
      if (!line) throw new Error("ORDER_ITEM_NOT_FOUND");
      const next = {
        productId: changes.productId ?? line.productId,
        quantity: changes.quantity ?? line.quantity,
        size: (changes.size !== undefined ? changes.size : line.size) ?? null,
        color: (changes.color !== undefined ? changes.color : line.color) ?? null,
      };
      const [product] = await tx.select().from(products).where(eq(products.id, next.productId));
      if (!product) throw new Error("PRODUCT_NOT_FOUND");
      await this.movePieces(tx, [{ ...line, by: line.quantity }, { ...next, by: -next.quantity }]);
      const price = next.productId === line.productId ? {} : { price: String(sellingPrice(product)), originalPrice: saleOriginalPrice(product) };
      await tx.update(orderItems).set({ ...next, ...price }).where(eq(orderItems.id, itemId));
    });
  }

  /** Admin-only: takes a line off an order. Not its last one: then the order is cancelled instead. */
  async removeOrderItem(orderId: number, itemId: number): Promise<{order: Order, items: (OrderItem & {product?: Product})[]}> {
    return this.editOrder(orderId, async (tx, items) => {
      const line = items.find((it) => it.id === itemId);
      if (!line) throw new Error("ORDER_ITEM_NOT_FOUND");
      if (items.length <= 1) throw new Error("CANNOT_REMOVE_LAST_ITEM");
      await this.movePieces(tx, [{ ...line, by: line.quantity }]);
      await tx.delete(orderItems).where(eq(orderItems.id, itemId));
    });
  }

  /**
   * Moves an order along. Cancelled, its pieces go back into stock, and the points she spent on it and the
   * code's use go back too; brought back, it takes all of that again. Delivered, it gives its points.
   * Throws STOCK_ERROR:<left>|<piece> when a cancelled order is brought back and a piece was sold since.
   */
  async updateOrderStatus(id: number, status: string): Promise<Order | undefined> {
    return await db.transaction(async (tx) => {
      // One change at a time, so a second press restores nothing twice.
      const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for("update");
      if (!order) return undefined;
      const set: Partial<typeof orders.$inferInsert> = { status };
      const cancelled = status === "Cancelled", delivered = status === "Delivered";

      if ((order.status === "Cancelled") !== cancelled) {
        const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, id));
        const moves = items.map((it) => ({ productId: it.productId, size: it.size, color: it.color, by: cancelled ? it.quantity : -it.quantity }));
        // An exchange that is called off: she keeps the piece that was counted back into stock when it was approved.
        const [kept] = await tx.select({ productId: orderItems.productId, size: orderItems.size, color: orderItems.color }).from(exchangeRequests)
          .innerJoin(orderItems, eq(orderItems.id, exchangeRequests.orderItemId)).where(eq(exchangeRequests.newOrderId, id));
        if (kept) moves.push({ ...kept, by: cancelled ? -1 : 1 });
        await this.movePieces(tx, moves, cancelled);
        Object.assign(set, await this.settleCancelled(tx, order, cancelled));
      }
      if ((order.status === "Delivered") !== delivered) {
        if (delivered) set.deliveredAt = new Date();
        if (order.userId) Object.assign(set, await this.settlePoints(tx, { ...order, ...set }, delivered));
      }
      const [updated] = await tx.update(orders).set(set).where(eq(orders.id, id)).returning();
      return updated;
    });
  }

  /**
   * What an order took besides its pieces, given back when it is cancelled: the points she paid with and one use
   * of the code. Brought back, it takes them again; points she has spent since are asked for in money instead.
   * (An order cancelled before this was kept, with no `cancelSettled`, gave nothing back and takes nothing.)
   */
  private async settleCancelled(tx: any, order: Order, cancelled: boolean): Promise<Partial<typeof orders.$inferInsert>> {
    if (!cancelled && !order.cancelSettled) return {};
    const credit = Number(order.creditUsed || 0);
    if (order.discountCode && order.discountCode !== "EXCHANGE") {
      await tx.update(discountCodes).set({ usedCount: sql`GREATEST(0, COALESCE(${discountCodes.usedCount}, 0) + ${cancelled ? -1 : 1})` }).where(eq(discountCodes.code, order.discountCode));
    }
    if (credit <= 0 || !order.userId) return { cancelSettled: cancelled };
    if (cancelled) {
      await tx.execute(sql`UPDATE users SET credit = credit::numeric + ${credit} WHERE id = ${order.userId}`);
      return { cancelSettled: true };
    }
    const [owner] = await tx.select({ credit: users.credit }).from(users).where(eq(users.id, order.userId)).for("update");
    const taken = Math.min(credit, Number(owner?.credit || 0)), missing = credit - taken;
    if (taken > 0) await tx.execute(sql`UPDATE users SET credit = credit::numeric - ${taken} WHERE id = ${order.userId}`);
    return {
      cancelSettled: false,
      ...(missing > 0.004 ? { creditUsed: taken > 0 ? taken.toFixed(2) : null, totalAmount: (Number(order.totalAmount) + missing).toFixed(2) } : {}),
    };
  }

  /** The points of an order: given to her account when it is delivered, taken back when it no longer is. */
  private async settlePoints(tx: any, order: Order, delivered: boolean): Promise<Partial<typeof orders.$inferInsert>> {
    if (delivered) {
      const on = (await this.getSiteSetting("loyalty_points_enabled")) !== "false";
      const points = on ? pointsFor(order) : 0;
      if (points > 0) await tx.execute(sql`UPDATE users SET points = points + ${points} WHERE id = ${order.userId}`);
      return { pointsAwarded: points };
    }
    // Exactly what this order gave (one delivered before that was written down gave the usual sum).
    const points = order.pointsAwarded ?? pointsFor(order);
    if (points > 0) await tx.execute(sql`UPDATE users SET points = GREATEST(0, points - ${points}) WHERE id = ${order.userId}`);
    return { pointsAwarded: null };
  }

  /**
   * Permanently delete one or more orders (e.g. removing test orders).
   * Does NOT touch product stock — deleting an order record no longer
   * restocks its items; stock is only ever adjusted by actual returns/
   * exchanges/cancellations, not by removing the order record.
   * Removes dependent rows first (order items, exchange requests) to satisfy
   * foreign key constraints, then deletes the orders themselves.
   * Returns the number of orders actually deleted.
   */
  async deleteOrders(ids: number[]): Promise<number> {
    if (!ids || ids.length === 0) return 0;
    return await db.transaction(async (tx) => {
      await tx.delete(exchangeRequests).where(inArray(exchangeRequests.orderId, ids));
      await tx.delete(orderItems).where(inArray(orderItems.orderId, ids));
      const deleted = await tx.delete(orders).where(inArray(orders.id, ids)).returning();
      return deleted.length;
    });
  }

  async getUserLoyalty(userId: number): Promise<{ points: number; credit: string }> {
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    return { points: (u as any)?.points ?? 0, credit: ((u as any)?.credit ?? "0").toString() };
  }

  async convertUserPoints(userId: number, requestedPoints?: number): Promise<{ points: number; credit: string; converted: number; creditAdded: number }> {
    return await db.transaction(async (tx) => {
      const [u] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
      if (!u) throw new Error("User not found");
      const have = u.points ?? 0;
      const wanted = requestedPoints && requestedPoints > 0 ? Math.min(Math.floor(requestedPoints), have) : have;
      // Whole shekels only.
      const creditAdded = Math.floor(wanted / POINTS_PER_SHEKEL), converted = creditAdded * POINTS_PER_SHEKEL;
      if (converted < POINTS_TO_CONVERT) throw new Error("NOT_ENOUGH_POINTS");
      const points = have - converted, credit = (Math.round((Number(u.credit ?? 0) + creditAdded) * 100) / 100).toString();
      await tx.update(users).set({ points, credit }).where(eq(users.id, userId));
      return { points, credit, converted, creditAdded };
    });
  }

  async getStats(): Promise<{totalProducts: number, totalUsers: number, totalOrders: number, totalSales: number, lowStockCount: number}> {
    const [stock] = await db.select({ all: sql<number>`cast(count(*) as int)`, low: sql<number>`cast(count(*) filter (where ${products.stockQuantity} <= 2) as int)` }).from(products);
    const [people] = await db.select({ all: sql<number>`cast(count(*) as int)` }).from(users);
    // An exchange's order is not another sale, and points are a way of paying (the reports' rules).
    const [sold] = await db.select({
      orders: sql<number>`cast(count(*) filter (where ${orders.status} <> 'Cancelled') as int)`,
      sales: sql<string | null>`sum(${orders.totalAmount} - ${orders.shippingCost} + coalesce(${orders.creditUsed}, 0)) filter (where ${orders.status} = 'Delivered')`,
    }).from(orders).where(sql`coalesce(${orders.discountCode}, '') <> 'EXCHANGE'`);
    return { totalProducts: stock.all, totalUsers: people.all, totalOrders: sold.orders, totalSales: Number(sold.sales || 0), lowStockCount: stock.low };
  }

  async getWishlist(userId: number): Promise<Wishlist[]> {
    return await db.select().from(wishlist).where(eq(wishlist.userId, userId));
  }

  async getWishlistWithProducts(userId: number): Promise<(Wishlist & { product: Product | null })[]> {
    const items = await db.select().from(wishlist).where(eq(wishlist.userId, userId));
    const result = await Promise.all(
      items.map(async (item) => {
        const [product] = await db.select().from(products).where(eq(products.id, item.productId));
        return { ...item, product: product ?? null };
      })
    );
    return result;
  }

  async addToWishlist(userId: number, productId: number, color?: string | null): Promise<Wishlist> {
    const [item] = await db.insert(wishlist).values({ userId, productId, color: color ?? null }).returning();
    return item;
  }

  async removeFromWishlist(id: number, userId: number): Promise<boolean> {
    const [deleted] = await db.delete(wishlist).where(and(eq(wishlist.id, id), eq(wishlist.userId, userId))).returning();
    return !!deleted;
  }

  async isInWishlist(userId: number, productId: number): Promise<boolean> {
    const [item] = await db.select().from(wishlist).where(and(eq(wishlist.userId, userId), eq(wishlist.productId, productId)));
    return !!item;
  }

  async getCartItems(userId: number): Promise<(CartItemRow & { product: Product })[]> {
    const rows = await db
      .select({ cartItem: cartItems, product: products })
      .from(cartItems)
      .innerJoin(products, eq(cartItems.productId, products.id))
      .where(eq(cartItems.userId, userId));
    return rows.map(r => ({ ...r.cartItem, product: r.product }));
  }

  async upsertCartItem(userId: number, productId: number, quantity: number, size?: string | null, color?: string | null): Promise<void> {
    const existing = await db
      .select()
      .from(cartItems)
      .where(and(
        eq(cartItems.userId, userId),
        eq(cartItems.productId, productId),
        // A piece with no size or colour may be stored as NULL or as an empty text; both mean "none".
        size ? eq(cartItems.size, size) : sql`coalesce(${cartItems.size}, '') = ''`,
        color ? eq(cartItems.color, color) : sql`coalesce(${cartItems.color}, '') = ''`,
      ));
    if (existing.length > 0) {
      await db
        .update(cartItems)
        .set({ quantity: existing[0].quantity + quantity, updatedAt: new Date() })
        .where(eq(cartItems.id, existing[0].id));
    } else {
      await db.insert(cartItems).values({ userId, productId, quantity, size: size || null, color: color || null });
    }
  }

  async updateCartItemQty(userId: number, productId: number, quantity: number, size?: string | null, color?: string | null): Promise<void> {
    if (quantity < 1) return;
    await db
      .update(cartItems)
      .set({ quantity, updatedAt: new Date() })
      .where(and(
        eq(cartItems.userId, userId),
        eq(cartItems.productId, productId),
        size ? eq(cartItems.size, size) : sql`${cartItems.size} is null`,
        color ? eq(cartItems.color, color) : sql`${cartItems.color} is null`,
      ));
  }

  async removeCartItem(userId: number, productId: number, size?: string | null, color?: string | null): Promise<void> {
    await db
      .delete(cartItems)
      .where(and(
        eq(cartItems.userId, userId),
        eq(cartItems.productId, productId),
        size ? eq(cartItems.size, size) : sql`${cartItems.size} is null`,
        color ? eq(cartItems.color, color) : sql`${cartItems.color} is null`,
      ));
  }

  async clearUserCart(userId: number): Promise<void> {
    await db.delete(cartItems).where(eq(cartItems.userId, userId));
  }

  async mergeGuestCart(userId: number, guestItems: Array<{ productId: number; quantity: number; size?: string | null; color?: string | null }>): Promise<void> {
    for (const item of guestItems) {
      await this.upsertCartItem(userId, item.productId, item.quantity, item.size, item.color);
    }
  }

  async getReviews(productId: number): Promise<Review[]> {
    return await db.select().from(reviews).where(eq(reviews.productId, productId));
  }

  async createReview(review: InsertReview): Promise<Review> {
    const [newReview] = await db.insert(reviews).values(review).returning();
    return newReview;
  }

  async validateDiscountCode(code: string): Promise<DiscountCode | undefined> {
    const discount = await this.codeNamed(code);
    if (!discount || !discount.isActive) return undefined;
    if (discount.expiresAt && new Date(discount.expiresAt) < new Date()) return undefined;
    if (discount.maxUses && discount.usedCount && discount.usedCount >= discount.maxUses) return undefined;
    return discount;
  }

  /** A code by its name, usable or not. */
  private async codeNamed(code: string): Promise<DiscountCode | undefined> {
    const [discount] = await db.select().from(discountCodes).where(eq(discountCodes.code, code));
    return discount;
  }

  async getAllDiscountCodes(): Promise<DiscountCode[]> {
    return await db.select().from(discountCodes).orderBy(discountCodes.createdAt);
  }

  async createDiscountCode(data: InsertDiscountCode): Promise<DiscountCode> {
    const [created] = await db.insert(discountCodes).values(data).returning();
    return created;
  }

  async updateDiscountCode(id: number, data: Partial<InsertDiscountCode>): Promise<DiscountCode | undefined> {
    const [updated] = await db.update(discountCodes).set(data).where(eq(discountCodes.id, id)).returning();
    return updated;
  }

  async deleteDiscountCode(id: number): Promise<boolean> {
    const result = await db.delete(discountCodes).where(eq(discountCodes.id, id)).returning();
    return result.length > 0;
  }

  async getSiteSettings(): Promise<SiteSetting[]> {
    return await db.select().from(siteSettings);
  }

  async getSiteSetting(key: string): Promise<string | undefined> {
    const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key));
    return row?.value;
  }

  async setSiteSetting(key: string, value: string): Promise<SiteSetting> {
    const existing = await db.select().from(siteSettings).where(eq(siteSettings.key, key));
    if (existing.length > 0) {
      const [updated] = await db.update(siteSettings).set({ value }).where(eq(siteSettings.key, key)).returning();
      return updated;
    }
    const [created] = await db.insert(siteSettings).values({ key, value }).returning();
    return created;
  }

  async getProductByBarcode(barcode: string): Promise<Product | undefined> {
    const [product] = await db.select().from(products).where(eq(products.barcode, barcode));
    return product;
  }

  async createPosOrder(order: InsertPosOrder): Promise<PosOrder> {
    const [created] = await db.insert(posOrders).values(order).returning();
    return created;
  }

  async createPosOrderAtomic(
    order: InsertPosOrder,
    items: Array<{ productId: number; color?: string; size?: string; quantity: number; newSize?: boolean }>,
    // Offline sales already physically happened, so they must be recorded even if online stock has
    // since run out (e.g. a website order took the last piece). With allowOversell, stock clamps at 0
    // instead of rejecting the sale.
    opts?: { allowOversell?: boolean }
  ): Promise<PosOrder> {
    return await db.transaction(async (tx) => {
      // In the same order everywhere, so two sales of the same shoes never wait for each other.
      for (const item of [...items].sort((a, b) => a.productId - b.productId)) {
        // Lock the product row so concurrent transactions must wait
        const lockResult = await tx.execute(
          sql`SELECT * FROM products WHERE id = ${item.productId} FOR UPDATE`
        );
        const product = (lockResult as any).rows?.[0] ?? (lockResult as any)[0];
        if (!product) throw new Error(`Product ${item.productId} not found`);

        const colorVariants = (product.color_variants as any[]) || [];
        if (colorVariants.length > 0 && item.color) {
          const variantIdx = colorVariants.findIndex((cv: any) => cv.name === item.color);
          if (variantIdx === -1) throw new Error(`Color variant "${item.color}" not found`);
          const cv = colorVariants[variantIdx];
          const inv = { ...(cv.sizeInventory || {}) };
          const cvSizes: string[] = Array.isArray(cv.sizes) ? [...cv.sizes] : [];
          if (item.size) {
            const avail = inv[item.size] ?? 0;
            if (item.newSize) {
              // Selling a size the cashier picked from the POS "quick add"
              // hint — it isn't tracked in inventory yet (or was already
              // fully sold). Instead of rejecting the sale, record it as
              // newly received-and-immediately-sold stock: the size now
              // exists on the product and nets to 0 (or whatever remains),
              // so it shows up as out-of-stock everywhere afterward rather
              // than not existing at all.
              inv[item.size] = Math.max(0, avail - item.quantity);
              if (!cvSizes.includes(item.size)) cvSizes.push(item.size);
            } else {
              if (avail < item.quantity && !opts?.allowOversell) {
                throw new Error(`STOCK_ERROR:${product.name} (${item.color} / ${item.size}) — only ${avail} left`);
              }
              inv[item.size] = Math.max(0, avail - item.quantity);
            }
          } else {
            const total = Object.values(inv).reduce((s: number, q: any) => s + (q as number), 0) as number;
            if (total < item.quantity && !opts?.allowOversell) {
              throw new Error(`STOCK_ERROR:${product.name} (${item.color}) — only ${total} left`);
            }
          }
          colorVariants[variantIdx] = { ...cv, sizes: cvSizes, sizeInventory: inv };
          const mergedSizeInv: Record<string, number> = {};
          const mergedSizes = new Set<string>();
          colorVariants.forEach((cv: any) => {
            (cv.sizes || []).forEach((sz: string) => mergedSizes.add(sz));
            Object.entries(cv.sizeInventory || {}).forEach(([sz, qty]) => {
              mergedSizeInv[sz] = (mergedSizeInv[sz] || 0) + (qty as number);
            });
          });
          const totalStock = colorVariants.reduce((sum: number, cv: any) =>
            sum + Object.values(cv.sizeInventory || {}).reduce((s: number, q: any) => s + (q as number), 0), 0);
          // Always write colorVariants + sizeInventory (even at 0) — otherwise the
          // stale nonzero JSON lets the same last piece be "sold" again next time.
          await tx.update(products)
            .set({ colorVariants, sizeInventory: mergedSizeInv, sizes: Array.from(mergedSizes), stockQuantity: totalStock })
            .where(eq(products.id, item.productId));
        } else {
          const sizeInv = (product.size_inventory as Record<string, number>) || {};
          const prodSizes: string[] = Array.isArray(product.sizes) ? [...product.sizes] : [];
          if (item.size) {
            const avail = sizeInv[item.size] ?? 0;
            if (item.newSize) {
              sizeInv[item.size] = Math.max(0, avail - item.quantity);
              if (!prodSizes.includes(item.size)) prodSizes.push(item.size);
            } else {
              if (avail < item.quantity && !opts?.allowOversell) {
                throw new Error(`STOCK_ERROR:${product.name} (${item.size}) — only ${avail} left`);
              }
              sizeInv[item.size] = Math.max(0, avail - item.quantity);
            }
            const newStock = Object.values(sizeInv).reduce((s: number, q: any) => s + (q as number), 0) as number;
            await tx.update(products)
              .set({ sizeInventory: sizeInv, sizes: prodSizes, stockQuantity: newStock })
              .where(eq(products.id, item.productId));
          } else {
            const avail = product.stock_quantity as number ?? 0;
            if (avail < item.quantity && !opts?.allowOversell) {
              throw new Error(`STOCK_ERROR:${product.name} — only ${avail} left`);
            }
            const newStock = Math.max(0, avail - item.quantity);
            if (newStock === 0) {
              await tx.update(products).set({ stockQuantity: 0 }).where(eq(products.id, item.productId));
            } else {
              await tx.update(products)
                .set({ stockQuantity: newStock })
                .where(eq(products.id, item.productId));
            }
          }
        }
      }
      const [created] = await tx.insert(posOrders).values(order).returning();
      return created;
    });
  }

  async getPosOrders(): Promise<PosOrder[]> {
    const [orders, rawTransferredIds] = await Promise.all([
      db.select().from(posOrders).orderBy(desc(posOrders.createdAt)),
      this.getSiteSetting("pos_transferred_order_ids"),
    ]);
    let transferredIds = new Set<number>();
    try {
      const parsed = JSON.parse(rawTransferredIds || "[]");
      if (Array.isArray(parsed)) transferredIds = new Set(parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0));
    } catch {}
    const enrichedOrders = inferLegacyPosExchangeHistory(orders as PosOrder[]);
    return enrichedOrders.map((order) => ({
      ...order,
      transferred: transferredIds.has(order.id),
    })) as any;
  }

  async getPosOrderByClientRef(ref: string): Promise<PosOrder | undefined> {
    const [row] = await db.select().from(posOrders).where(eq(posOrders.clientRef, ref)).limit(1);
    return row;
  }

  async getPosOrderByOfflineNumber(offlineNumber: string): Promise<PosOrder | undefined> {
    const [row] = await db.select().from(posOrders).where(eq(posOrders.offlineNumber, offlineNumber)).limit(1);
    if (!row) return undefined;
    // Same enriched view as getPosOrderById (exchange history may be inferred from other invoices).
    return this.getPosOrderById(row.id);
  }

  async getPosOrderById(id: number): Promise<PosOrder | undefined> {
    // Exchange history can be inferred from another (replacement) invoice, so
    // use the enriched list here instead of reading the target row in isolation.
    const orders = await this.getPosOrders();
    return orders.find((order) => Number(order.id) === Number(id));
  }

  /**
   * Swaps piece(s) on an invoice (any sales channel; who may and when is the route's job) for one or
   * more other pieces (another size, colour or model — e.g. one ₪140 piece for
   * two or three cheaper or dearer ones). Everything happens in one transaction:
   * the returned piece(s) go back into stock, every new piece comes out of it
   * (all refused when any is short), the invoice lines and totals are updated,
   * and the swap is logged on the invoice. No separate exchange invoice is made.
   *
   * Pricing: another size/colour of the same model keeps the price it was sold
   * at; another model takes its current price. With keepTotal the new pieces'
   * prices are shared out so the invoice total does not change ("no difference").
   *
   * Throws Error codes the route turns into messages: SWAP_ORDER_NOT_FOUND,
   * SWAP_NOT_DELIVERY, SWAP_ITEM_CHANGED, SWAP_BAD_QUANTITY, SWAP_ITEM_RETURNED,
   * SWAP_SAME_ITEM, SWAP_NO_REPLACEMENT, SWAP_PRODUCT_NOT_FOUND, SWAP_COLOR_REQUIRED,
   * SWAP_SIZE_REQUIRED and STOCK_ERROR:<available>|<piece>.
   */
  async swapPosOrderItem(
    orderId: number,
    input: {
      itemIndex: number;
      expected: { productId: number; size?: string | null; color?: string | null };
      quantity: number;
      replacements: Array<{ productId: number; size?: string | null; color?: string | null; quantity?: number }>;
      keepTotal?: boolean;
      /** How the difference is paid or given back, when it isn't the way the invoice was paid. */
      paidBy?: PaidBy;
    },
    actor: { id: number; name: string; role: string },
  ): Promise<PosOrder> {
    const sameText = (a: unknown, b: unknown) => String(a || "") === String(b || "");
    const sumInv = (inv: Record<string, number>) =>
      Object.values(inv || {}).reduce((s: number, q: any) => s + (Number(q) || 0), 0);

    return await db.transaction(async (tx) => {
      // Lock the invoice so two swaps (or a swap and a payment edit) can't overlap.
      const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId)).for("update");
      if (!order) throw new Error("SWAP_ORDER_NOT_FOUND");
      if (isPosCancelled(order)) throw new Error("SWAP_CANCELLED");
      // Any invoice: delivery invoices from the invoice view, shop invoices from the exchange window.

      const items: any[] = (Array.isArray(order.items) ? order.items : []).map((it: any) => ({ ...it }));
      const line = items[input.itemIndex];
      const oldProductId = Number(line?.productId ?? line?.product_id);
      // The invoice may have been changed since the screen loaded it — never swap the wrong line.
      if (
        !line ||
        oldProductId !== Number(input.expected.productId) ||
        !sameText(line.size, input.expected.size) ||
        !sameText(line.color, input.expected.color)
      ) {
        throw new Error("SWAP_ITEM_CHANGED");
      }
      const lineQty = Math.max(0, Number(line.quantity) || 0);
      const qty = Number(input.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > lineQty) throw new Error("SWAP_BAD_QUANTITY");

      // Pieces already handed back through a normal exchange or return are in the shop, not
      // with the customer, so they cannot be swapped again from here.
      const sameAsLine = (it: any) =>
        Number(it?.productId ?? it?.product_id) === oldProductId &&
        sameText(it?.size, line.size) &&
        sameText(it?.color, line.color);
      let alreadyBack = 0;
      for (const ev of Array.isArray(order.exchangeHistory) ? order.exchangeHistory : []) {
        for (const ri of Array.isArray((ev as any)?.returnedItems) ? (ev as any).returnedItems : []) {
          if (sameAsLine(ri)) alreadyBack += Math.max(0, Number(ri.quantity) || 0);
        }
      }
      for (const ev of Array.isArray(order.returnHistory) ? order.returnHistory : []) {
        for (const ri of Array.isArray((ev as any)?.items) ? (ev as any).items : []) {
          if (sameAsLine(ri)) alreadyBack += Math.max(0, Number(ri.quantity) || 0);
        }
      }
      if (qty > Math.max(0, lineQty - alreadyBack)) throw new Error("SWAP_ITEM_RETURNED");

      // The new pieces — the same piece asked twice becomes one entry with both quantities.
      type Want = { productId: number; size: string; color: string; quantity: number };
      const wants: Want[] = [];
      for (const r of Array.isArray(input.replacements) ? input.replacements : []) {
        const w: Want = {
          productId: Number(r.productId),
          size: r.size ? String(r.size) : "",
          color: r.color ? String(r.color) : "",
          quantity: Number(r.quantity ?? 1),
        };
        if (!Number.isInteger(w.quantity) || w.quantity < 1) throw new Error("SWAP_BAD_QUANTITY");
        if (w.productId === oldProductId && sameText(w.size, line.size) && sameText(w.color, line.color)) {
          throw new Error("SWAP_SAME_ITEM");
        }
        const twin = wants.find((x) => x.productId === w.productId && x.size === w.size && x.color === w.color);
        if (twin) twin.quantity += w.quantity;
        else wants.push(w);
      }
      if (wants.length === 0) throw new Error("SWAP_NO_REPLACEMENT");

      // Lock the products in id order (same order everywhere, so no deadlocks).
      type Stock = { row: Product; colorVariants: any[]; sizeInventory: Record<string, number>; stockQuantity: number; touchedSizes: boolean };
      const stock = new Map<number, Stock>();
      const ids = Array.from(new Set([oldProductId, ...wants.map((w) => w.productId)])).sort((a, b) => a - b);
      for (const pid of ids) {
        if (!Number.isInteger(pid) || pid <= 0) continue;
        const [row] = await tx.select().from(products).where(eq(products.id, pid)).for("update");
        if (!row) continue;
        stock.set(pid, {
          row,
          colorVariants: (((row as any).colorVariants || []) as any[]).map((cv) => ({ ...cv, sizeInventory: { ...(cv?.sizeInventory || {}) } })),
          sizeInventory: { ...(((row as any).sizeInventory || {}) as Record<string, number>) },
          stockQuantity: Number(row.stockQuantity) || 0,
          touchedSizes: false,
        });
      }

      // Every new piece must be a real colour/size of a product that still exists.
      for (const w of wants) {
        const target = stock.get(w.productId);
        if (!target) throw new Error("SWAP_PRODUCT_NOT_FOUND");
        if (target.colorVariants.length > 0) {
          const cv = target.colorVariants.find((v) => v.name === w.color);
          if (!cv) throw new Error("SWAP_COLOR_REQUIRED");
          const sizes = new Set<string>([...(Array.isArray(cv.sizes) ? cv.sizes : []), ...Object.keys(cv.sizeInventory || {})]);
          if (sizes.size > 0 && !sizes.has(w.size)) throw new Error("SWAP_SIZE_REQUIRED");
        } else {
          const sizes = new Set<string>([
            ...(Array.isArray((target.row as any).sizes) ? ((target.row as any).sizes as string[]) : []),
            ...Object.keys(target.sizeInventory),
          ]);
          if (sizes.size > 0 && !sizes.has(w.size)) throw new Error("SWAP_SIZE_REQUIRED");
        }
      }

      // 1) The returned piece(s) come back into stock (skipped if the product was deleted since).
      const source = stock.get(oldProductId);
      if (source) {
        const oldSize = line.size ? String(line.size) : "";
        const oldColor = line.color ? String(line.color) : "";
        if (source.colorVariants.length > 0 && oldColor) {
          const cv = source.colorVariants.find((v) => v.name === oldColor);
          if (cv && oldSize) cv.sizeInventory[oldSize] = Math.max(0, Number(cv.sizeInventory[oldSize]) || 0) + qty;
        } else if (oldSize && source.sizeInventory[oldSize] !== undefined) {
          source.sizeInventory[oldSize] = Math.max(0, Number(source.sizeInventory[oldSize]) || 0) + qty;
          source.touchedSizes = true;
        } else {
          source.stockQuantity += qty;
        }
      }

      // 2) Every new piece goes out of stock — the whole swap is refused when any is short.
      for (const w of wants) {
        const target = stock.get(w.productId)!;
        const label = [target.row.name, w.size, w.color].filter(Boolean).join(" · ");
        const short = (avail: number) => new Error(`STOCK_ERROR:${Math.max(0, avail)}|${label}`);
        if (target.colorVariants.length > 0) {
          const cv = target.colorVariants.find((v) => v.name === w.color)!;
          if (w.size) {
            const avail = Number(cv.sizeInventory[w.size]) || 0;
            if (avail < w.quantity) throw short(avail);
            cv.sizeInventory[w.size] = avail - w.quantity;
          } else {
            const avail = sumInv(cv.sizeInventory);
            if (avail < w.quantity) throw short(avail);
          }
        } else if (w.size) {
          const avail = Number(target.sizeInventory[w.size]) || 0;
          if (avail < w.quantity) throw short(avail);
          target.sizeInventory[w.size] = avail - w.quantity;
          target.touchedSizes = true;
        } else {
          if (target.stockQuantity < w.quantity) throw short(target.stockQuantity);
          target.stockQuantity -= w.quantity;
        }
      }

      for (const [pid, st] of Array.from(stock.entries())) {
        if (st.colorVariants.length > 0) {
          const merged: Record<string, number> = {};
          st.colorVariants.forEach((cv) => {
            Object.entries(cv.sizeInventory || {}).forEach(([sz, q]) => {
              merged[sz] = (merged[sz] || 0) + (Number(q) || 0);
            });
          });
          // Always write the full picture (even at 0) so stale JSON can't resurrect a sold piece.
          await tx.update(products)
            .set({ colorVariants: st.colorVariants, sizeInventory: merged, stockQuantity: sumInv(merged) } as any)
            .where(eq(products.id, pid));
        } else if (st.touchedSizes) {
          await tx.update(products)
            .set({ sizeInventory: st.sizeInventory, stockQuantity: sumInv(st.sizeInventory) } as any)
            .where(eq(products.id, pid));
        } else {
          await tx.update(products).set({ stockQuantity: Math.max(0, st.stockQuantity) }).where(eq(products.id, pid));
        }
      }

      // 3) Prices, in agorot so nothing is lost to rounding. Another size/colour of the same
      //    model keeps the price it was sold at; another model takes its own current price.
      const oldPrice = parseFloat(line.price) || 0;
      const oldUnitC = Math.round(oldPrice * 100);
      const returnedC = oldUnitC * qty;
      const unitC = wants.map((w) => {
        if (w.productId === oldProductId) return oldUnitC;
        const row = stock.get(w.productId)!.row;
        return Math.round((parseFloat((row.discountPrice as string | null) || row.price) || 0) * 100);
      });
      if (input.keepTotal) {
        // "No difference": share the returned value out over the new pieces in proportion
        // to their prices, so the invoice total stays exactly as it was.
        const baseC = wants.reduce((s, w, i) => s + unitC[i] * w.quantity, 0);
        const pieces = wants.reduce((s, w) => s + w.quantity, 0);
        for (let i = 0; i < wants.length; i++) {
          unitC[i] = baseC > 0 ? Math.floor((unitC[i] * returnedC) / baseC) : Math.floor(returnedC / pieces);
        }
        let rest = returnedC - wants.reduce((s, w, i) => s + unitC[i] * w.quantity, 0);
        // Hand the leftover agorot to the lines that can take them whole (single pieces first).
        const order_ = wants.map((_, i) => i).sort((a, b) => wants[a].quantity - wants[b].quantity);
        for (const i of order_) {
          if (rest <= 0) break;
          const add = Math.floor(rest / wants[i].quantity);
          unitC[i] += add;
          rest -= add * wants[i].quantity;
        }
      }
      const newLines: any[] = wants.map((w, i) => {
        const row = stock.get(w.productId)!.row;
        return {
          productId: w.productId,
          name: row.name,
          barcode: (row as any).barcode || null,
          quantity: w.quantity,
          price: (unitC[i] / 100).toFixed(2),
          ...(w.size ? { size: w.size } : {}),
          ...(w.color ? { color: w.color } : {}),
        };
      });
      const newC = wants.reduce((s, w, i) => s + unitC[i] * w.quantity, 0);
      const diff = (newC - returnedC) / 100;

      // 4) The invoice lines: the returned piece(s) leave, the new ones take their place.
      if (qty === lineQty) {
        items.splice(input.itemIndex, 1, ...newLines);
      } else {
        items[input.itemIndex] = { ...line, quantity: lineQty - qty };
        items.splice(input.itemIndex + 1, 0, ...newLines);
      }
      // A new piece the invoice already has at that same price is kept as one line.
      for (const nl of newLines) {
        const twin = items.findIndex(
          (it) =>
            it !== nl &&
            !newLines.includes(it) &&
            Number(it?.productId ?? it?.product_id) === nl.productId &&
            sameText(it?.size, nl.size) &&
            sameText(it?.color, nl.color) &&
            Math.abs((parseFloat(it?.price) || 0) - parseFloat(nl.price)) < 0.005,
        );
        if (twin >= 0) {
          items[twin] = { ...items[twin], quantity: (Number(items[twin].quantity) || 0) + nl.quantity };
          items.splice(items.indexOf(nl), 1);
        }
      }

      // 5) Totals move by the price difference only, so any discount on the invoice stays as it was.
      //    (A delivery's money is with the courier: it moves the way the invoice is paid.)
      const paidBy = isDeliverySale(order) || diff === 0 ? undefined : input.paidBy;
      const set: Record<string, unknown> = { items, ...movedTotals(order, newC - returnedC, paidBy) };
      if (order.subtotalAmount != null) {
        set.subtotalAmount = Math.max(0, (parseFloat(order.subtotalAmount) || 0) + diff).toFixed(2);
      }

      const toItems = newLines.map((nl) => ({
        productId: nl.productId,
        name: nl.name,
        size: nl.size || undefined,
        color: nl.color || undefined,
        price: nl.price,
        quantity: nl.quantity,
      }));
      set.swapHistory = [
        ...(Array.isArray(order.swapHistory) ? order.swapHistory : []),
        {
          swappedAt: new Date().toISOString(),
          quantity: qty,
          from: {
            productId: oldProductId,
            name: line.name ? String(line.name) : undefined,
            size: line.size ? String(line.size) : undefined,
            color: line.color ? String(line.color) : undefined,
            price: oldPrice.toFixed(2),
          },
          // First new piece (kept for older screens) and the full list of new pieces.
          to: toItems[0],
          toItems,
          priceDifference: diff.toFixed(2),
          ...(paidBy ? { paidBy } : {}),
          byUserId: actor.id,
          byName: actor.name,
          byRole: actor.role,
        },
      ];

      const [updated] = await tx.update(posOrders).set(set as any).where(eq(posOrders.id, orderId)).returning();
      return updated;
    });
  }

  /**
   * Pieces of an invoice came back (a delivery nobody took, or a return at the shop): all of them (the
   * invoice is cancelled) or the ones in `pieces`. They go back into stock and the return is noted on
   * the invoice, in one transaction. `seen` is the invoice's revision on the screen, so a second press
   * can't take the same pieces in twice.
   * Throws RETURN_ORDER_NOT_FOUND, RETURN_CHANGED and the codes of planReturn().
   */
  async returnPosPieces(
    orderId: number,
    input: { pieces?: ReturnRequest[]; seen: number; paidBy?: PaidBy },
    actor: { id: number; name: string; role: string },
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId)).for("update");
      if (!order) throw new Error("RETURN_ORDER_NOT_FOUND");
      if (isPosCancelled(order)) throw new Error("RETURN_CANCELLED");
      if (invoiceRevision(order) !== input.seen) throw new Error("RETURN_CHANGED");
      const plan = planReturn(order, input.pieces, isDeliverySale(order) ? undefined : input.paidBy);
      await this.moveStock(tx, plan.items.map((it) => it.productId), (sheets) => {
        for (const it of plan.items) {
          const sheet = sheets.get(it.productId);
          if (sheet) it.stocked = putBack(sheet, it);
        }
      });
      const now = new Date();
      const event: PieceReturn = {
        at: now.toISOString(), whole: plan.whole, items: plan.items, amount: plan.amount, card: plan.card, discount: plan.discount,
        byUserId: actor.id, byName: actor.name, byRole: actor.role,
      };
      await tx.update(posOrders)
        .set({ ...plan.set, ...(plan.whole ? { cancelledAt: now } : {}), pieceReturns: [...pieceReturnsOf(order), event] } as any)
        .where(eq(posOrders.id, orderId));
    });
  }

  /**
   * Undoes the last return on an invoice: its pieces go out of stock again and the invoice is
   * what it was before. Throws RETURN_ORDER_NOT_FOUND, RETURN_CHANGED, RETURN_NONE and
   * STOCK_ERROR:<available>|<piece> when a piece was sold in the meantime (nothing changes then).
   */
  async undoPosReturn(orderId: number, seen: number, actor: { name: string }): Promise<void> {
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId)).for("update");
      if (!order) throw new Error("RETURN_ORDER_NOT_FOUND");
      if (invoiceRevision(order) !== seen) throw new Error("RETURN_CHANGED");
      const { position, event, set } = planReturnUndo(order);
      await this.moveStock(tx, event.items.map((it) => it.productId), (sheets) => {
        for (const it of event.items) {
          if (it.stocked <= 0) continue;
          const sheet = sheets.get(it.productId);
          const there = sheet ? takeOut(sheet, { size: it.size, color: it.color, quantity: it.stocked }) : 0;
          if (there < it.stocked) throw new Error(`STOCK_ERROR:${there}|${[it.name, it.size, it.color].filter(Boolean).join(" · ")}`);
        }
      });
      const pieceReturns = pieceReturnsOf(order).map((r, i) => (i === position ? { ...r, undoneAt: new Date().toISOString(), undoneBy: actor.name } : r));
      await tx.update(posOrders).set({ ...set, pieceReturns } as any).where(eq(posOrders.id, orderId));
    });
  }

  /** Locks these products (in the same order everywhere), lets `change` move their stock, and writes it. */
  private async moveStock(tx: any, productIds: number[], change: (sheets: Map<number, StockSheet>, names: Map<number, string>) => void): Promise<void> {
    const sheets = new Map<number, StockSheet>(), names = new Map<number, string>();
    for (const id of Array.from(new Set(productIds)).sort((a, b) => a - b)) {
      if (!Number.isInteger(id) || id <= 0) continue;
      const [row] = await tx.select().from(products).where(eq(products.id, id)).for("update");
      if (!row) continue;
      sheets.set(id, stockSheet(row));
      names.set(id, row.name);
    }
    const before = new Map(Array.from(sheets, ([id, sheet]) => [id, JSON.stringify(sheet)] as const));
    change(sheets, names);
    for (const [id, sheet] of Array.from(sheets)) {
      if (JSON.stringify(sheet) !== before.get(id)) await tx.update(products).set(stockFields(sheet) as any).where(eq(products.id, id));
    }
  }

  /**
   * Switches an invoice between "cash" and "card" (used by the reports page
   * when the wrong method was picked at checkout). The cash_amount/
   * card_amount columns are re-synced to match — the full total moves onto
   * whichever method is now selected and the other is zeroed — since the
   * cash/card summary totals elsewhere are computed straight from these two
   * columns; leaving them stale would silently corrupt those reports.
   * Also used to convert a "split" invoice into a single cash/card invoice —
   * the full total moves onto the chosen method and the other is zeroed.
   */
  async updatePosOrderPaymentMethod(
    id: number,
    method: "cash" | "card" | "split",
    splitAmounts?: { cashAmount: number; cardAmount: number },
  ): Promise<PosOrder | undefined> {
    const [existing] = await db.select().from(posOrders).where(eq(posOrders.id, id));
    if (!existing) return undefined;
    const total = existing.totalAmount;
    const [updated] = await db
      .update(posOrders)
      .set({
        paymentMethod: method,
        cashAmount:
          method === "cash"
            ? total
            : method === "split"
              ? splitAmounts!.cashAmount.toFixed(2)
              : "0",
        cardAmount:
          method === "card"
            ? total
            : method === "split"
              ? splitAmounts!.cardAmount.toFixed(2)
              : "0",
      })
      .where(eq(posOrders.id, id))
      .returning();
    return updated;
  }

  async updatePosOrdersTransferred(ids: number[], transferred: boolean): Promise<PosOrder[]> {
    if (ids.length === 0) return [];
    const rawCurrent = await this.getSiteSetting("pos_transferred_order_ids");
    let current = new Set<number>();
    try {
      const parsed = JSON.parse(rawCurrent || "[]");
      if (Array.isArray(parsed)) current = new Set(parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0));
    } catch {}
    ids.forEach((id) => transferred ? current.add(id) : current.delete(id));
    await this.setSiteSetting("pos_transferred_order_ids", JSON.stringify(Array.from(current).sort((a, b) => a - b)));
    const updated = await db.select().from(posOrders).where(inArray(posOrders.id, ids));
    return updated.map((order) => ({ ...order, transferred })) as any;
  }

  /**
   * Permanently delete ALL POS invoices/transactions.
   * Does NOT touch product stock — deleting a POS invoice record no longer
   * restocks its items; stock is only ever adjusted by actual returns/
   * exchanges, not by removing the invoice record.
   * No other tables reference pos_orders, so the delete itself is safe.
   * Returns the number of rows deleted.
   */
  async deleteAllPosOrders(): Promise<number> {
    return await db.transaction(async (tx) => {
      const deleted = await tx.delete(posOrders).returning();
      return deleted.length;
    });
  }

  /**
   * Permanently delete specific POS invoices/transactions by id.
   * Same no-restock semantics as deleteAllPosOrders — deleting an invoice
   * record never touches product stock.
   */
  async deletePosOrdersByIds(ids: number[]): Promise<number> {
    if (ids.length === 0) return 0;
    return await db.transaction(async (tx) => {
      const deleted = await tx.delete(posOrders).where(inArray(posOrders.id, ids)).returning();
      return deleted.length;
    });
  }

  async recordProductEvent(event: InsertProductEvent): Promise<void> {
    await db.insert(productEvents).values(event);
  }

  async getProductRecommendations(productId: number): Promise<number[]> {
    // Combine order co-occurrence (weight 3) + session co-view (weight 1)
    const result = await db.execute(sql`
      SELECT product_id, SUM(score) AS total_score
      FROM (
        -- Products bought together in the same order (strongest signal)
        SELECT oi2.product_id, COUNT(*)::int * 3 AS score
        FROM order_items oi1
        JOIN order_items oi2
          ON oi1.order_id = oi2.order_id AND oi2.product_id != oi1.product_id
        WHERE oi1.product_id = ${productId}
        GROUP BY oi2.product_id

        UNION ALL

        -- Products rung up together on the same POS invoice (shop and delivery sales)
        SELECT NULLIF(other->>'productId', '')::int AS product_id, COUNT(*)::int * 3 AS score
        FROM pos_orders po
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(po.items) = 'array' THEN po.items ELSE '[]'::jsonb END) AS mine
        CROSS JOIN LATERAL jsonb_array_elements(po.items) AS other
        WHERE po.cancelled_at IS NULL
          AND mine->>'productId' = ${String(productId)}
          AND (other->>'productId') ~ '^[0-9]+$'
          AND other->>'productId' <> ${String(productId)}
        GROUP BY 1

        UNION ALL

        -- Products viewed together in the same session
        SELECT pe2.product_id, COUNT(*)::int AS score
        FROM product_events pe1
        JOIN product_events pe2
          ON pe1.session_id = pe2.session_id AND pe2.product_id != pe1.product_id
        WHERE pe1.product_id = ${productId}
          AND pe1.session_id IS NOT NULL
          AND pe2.event_type IN ('view', 'cart_add')
        GROUP BY pe2.product_id

        UNION ALL

        -- Products added to cart together in the same session (weight 2)
        SELECT pe2.product_id, COUNT(*)::int * 2 AS score
        FROM product_events pe1
        JOIN product_events pe2
          ON pe1.session_id = pe2.session_id AND pe2.product_id != pe1.product_id
        WHERE pe1.product_id = ${productId}
          AND pe1.session_id IS NOT NULL
          AND pe2.event_type = 'cart_add'
        GROUP BY pe2.product_id
      ) sub
      GROUP BY product_id
      ORDER BY total_score DESC
      LIMIT 12
    `);
    // Real "bought / viewed together" matches first; then what sells best, so the rows on the
    // product page are never random. Only pieces that can be bought right now.
    const [bestSellers, all] = await Promise.all([this.rankedBySales((s) => s.all + s.recent * 2), this.getProducts()]);
    const inStock = new Set(all.filter((p) => (p.stockQuantity ?? 0) > 0).map((p) => p.id));
    const ids: number[] = [];
    for (const id of [...(result.rows as any[]).map((r) => Number(r.product_id)), ...bestSellers.map((p) => p.id)]) {
      if (id !== productId && inStock.has(id) && !ids.includes(id)) ids.push(id);
      if (ids.length >= 60) break;
    }
    return ids;
  }

  // ---- Exchange Requests ----
  async getOrderItem(id: number): Promise<OrderItem | undefined> {
    const [it] = await db.select().from(orderItems).where(eq(orderItems.id, id));
    return it;
  }

  async createExchangeRequest(userId: number, data: InsertExchangeRequest): Promise<ExchangeRequest> {
    // The piece's row is held while it is checked, so two taps at once make one request, not two.
    return db.transaction(async (tx) => {
      const itemId = Number((data as any).orderItemId) || 0;
      if (itemId) {
        await tx.execute(sql`SELECT id FROM order_items WHERE id = ${itemId} FOR UPDATE`);
        const [already] = await tx.select({ id: exchangeRequests.id }).from(exchangeRequests).where(eq(exchangeRequests.orderItemId, itemId)).limit(1);
        if (already) throw new Error("exchange_already_requested");
      }
      const [row] = await tx.insert(exchangeRequests).values({ ...data, userId }).returning();
      return row;
    });
  }

  async getUserExchangeRequests(userId: number): Promise<(ExchangeRequest & { product: Product | null; order: Order | null })[]> {
    const rows = await db
      .select()
      .from(exchangeRequests)
      .leftJoin(products, eq(exchangeRequests.productId, products.id))
      .leftJoin(orders, eq(exchangeRequests.orderId, orders.id))
      .where(eq(exchangeRequests.userId, userId))
      .orderBy(desc(exchangeRequests.createdAt));
    return rows.map((r: any) => ({ ...r.exchange_requests, product: r.products, order: r.orders }));
  }

  async getAllExchangeRequests(): Promise<(ExchangeRequest & { product: Product | null; order: Order | null; user: User | null })[]> {
    const rows = await db
      .select()
      .from(exchangeRequests)
      .leftJoin(products, eq(exchangeRequests.productId, products.id))
      .leftJoin(orders, eq(exchangeRequests.orderId, orders.id))
      .leftJoin(users, eq(exchangeRequests.userId, users.id))
      .orderBy(desc(exchangeRequests.createdAt));
    return rows.map((r: any) => ({ ...r.exchange_requests, product: r.products, order: r.orders, user: r.users }));
  }

  async getExchangeRequestById(id: number): Promise<(ExchangeRequest & { product: Product | null; order: Order | null; user: User | null }) | undefined> {
    const rows = await db
      .select()
      .from(exchangeRequests)
      .leftJoin(products, eq(exchangeRequests.productId, products.id))
      .leftJoin(orders, eq(exchangeRequests.orderId, orders.id))
      .leftJoin(users, eq(exchangeRequests.userId, users.id))
      .where(eq(exchangeRequests.id, id))
      .limit(1);
    if (!rows.length) return undefined;
    const r = rows[0] as any;
    return { ...r.exchange_requests, product: r.products, order: r.orders, user: r.users };
  }

  /**
   * The admin's answer to an exchange request. It is given once: a second press, or another admin at the same
   * moment, gets EXCHANGE_DECIDED. Approved, a new order sends her the piece she asked for against the price she
   * paid for the first one, and the stock follows both: the piece coming back goes on the shelf, the other leaves
   * it (never refused for stock: the shelf stops at 0).
   */
  async decideExchange(id: number, status: "approved" | "denied", adminNote: string | null, pickupCode?: string): Promise<ExchangeRequest | undefined> {
    return await db.transaction(async (tx) => {
      const [request] = await tx.select().from(exchangeRequests).where(eq(exchangeRequests.id, id)).for("update");
      if (!request) return undefined;
      if (request.status !== "pending") throw new Error("EXCHANGE_DECIDED");
      let newOrderId: number | null = null;
      if (status === "approved") {
        const [from] = await tx.select().from(orders).where(eq(orders.id, request.orderId));
        const [piece] = await tx.select().from(orderItems).where(eq(orderItems.id, request.orderItemId));
        // What she really paid for the piece, not what it sells for today.
        const price = Number(piece.price).toFixed(2), shippingCost = Number(from.shippingCost || 0).toFixed(2);
        const [made] = await tx.insert(orders).values({
          userId: request.userId, status: "Pending", paymentMethod: "Exchange",
          fullName: from.fullName, phone: from.phone, phone2: from.phone2, address: from.address, city: from.city,
          shippingRegion: from.shippingRegion, shippingCost, totalAmount: shippingCost,
          deliveryMethod: from.deliveryMethod, pickupCode: from.deliveryMethod === "pickup" ? pickupCode ?? null : null,
          discountCode: "EXCHANGE", discountAmount: price, cartOffer: "none",
          notes: `استبدال لطلب رقم #${String(from.id).padStart(6, "0")} · السعر الأصلي: ₪${price}`,
        }).returning();
        const next = { productId: request.productId, size: request.preferredSize, color: request.preferredColor };
        await tx.insert(orderItems).values({ ...next, orderId: made.id, quantity: 1, price });
        await this.movePieces(tx, [{ productId: piece.productId, size: piece.size, color: piece.color, by: 1 }, { ...next, by: -1 }], true);
        newOrderId = made.id;
      }
      const [updated] = await tx.update(exchangeRequests).set({ status, adminNote, newOrderId, resolvedAt: new Date() }).where(eq(exchangeRequests.id, id)).returning();
      return updated;
    });
  }

  async createNotification(data: InsertNotification): Promise<Notification> {
    const [row] = await db.insert(notifications).values(data).returning();
    return row;
  }

  async getUserNotifications(userId: number): Promise<Notification[]> {
    return db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(30);
  }

  async markAllNotificationsRead(userId: number): Promise<void> {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
  }

  async getProductGroups(): Promise<ProductGroup[]> {
    return db.select().from(productGroups).orderBy(desc(productGroups.createdAt));
  }

  async createProductGroup(name: string, productIds: number[]): Promise<ProductGroup> {
    const [row] = await db.insert(productGroups).values({ name, productIds }).returning();
    return row;
  }

  async addProductsToGroup(id: number, newProductIds: number[]): Promise<ProductGroup | undefined> {
    const [existing] = await db.select().from(productGroups).where(eq(productGroups.id, id));
    if (!existing) return undefined;
    const merged = Array.from(new Set([...existing.productIds, ...newProductIds]));
    const [row] = await db.update(productGroups).set({ productIds: merged }).where(eq(productGroups.id, id)).returning();
    return row;
  }

  async deleteProductGroup(id: number): Promise<boolean> {
    await db.delete(productGroups).where(eq(productGroups.id, id));
    return true;
  }
}

export const storage = new DatabaseStorage();
