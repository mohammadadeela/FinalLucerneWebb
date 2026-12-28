import { pgTable, text, serial, integer, boolean, timestamp, numeric, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { PieceReturn } from "./posReturn";
import type { SwapEvent } from "./posSwap";
import type { InvoiceEdit } from "./posEdit";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  role: text("role").notNull().default("customer"),
  fullName: text("full_name"),
  phone: text("phone"),
  address: text("address"),
  isVerified: boolean("is_verified").default(false),
  isBlocked: boolean("is_blocked").default(false),
  verificationCode: text("verification_code"),
  points: integer("points").notNull().default(0),
  credit: numeric("credit").notNull().default("0"),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  nameAr: text("name_ar"),
  slug: text("slug").notNull().unique(),
  image: text("image"),
  showOnHome: boolean("show_on_home").default(false),
  sizeGuide: text("size_guide").default("auto"),
});

export const subcategories = pgTable("subcategories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  nameAr: text("name_ar"),
  slug: text("slug").notNull(),
  image: text("image"),
  categoryId: integer("category_id").references(() => categories.id).notNull(),
  isActive: boolean("is_active").default(true),
  showOnHome: boolean("show_on_home").default(false),
}, (table) => ({
  categoryIdx: index("idx_subcategories_category_id").on(table.categoryId),
}));

export interface MediaItem {
  type: "image" | "video";
  url: string;
  isPrimary?: boolean;
  poster?: string;
  aiGenerated?: boolean;
}

export interface ColorVariant {
  name: string;
  colorCode: string;
  mainImage: string;
  images: string[];
  sizes: string[];
  sizeInventory: Record<string, number>;
  // Reference used for AI photography, independent of mainImage.
  originalImage?: string;
  colorTags?: string[];
  media?: MediaItem[];
  barcode?: string;
}

export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  // English name and description, shown when a customer browses the shop in English.
  nameEn: text("name_en"),
  // Extra views cut automatically from the product's own photos (see server/autoViews.ts).
  autoViews: jsonb("auto_views").$type<{ v: number; bySource: Record<string, string[]> }>(),
  descriptionEn: text("description_en"),
  price: numeric("price").notNull(),
  costPrice: numeric("cost_price"),
  discountPrice: numeric("discount_price"),
  mainImage: text("main_image").notNull(),
  images: jsonb("images").$type<string[]>().default([]),
  categoryId: integer("category_id").references(() => categories.id),
  subcategoryId: integer("subcategory_id").references(() => subcategories.id),
  subcategoryIds: integer("subcategory_ids").array().default([]),
  brand: text("brand"),
  barcode: text("barcode"),
  sizes: jsonb("sizes").$type<string[]>().default([]),
  colors: jsonb("colors").$type<string[]>().default([]),
  sizeInventory: jsonb("size_inventory").$type<Record<string, number>>().default({}),
  colorVariants: jsonb("color_variants").$type<ColorVariant[]>().default([]),
  videoUrl: text("video_url"),
  stockQuantity: integer("stock_quantity").notNull().default(0),
  isFeatured: boolean("is_featured").default(false),
  isNewArrival: boolean("is_new_arrival").default(false),
  isBestSeller: boolean("is_best_seller").default(false),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  categoryIdx: index("idx_products_category_id").on(table.categoryId),
  subcategoryIdx: index("idx_products_subcategory_id").on(table.subcategoryId),
}));

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id),
  totalAmount: numeric("total_amount").notNull(),
  shippingCost: numeric("shipping_cost").notNull().default("0"),
  shippingRegion: text("shipping_region"),
  status: text("status").notNull().default("Pending"), // Pending, OnTheWay, Delivered, Cancelled
  paymentMethod: text("payment_method").notNull().default("Cash on delivery"),
  fullName: text("full_name").notNull(),
  phone: text("phone").notNull(),
  phone2: text("phone2"),
  address: text("address").notNull(),
  city: text("city").notNull(),
  notes: text("notes"),
  discountCode: text("discount_code"),
  discountAmount: numeric("discount_amount"),
  creditUsed: numeric("credit_used"),
  // The points it gave when it was delivered (empty until then), so taking that back takes exactly as many.
  pointsAwarded: integer("points_awarded"),
  // "delivery" (default) or "pickup" (customer collects from the store; online payment only).
  deliveryMethod: text("delivery_method").notNull().default("delivery"),
  // Short code the customer shows at the store to collect a pickup order. Server-generated only.
  pickupCode: text("pickup_code"),
  // Optional email a guest (not signed in) can leave for the order confirmation.
  guestEmail: text("guest_email"),
  // The cart offer this order got ("delivery", "gift", "bundle", or "none") and what it took off,
  // so the admin sees it: money off the delivery price (shippingCost is already after it), and the
  // quantity-offer discount (also counted inside discountAmount). Server-set only; null on orders
  // from before these columns, whose offer is in their notes (see shared/orderDiscounts.ts).
  cartOffer: text("cart_offer"),
  shippingDiscount: numeric("shipping_discount"),
  bundleDiscount: numeric("bundle_discount"),
  // Whether cancelling it gave back the points she spent and the code's use (empty on an order cancelled before
  // that was done: bringing it back then takes nothing again).
  cancelSettled: boolean("cancel_settled"),
  // The browser's own mark for this order, so a try sent twice makes one order.
  clientRef: text("client_ref"),
  createdAt: timestamp("created_at").defaultNow(),
  deliveredAt: timestamp("delivered_at"),
}, (table) => ({
  userIdx: index("idx_orders_user_id").on(table.userId),
  clientRefIdx: uniqueIndex("idx_orders_client_ref").on(table.clientRef),
}));

