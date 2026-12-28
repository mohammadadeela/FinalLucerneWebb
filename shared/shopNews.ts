/* What the shop is made of, part by part, and when each part last changed. An open page brings again what it shows only
   when something it is made of has changed (server/shopNews.ts says it, client/src/lib/freshPages.ts listens). */

export const SHOP_PARTS = [
  "products", "categories", "settings", "reviews",
  "orders", "invoices", "withdrawals", "exchanges", "discounts", "people", "notices", "activity", "visits", "other",
] as const;
export type ShopPart = (typeof SHOP_PARTS)[number];

/** What everybody hears about: what the shop itself shows. The rest is for the staff. */
export const PUBLIC_PARTS: readonly ShopPart[] = ["products", "categories", "settings", "reviews"];

/** `now`: the server's clock; `at`: when each part last changed, by the same clock. */
export interface ShopNews {
  now: number;
  at: Partial<Record<ShopPart, number>>;
}

export const NEWS_PATH = "/api/shop-news";
export const STAFF_NEWS_PATH = "/api/admin/shop-news";
/** On the answer to a request that changed something: the news, so whoever changed it needn't ask. */
export const NEWS_HEADER = "X-Shop-News";

/* What each answer of the server is made of. The first line that fits counts; what fits none is made of everything. */
const MADE_OF: [RegExp, readonly ShopPart[]][] = [
  // Asked every minute as it is (use-auth.ts), and nothing on a page is made of it alone.
  [/^\/api\/auth\//, []],
  [/^\/api\/site-settings/, ["settings"]],
  [/^\/api\/(sub)?categories/, ["categories"]],
  [/^\/api\/products\/(best-sellers|most-ordered)/, ["products", "categories", "orders", "invoices"]],
  [/^(\/api\/products|pos-customer-showcase|\/api\/cart|\/api\/wishlist)/, ["products", "categories"]],
  [/^\/api\/reviews/, ["reviews"]],
  [/^\/api\/pos\/orders/, ["invoices", "settings"]],
  [/^\/api\/pos\/withdrawals/, ["withdrawals"]],
  [/^\/api\/orders/, ["orders", "products"]],
  [/^\/api\/(admin\/)?exchange-requests/, ["exchanges", "orders", "products"]],
  [/^\/api\/notifications/, ["notices"]],
  [/^\/api\/loyalty/, ["people", "orders"]],
  [/^\/api\/admin\/audit/, ["activity"]],
  [/^\/api\/admin\/visitors/, ["visits"]],
  [/^\/api\/admin\/capital/, ["products", "categories"]],
  [/^\/api\/admin\/(pos-profit|analytics|category-report|products)/, ["products", "categories", "orders", "invoices", "exchanges"]],
  [/^\/api\/admin\/discount-codes/, ["discounts", "orders"]],
  [/^\/api\/admin\/(users|customers|staff)/, ["people", "orders", "invoices"]],
  // The library of made pictures and the files of the storage: they are no part of the shop until they are on a product.
  [/^\/api\/admin\/(ai-|r2)/, []],
];
/** (Every visit and everything the staff do is a line of its own: no page is brought again for those but theirs.) */
const EVERYTHING: readonly ShopPart[] = SHOP_PARTS.filter((part) => part !== "visits" && part !== "activity");

/** What the answer to this question is made of. `key` begins with the address that is asked. */
export function partsOf(key: readonly unknown[]): readonly ShopPart[] {
  const address = String(key[0] ?? "");
  return MADE_OF.find(([fits]) => fits.test(address))?.[1] ?? EVERYTHING;
}
