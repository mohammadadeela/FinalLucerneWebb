// ── Where Lucy's facts are read from ─────────────────────────────────────────
// The assistant itself never talks to the database: it is handed a LucyData, and this
// file is the real one, backed by the shop's storage. (The tests hand it a made-up shop.)
//
// The catalogue and the settings are kept in memory and refreshed in the background,
// so a customer's message never waits for the database to list every product.
// A customer's own things (orders, cart, points) are always read fresh, and only ever
// for the account that is signed in on that request.

import { storage } from "../storage";
import { setCustomColorNames } from "../../client/src/lib/colorFamilies";
import { buildIndex, type CatalogIndex } from "./catalog";

export interface CartLine { productId: number; quantity: number; size?: string | null; color?: string | null }

export interface ShopSnapshot {
  at: number;
  index: CatalogIndex;
  /** Every site setting. Only knowledge.ts decides which of them Lucy may read. */
  settings: Record<string, string>;
  subcategories: any[];
}

export interface LucyData {
  shop(): Promise<ShopSnapshot>;
  /** One product read fresh from the database, for checking stock before an action. */
  product(id: number): Promise<any | undefined>;
  orders(userId: number): Promise<any[]>;
  exchangeRequests(userId: number): Promise<any[]>;
  loyalty(userId: number): Promise<{ points: number; credit: number }>;
  cart(userId: number): Promise<CartLine[]>;
  wishlist(userId: number): Promise<number[]>;
}

const FRESH_MS = 45_000; // younger than this: used as it is
const USABLE_MS = 10 * 60_000; // older than this: not used, the customer waits for a new one

let snapshot: ShopSnapshot | null = null;
let loading: Promise<ShopSnapshot> | null = null;

async function load(): Promise<ShopSnapshot> {
  const [products, categories, subcategories, settingRows, sales] = await Promise.all([
    storage.getProducts(),
    storage.getCategories(),
    storage.getSubcategories(),
    storage.getSiteSettings(),
    storage.getSalesSnapshot(45).catch(() => ({}) as Record<number, { all: number; recent: number }>),
  ]);
  const settings: Record<string, string> = {};
  for (const row of settingRows as any[]) settings[row.key] = String(row.value ?? "");
  try {
    setCustomColorNames(settings.color_names ? JSON.parse(settings.color_names) : {});
  } catch {
    /* a broken value just means no custom colour names */
  }
  const index = buildIndex(products as any[], categories as any[], subcategories as any[], { newDays: Number(settings.new_arrivals_days) || 0, sales });
  snapshot = { at: Date.now(), index, settings, subcategories: subcategories as any[] };
  return snapshot;
}

function refresh(): Promise<ShopSnapshot> {
  if (!loading) {
    loading = load().finally(() => {
      loading = null;
    });
  }
  return loading;
}

async function shop(): Promise<ShopSnapshot> {
  if (!snapshot) return refresh();
  const age = Date.now() - snapshot.at;
  if (age > USABLE_MS) return refresh().catch(() => snapshot!);
  if (age > FRESH_MS) refresh().catch((err) => console.error("[lucy] catalogue refresh failed:", err?.message || err));
  return snapshot;
}

/** Reads the catalogue ahead of the first customer, so the first message is as quick as the rest. */
export function warmLucy(): void {
  refresh().catch(() => {});
}

export const shopData: LucyData = {
  shop,
  product: (id) => storage.getProduct(id),
  orders: (userId) => storage.getUserOrders(userId),
  exchangeRequests: (userId) => storage.getUserExchangeRequests(userId),
  loyalty: async (userId) => {
    const row = await storage.getUserLoyalty(userId);
    return { points: Number(row.points) || 0, credit: Number(row.credit) || 0 };
  },
  cart: async (userId) => (await storage.getCartItems(userId)).map((row: any) => ({ productId: row.productId, quantity: row.quantity, size: row.size, color: row.color })),
  wishlist: async (userId) => (await storage.getWishlist(userId)).map((row: any) => Number(row.productId)),
};