/** Card payments on their way: what she is about to buy, kept until the money arrives, so her order is made even
 *  when she never comes back from the bank's page or the server restarts meanwhile (server/checkout.ts). */
export const pendingPayments = pgTable("pending_payments", {
  reference: text("reference").primaryKey(),
  data: jsonb("data").notNull(),
  orderId: integer("order_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const orderItems = pgTable("order_items", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").references(() => orders.id).notNull(),
  productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  quantity: integer("quantity").notNull(),
  price: numeric("price").notNull(),
  // The regular price when the piece was sold at its sale price (null at full price).
  originalPrice: numeric("original_price"),
  size: text("size"),
  color: text("color"),
}, (table) => ({
  orderIdx: index("idx_order_items_order_id").on(table.orderId),
  productIdx: index("idx_order_items_product_id").on(table.productId),
}));

export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, {
    fields: [products.categoryId],
    references: [categories.id],
  }),
  orderItems: many(orderItems),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
  items: many(orderItems),
}));

export const wishlist = pgTable("wishlist", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  color: text("color"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  userIdx: index("idx_wishlist_user_id").on(table.userId),
  productIdx: index("idx_wishlist_product_id").on(table.productId),
}));

export const cartItems = pgTable("cart_items", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  quantity: integer("quantity").notNull().default(1),
  size: text("size"),
  color: text("color"),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  userIdx: index("idx_cart_items_user_id").on(table.userId),
  productIdx: index("idx_cart_items_product_id").on(table.productId),
}));

export const reviews = pgTable("reviews", {
  id: serial("id").primaryKey(),
  productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  userId: integer("user_id").references(() => users.id),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  productIdx: index("idx_reviews_product_id").on(table.productId),
  userIdx: index("idx_reviews_user_id").on(table.userId),
}));

export const discountCodes = pgTable("discount_codes", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  discountPercent: integer("discount_percent").notNull(),
  maxUses: integer("max_uses"),
  maxUsesPerUser: integer("max_uses_per_user"),
  usedCount: integer("used_count").default(0),
  expiresAt: timestamp("expires_at"),
  isActive: boolean("is_active").default(true),
  categoryIds: integer("category_ids").array(),
  subcategoryIds: integer("subcategory_ids").array(),
  categoryExcludeIds: integer("category_exclude_ids").array(),
  subcategoryExcludeIds: integer("subcategory_exclude_ids").array(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));

export const wishlistRelations = relations(wishlist, ({ one }) => ({
  user: one(users),
  product: one(products),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  product: one(products),
  user: one(users),
}));

// Schemas
export const insertUserSchema = createInsertSchema(users).omit({ id: true, createdAt: true, lastLoginAt: true });
export const insertCategorySchema = createInsertSchema(categories).omit({ id: true });
export const insertSubcategorySchema = createInsertSchema(subcategories).omit({ id: true });
export const insertProductSchema = createInsertSchema(products).omit({ id: true, createdAt: true });
export const insertOrderSchema = createInsertSchema(orders).omit({ id: true, createdAt: true });
export const insertOrderItemSchema = createInsertSchema(orderItems).omit({ id: true });
export const insertWishlistSchema = createInsertSchema(wishlist).omit({ id: true, createdAt: true });
export const insertCartItemSchema = createInsertSchema(cartItems).omit({ id: true, updatedAt: true });
export type CartItemRow = typeof cartItems.$inferSelect;
export type InsertCartItem = z.infer<typeof insertCartItemSchema>;
export const insertReviewSchema = createInsertSchema(reviews).omit({ id: true, createdAt: true });
export const insertDiscountCodeSchema = createInsertSchema(discountCodes).omit({ id: true, createdAt: true, usedCount: true });

