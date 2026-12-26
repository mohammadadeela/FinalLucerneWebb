/* The addresses the shop has. The app draws them (client/src/App.tsx); the server answers every other
   address with a real "not found" (404), so that Google never lists one, or sends an old address to the
   page it is about. script/test-site-paths.ts checks that this list and the app's are the same. */

export const SITE_PATHS = [
  "/", "/shop", "/dresses", "/shoes", "/clothes", "/sales", "/product/:id", "/cart", "/checkout", "/checkout/success",
  "/order-confirmation/:id", "/auth", "/copy-code", "/profile", "/wishlist", "/our-location", "/faq",
  "/shipping-returns", "/contact", "/admin", "/privacy-policy", "/terms-of-service", "/admin/products",
  "/admin/orders", "/admin/users", "/admin/site-content", "/admin/pos", "/admin/pos-customer", "/admin/database",
  "/admin/discount-codes", "/admin/categories", "/admin/analytics", "/admin/visitors", "/admin/withdrawals", "/admin/reports/categories/:id",
  "/admin/reports/categories", "/admin/exchanges", "/admin/bulk-upload", "/category/:slug",
];

const PATTERNS = SITE_PATHS.map((path) => new RegExp(`^${path.replace(/:[a-z]+/g, "[^/]+")}/?$`, "i"));
export const isSitePath = (path: string): boolean => PATTERNS.some((pattern) => pattern.test(path));

/** Addresses people and old links use for a page that has another one here. */
const MOVED: Record<string, string[]> = {
  "/": ["home", "index", "main", "ar", "en", "welcome"],
  "/dresses": ["dress"],
  "/shoes": ["shoe"],
  "/clothes": ["clothing"],
  "/shop": ["products", "product", "store", "all", "all-products", "collection", "collections", "category", "categories", "women", "new", "new-in", "new-arrivals", "best-sellers", "search"],
  "/sales": ["sale", "offers", "offer", "discounts", "deals"],
  "/auth": ["login", "log-in", "signin", "sign-in", "register", "signup", "sign-up", "account/login", "forgot-password"],
  "/profile": ["account", "my-account", "orders", "my-orders", "track-order", "tracking"],
  "/wishlist": ["favorites", "favourites", "wish-list"],
  "/cart": ["bag", "basket", "shopping-cart"],
  "/contact": ["contact-us", "contactus", "support", "help"],
  "/our-location": ["location", "locations", "about", "about-us", "find-us", "map"],
  "/faq": ["faqs", "questions"],
  "/shipping-returns": ["shipping", "delivery", "returns", "return-policy", "refund-policy", "exchange", "shipping-policy"],
  "/privacy-policy": ["privacy"],
  "/terms-of-service": ["terms", "terms-and-conditions", "terms-of-use"],
};
const movedPaths = new Map(Object.entries(MOVED).flatMap(([to, from]) => from.map((path) => [path, to] as const)));

/** Categories with a short address of their own (see DynamicCategoryPage's siblings in App.tsx). */
const OWN_PAGE: Record<string, string> = { dresses: "/dresses", shoes: "/shoes", clothes: "/clothes" };

/** Where an address that isn't one of the shop's leads: a page with another name, or a category by its name ("/abayas"). */
export function movedTo(path: string, categories: readonly { slug?: string | null; name?: string | null }[]): string | null {
  let asked = path;
  try { asked = decodeURIComponent(path); } catch { /* written as it came */ }
  asked = asked.replace(/^\/+|\/+$/g, "").toLowerCase();
  if (!asked) return null;
  // "/index.html" is the home page and "/shop.html" the shop.
  const file = /^(.+)\.(?:html?|php)$/.exec(asked)?.[1];
  if (file && SITE_PATHS.includes(`/${file}`)) return `/${file}`;
  asked = file ?? asked;
  const page = movedPaths.get(asked);
  if (page) return page;
  const wanted = asked.replace(/^(category|categories|shop|collections?)\//, "").replace(/[\s_]+/g, "-");
  const found = categories.find((c) => [c.slug, c.name].some((name) => String(name ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-") === wanted));
  const to = found?.slug ? OWN_PAGE[found.slug] ?? `/category/${encodeURIComponent(found.slug)}` : null;
  return to && to.toLowerCase() !== `/${asked}` ? to : null;
}