// Types
export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;

export type Category = typeof categories.$inferSelect;
export type InsertCategory = z.infer<typeof insertCategorySchema>;

export type Subcategory = typeof subcategories.$inferSelect;
export type InsertSubcategory = z.infer<typeof insertSubcategorySchema>;

export type Product = typeof products.$inferSelect;
export type InsertProduct = z.infer<typeof insertProductSchema>;

export type Order = typeof orders.$inferSelect;
export type InsertOrder = z.infer<typeof insertOrderSchema>;

export type OrderItem = typeof orderItems.$inferSelect;
export type InsertOrderItem = z.infer<typeof insertOrderItemSchema>;

export type Wishlist = typeof wishlist.$inferSelect;
export type InsertWishlist = z.infer<typeof insertWishlistSchema>;

export type Review = typeof reviews.$inferSelect;
export type InsertReview = z.infer<typeof insertReviewSchema>;

export type DiscountCode = typeof discountCodes.$inferSelect;
export type InsertDiscountCode = z.infer<typeof insertDiscountCodeSchema>;

export const siteSettings = pgTable("site_settings", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
});

export const insertSiteSettingSchema = createInsertSchema(siteSettings).omit({ id: true });
export type SiteSetting = typeof siteSettings.$inferSelect;
export type InsertSiteSetting = z.infer<typeof insertSiteSettingSchema>;

export const posOrders = pgTable("pos_orders", {
  id: serial("id").primaryKey(),
  totalAmount: numeric("total_amount").notNull(),
  subtotalAmount: numeric("subtotal_amount"),
  discountAmount: numeric("discount_amount"),
  paymentMethod: text("payment_method").notNull().default("cash"),
  items: jsonb("items").$type<{ productId: number; name: string; barcode: string | null; quantity: number; price: string; size?: string; color?: string }[]>().notNull(),
  note: text("note"),
  // Where the sale happened: "store" (customer in the shop) or "delivery" (sold through the
  // Instagram page or WhatsApp and sent to the customer, but rung up on the POS).
  saleChannel: text("sale_channel").notNull().default("store"),
  // Delivery sales only: where the order went. The zone uses the same ids as the website's
  // shipping zones, so these sales count in the reports' "orders by delivery region / by city".
  deliveryRegion: text("delivery_region"),
  deliveryCity: text("delivery_city"),
  // The customer's name, if the seller noted it (optional): invoices can be searched by it.
  deliveryCustomer: text("delivery_customer"),
  cashAmount: numeric("cash_amount"),
  cardAmount: numeric("card_amount"),
  exchangeHistory: jsonb("exchange_history").$type<Array<{
    exchangedAt: string;
    returnedItems: Array<{ productId: number; name?: string; quantity: number; size?: string; color?: string; price?: string }>;
    replacementItems?: Array<{ productId: number; name?: string; quantity: number; size?: string; color?: string; price?: string }>;
    override?: boolean;
    byRole?: string;
  }>>().default([]),
  // Who rang up the sale (admin or employee). Name is snapshotted so the
  // invoice keeps showing it even if the account is renamed or deleted.
  sellerId: integer("seller_id"),
  sellerName: text("seller_name"),
  sellerRole: text("seller_role"),
  // Plain returns (ترجيع, no replacement) processed against this invoice,
  // with who processed each one, so staff return activity can be reported.
  returnHistory: jsonb("return_history").$type<Array<{
    returnedAt: string;
    items: Array<{ productId: number; name?: string; quantity: number; size?: string; color?: string; price?: string }>;
    amount: string;
    byUserId?: number;
    byName?: string;
    byRole?: string;
  }>>().default([]),
  // Delivery orders only: a piece swapped directly on the invoice (the customer asked for
  // another size, colour or model before or after the courier went out). The invoice lines
  // themselves are changed, so there is no separate exchange invoice. Kept apart from
  // exchangeHistory, whose returned items are taken off this invoice in the reports.
  // What each one holds is in posSwap.ts.
  swapHistory: jsonb("swap_history").$type<SwapEvent[]>().default([]),
  // Set when everything on the invoice came back (a delivery nobody took, or a sale returned whole).
  // It stays in the list, marked, and counts in no figure (rules: shared/posReturn.ts).
  cancelledAt: timestamp("cancelled_at"),
  // Every time pieces of this invoice came back, with who took them in.
  pieceReturns: jsonb("piece_returns").$type<PieceReturn[]>().default([]),
  // Corrections the admin made on the invoice after the sale, with what it was before (rules: shared/posEdit.ts).
  editHistory: jsonb("edit_history").$type<InvoiceEdit[]>().default([]),
  // Offline POS: a unique id generated on the cashier's device for each sale so a
  // retried upload can never create a duplicate invoice (unique when set).
  clientRef: text("client_ref"),
  // True when the sale was rung up while the POS had no connection and uploaded later.
  offlineSale: boolean("offline_sale").default(false),
  // What the customer's paper says, only when it isn't the invoice's own number: another till had that one already
  // (invoiceNumber.ts), or the paper is from the days of OFF-PC1-0007.
  offlineNumber: text("offline_number"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Cash taken out of the till's drawer (rules: shared/withdrawals.ts). The cash count takes it off.
export const posWithdrawals = pgTable("pos_withdrawals", {
  id: serial("id").primaryKey(),
  amount: numeric("amount").notNull(),
  reason: text("reason"),
  // Who took it. The name is kept as it was, so it still says who when the account is renamed or deleted.
  byId: integer("by_id"),
  byName: text("by_name"),
  byRole: text("by_role"),
  // Written by mistake: it stays in the list and counts nowhere.
  cancelledAt: timestamp("cancelled_at"),
  cancelledBy: text("cancelled_by"),
  // The till's own mark for it, so one that is sent twice is written once.
  clientRef: text("client_ref").unique(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertPosOrderSchema = createInsertSchema(posOrders).omit({ id: true, createdAt: true });
export type PosOrder = typeof posOrders.$inferSelect;
export type InsertPosOrder = z.infer<typeof insertPosOrderSchema>;

export const exchangeRequests = pgTable("exchange_requests", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").references(() => orders.id).notNull(),
  userId: integer("user_id").references(() => users.id).notNull(),
  orderItemId: integer("order_item_id").references(() => orderItems.id, { onDelete: "cascade" }).notNull(),
  productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  reason: text("reason").notNull(),
  preferredSize: text("preferred_size"),
  preferredColor: text("preferred_color"),
  status: text("status").notNull().default("pending"), // pending | approved | denied
  adminNote: text("admin_note"),
  // The order that sends the other piece, once it was approved.
  newOrderId: integer("new_order_id"),
  createdAt: timestamp("created_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
}, (table) => ({
  orderIdx: index("idx_exchange_requests_order_id").on(table.orderId),
  userIdx: index("idx_exchange_requests_user_id").on(table.userId),
  orderItemIdx: index("idx_exchange_requests_order_item_id").on(table.orderItemId),
  productIdx: index("idx_exchange_requests_product_id").on(table.productId),
}));

export const insertExchangeRequestSchema = createInsertSchema(exchangeRequests).omit({
  id: true, createdAt: true, resolvedAt: true, status: true, adminNote: true, userId: true, newOrderId: true,
});
export type ExchangeRequest = typeof exchangeRequests.$inferSelect;
export type InsertExchangeRequest = z.infer<typeof insertExchangeRequestSchema>;

export const productEvents = pgTable("product_events", {
  id: serial("id").primaryKey(),
  productId: integer("product_id").notNull(),
  eventType: text("event_type").notNull(), // 'view' | 'cart_add'
  sessionId: text("session_id"),
  userId: integer("user_id"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  productIdx: index("idx_product_events_product_id").on(table.productId),
  createdAtIdx: index("idx_product_events_created_at").on(table.createdAt),
}));

export type ProductEvent = typeof productEvents.$inferSelect;
export type InsertProductEvent = typeof productEvents.$inferInsert;

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  type: text("type").notNull(), // "exchange_approved" | "exchange_denied"
  message: text("message").notNull(),
  messageAr: text("message_ar").notNull(),
  link: text("link").notNull().default("/profile"),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  userIdx: index("idx_notifications_user_id").on(table.userId),
}));

export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = typeof notifications.$inferInsert;

// ── Product Groups (for staging products together for AI autofill) ──────────
export const productGroups = pgTable("product_groups", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  productIds: integer("product_ids").array().notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});
export type ProductGroup = typeof productGroups.$inferSelect;
export type InsertProductGroup = typeof productGroups.$inferInsert;

// API Contracts
export type LoginRequest = z.infer<typeof insertUserSchema>;
export type RegisterRequest = z.infer<typeof insertUserSchema>;
export type CreateProductRequest = InsertProduct;
export type UpdateProductRequest = Partial<InsertProduct>;
export type CreateOrderRequest = InsertOrder & { items: Omit<InsertOrderItem, 'orderId'>[] };
export type UpdateOrderRequest = Partial<InsertOrder>;

export type AuthResponse = Omit<User, "password">;
