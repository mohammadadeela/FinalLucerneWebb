// ── What search engines and AI assistants read ───────────────────────────────
// The shop is a single-page app: without this file every address answers with the
// same empty page, and anything that does not run JavaScript (ChatGPT, Perplexity,
// Claude, Gemini's fetcher, WhatsApp/Facebook previews, and Google's first pass)
// sees no products, no prices, no address.
//
// For every public address this file fills the page, before it is sent, with:
//   1. its own title, description, canonical address and share tags
//   2. structured data (schema.org): the shop, the product, the list, the FAQ
//   3. a plain-HTML copy of what the page shows (names, prices, links, shop facts)
//      placed inside #root. The app replaces it the moment it starts, and it is
//      hidden for browsers that run JavaScript, so shoppers never see it.
// It also writes /sitemap.xml, /robots.txt, /llms.txt and /llms-full.txt.
//
// Everything is read from the live catalogue and the admin's own settings, so a
// new product, a new price or a changed delivery fee shows up here by itself.

import { storage } from "./storage";
import { isSitePath, movedTo } from "@shared/sitePaths";
import { setCustomColorNames, translateColorName } from "../client/src/lib/colorFamilies";
import { colorIndex, productHref } from "../client/src/lib/colorLink";
import { SHARE_SIZE, shareImageUrl } from "./mediaProtect";
import { defaultSettings } from "@shared/defaultSettings";
import { isInteriorZone, readCartOfferSettings } from "@shared/cartOffers";
import { exchangeWindowDays, exchangeWindowLabel } from "@shared/exchangePolicy";
import { shippingZones, type Zone } from "./chatbot/knowledge";

export const SITE_URL = "https://lucerne-boutique.com";
export const SITE_NAME = "Lucerne Boutique";
export const SITE_NAME_AR = "لوسيرن بوتيك";

const CITY_AR = "رام الله";
const CITY_EN = "Ramallah";
const COUNTRY_AR = "فلسطين";
const COUNTRY_EN = "Palestine";
const CURRENCY = "ILS";
const STORE_LAT = 31.9064286;
const STORE_LNG = 35.2068265;
const MAPS_URL = "https://maps.app.goo.gl/zW7CNWPR2Y79BAPX6";
const INSTAGRAM_URL = "https://www.instagram.com/lucerne.boutique/";
const FACEBOOK_URL = "https://www.facebook.com/Lucerne.Boutique";
const FOUNDED = "2022";
const DEFAULT_IMAGE = `${SITE_URL}/android-chrome-512x512.png`;
const ORG_ID = `${SITE_URL}/#store`;
const WEBSITE_ID = `${SITE_URL}/#website`;

/** Categories that have their own short address in the app (see Navbar DEDICATED_ROUTES). */
const DEDICATED_ROUTES: Record<string, string> = { dresses: "/dresses", shoes: "/shoes", clothes: "/clothes" };

/** Pages that must never be listed in search results. */
const PRIVATE_PATHS = /^\/(admin|cart|checkout|profile|auth|wishlist|copy-code|order-confirmation)(\/|$)/;

const LIST_LIMIT = 120;

// ── Small helpers ────────────────────────────────────────────────────────────

function escapeHtml(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function escapeXml(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeJsonForScriptTag(json: string): string {
  // Prevent a literal "</script>" inside JSON-LD content from closing the script tag early.
  return json.replace(/</g, "\\u003c");
}

const tidy = (text: unknown, max = 600): string =>
  String(text ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function cut(text: string, max: number): string {
  const clean = tidy(text, 2000);
  if (clean.length <= max) return clean;
  const short = clean.slice(0, max - 1);
  const lastSpace = short.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? short.slice(0, lastSpace) : short).trim()}…`;
}

const money = (value: number): string => `₪${Number.isInteger(value) ? value : value.toFixed(2)}`;

// ── The live data every page is built from ───────────────────────────────────

export interface SeoContext {
  settings: Record<string, string>;
  categories: any[];
  subcategories: any[];
  products: any[];
}

const CONTEXT_TTL_MS = 2 * 60 * 1000;
let cached: { at: number; ctx: SeoContext } | null = null;
let loading: Promise<SeoContext> | null = null;

/** Catalogue + settings, kept for two minutes so crawlers never add load to the database. */
export async function loadSeoContext(): Promise<SeoContext> {
  if (cached && Date.now() - cached.at < CONTEXT_TTL_MS) return cached.ctx;
  if (!loading) {
    loading = (async () => {
      const [rows, categories, subcategories, products] = await Promise.all([
        storage.getSiteSettings(),
        storage.getCategories(),
        storage.getSubcategories(),
        storage.getProducts(),
      ]);
      const settings: Record<string, string> = {};
      for (const row of rows as any[]) if (row?.key) settings[row.key] = String(row.value ?? "");
      // The shop's own colour names: a colour's link may be made of one (colorLink.ts).
      try { setCustomColorNames(settings.color_names ? JSON.parse(settings.color_names) : {}); } catch { /* the built-in names */ }
      const ctx: SeoContext = { settings, categories, subcategories: subcategories.filter((s: any) => s.isActive !== false), products };
      cached = { at: Date.now(), ctx };
      return ctx;
    })().finally(() => { loading = null; });
  }
  try {
    return await loading;
  } catch (err) {
    if (cached) return cached.ctx; // a database hiccup: keep answering from the last good copy
    throw err;
  }
}

// ── Reading the catalogue ────────────────────────────────────────────────────

function setting(ctx: SeoContext, key: string): string {
  const own = ctx.settings[key];
  return tidy(own != null && own !== "" ? own : defaultSettings[key] ?? "", 1500);
}
function settingLines(ctx: SeoContext, key: string): string[] {
  const own = ctx.settings[key];
  const raw = own != null && own !== "" ? own : defaultSettings[key] ?? "";
  return String(raw).split("\n").map((line) => tidy(line, 400)).filter(Boolean);
}
function settingOn(ctx: SeoContext, key: string, fallback = true): boolean {
  const value = ctx.settings[key] ?? defaultSettings[key];
  return value == null || value === "" ? fallback : value !== "false";
}

interface Names { ar: string; en: string }

/** A product's two names. `name` is what the admin typed (Arabic), `nameEn` its English one. */
function productNames(p: any): Names {
  const ar = tidy(p.name, 160);
  const en = tidy(p.nameEn, 160);
  return { ar, en: en && en !== ar ? en : "" };
}
function categoryNames(c: any): Names {
  const en = tidy(c?.name, 80);
  const ar = tidy(c?.nameAr, 80) || en;
  return { ar, en: en && en !== ar ? en : "" };
}
const joinNames = (n: Names, sep = " | "): string => (n.en ? `${n.ar}${sep}${n.en}` : n.ar);

function priceOf(p: any): { price: number; was: number | null } {
  const full = Number(p.price) || 0;
  const sale = Number(p.discountPrice) || 0;
  return sale > 0 && sale < full ? { price: sale, was: full } : { price: full, was: null };
}
const inStock = (p: any): boolean => Number(p.stockQuantity) > 0;

function categoryPath(c: any): string {
  return DEDICATED_ROUTES[c.slug] ?? `/category/${c.slug}`;
}
function subcategoryPath(ctx: SeoContext, s: any): string | null {
  const parent = ctx.categories.find((c) => c.id === s.categoryId);
  return parent ? `${categoryPath(parent)}?sub=${s.id}` : null;
}

function productsOfCategory(ctx: SeoContext, categoryId: number): any[] {
  const subIds = new Set(ctx.subcategories.filter((s) => s.categoryId === categoryId).map((s) => Number(s.id)));
  return ctx.products.filter((p) => {
    if (p.categoryId === categoryId) return true;
    if (p.subcategoryId != null && subIds.has(Number(p.subcategoryId))) return true;
    return Array.isArray(p.subcategoryIds) && p.subcategoryIds.some((id: any) => subIds.has(Number(id)));
  });
}
function productsOfSubcategory(ctx: SeoContext, subId: number): any[] {
  return ctx.products.filter((p) =>
    Number(p.subcategoryId) === subId || (Array.isArray(p.subcategoryIds) && p.subcategoryIds.map(Number).includes(subId)));
}

function priceRange(list: any[]): { min: number; max: number } | null {
  const prices = list.map((p) => priceOf(p).price).filter((n) => n > 0);
  return prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null;
}

function productColors(p: any): string[] {
  const fromVariants = Array.isArray(p.colorVariants) ? p.colorVariants.map((v: any) => tidy(v?.name, 40)) : [];
  const plain = Array.isArray(p.colors) ? p.colors.map((c: any) => tidy(c, 40)) : [];
  return Array.from(new Set([...fromVariants, ...plain].filter(Boolean))).slice(0, 12);
}
function productSizes(p: any): string[] {
  const stock: Record<string, number> = {};
  const add = (inv: any) => {
    if (inv && typeof inv === "object") for (const [size, qty] of Object.entries(inv)) stock[size] = (stock[size] || 0) + (Number(qty) || 0);
  };
  add(p.sizeInventory);
  if (Array.isArray(p.colorVariants)) for (const v of p.colorVariants) add(v?.sizeInventory);
  const available = Object.keys(stock).filter((size) => stock[size] > 0);
  const all: string[] = available.length ? available : Array.isArray(p.sizes) ? p.sizes.map((size: unknown) => String(size)) : [];
  return Array.from(new Set(all.map((size) => tidy(size, 12)).filter(Boolean))).slice(0, 20);
}
function productImages(p: any): string[] {
  const list = [p.mainImage, ...(Array.isArray(p.images) ? p.images : [])].filter((u) => typeof u === "string" && u && !/\.(mp4|mov|webm)(\?|$)/i.test(u));
  return Array.from(new Set(list)).slice(0, 5);
}

// ── Shop facts, in both languages ────────────────────────────────────────────

interface ShopFacts {
  addressAr: string; addressEn: string;
  hoursAr: string; hoursEn: string;
  phone: string; phoneDigits: string;
  zones: Zone[];
  freeDeliveryOver: number | null; interiorDiscount: number;
  cardOn: boolean; pickupOn: boolean;
  exchangeOn: boolean; exchangeAr: string; exchangeEn: string;
  range: { min: number; max: number } | null;
}

function shopFacts(ctx: SeoContext): ShopFacts {
  const offers = readCartOfferSettings(ctx.settings);
  const phone = setting(ctx, "location_phone") || setting(ctx, "contact_phone");
  const cardOn = settingOn(ctx, "card_payment_enabled");
  const days = exchangeWindowDays(ctx.settings.exchange_window_days ?? defaultSettings.exchange_window_days);
  return {
    addressAr: setting(ctx, "location_address_ar") || setting(ctx, "contact_address_ar"),
    addressEn: setting(ctx, "location_address_en") || setting(ctx, "contact_address_en"),
    hoursAr: setting(ctx, "location_hours_ar") || setting(ctx, "contact_hours_ar"),
    hoursEn: setting(ctx, "location_hours_en") || setting(ctx, "contact_hours_en"),
    phone,
    phoneDigits: (setting(ctx, "contact_phone") || phone).replace(/\D/g, ""),
    zones: shippingZones(ctx.settings),
    freeDeliveryOver: offers.deliveryOn ? offers.deliveryOver : null,
    interiorDiscount: offers.interiorDiscount,
    cardOn,
    pickupOn: settingOn(ctx, "online_pickup_enabled") && cardOn,
    exchangeOn: settingOn(ctx, "exchanges_enabled"),
    exchangeAr: exchangeWindowLabel(days, "ar"),
    exchangeEn: exchangeWindowLabel(days, "en"),
    range: priceRange(ctx.products),
  };
}

/** "a، b وc" / "a, b and c" */
function listAr(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join("، ")} و${items[items.length - 1]}`;
}
function listEn(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
const zonesAr = (zones: Zone[]): string => listAr(zones.map((z) => z.nameAr));
const zonesEn = (zones: Zone[]): string => listEn(zones.map((z) => z.nameEn));
const rangeAr = (r: { min: number; max: number }): string => (r.min === r.max ? `بسعر ${money(r.min)}` : `بأسعار من ${money(r.min)} إلى ${money(r.max)}`);
const rangeEn = (r: { min: number; max: number }): string => (r.min === r.max ? `at ${money(r.min)}` : `from ${money(r.min)} to ${money(r.max)}`);
const rangeShort = (r: { min: number; max: number }): string => (r.min === r.max ? money(r.min) : `${money(r.min)} to ${money(r.max)}`);

function deliveryLines(f: ShopFacts): { ar: string[]; en: string[] } {
  const ar: string[] = [];
  const en: string[] = [];
  if (f.zones.length) {
    ar.push(`أسعار التوصيل: ${f.zones.map((z) => `${z.nameAr} ${money(z.price)}`).join("، ")}.`);
    en.push(`Delivery prices: ${f.zones.map((z) => `${z.nameEn} ${money(z.price)}`).join(", ")}.`);
  }
  if (f.freeDeliveryOver != null) {
    const free = f.zones.filter((z) => !isInteriorZone(z.id));
    const interior = f.zones.filter((z) => isInteriorZone(z.id));
    if (free.length) {
      ar.push(`توصيل مجاني للطلبات فوق ${money(f.freeDeliveryOver)} إلى ${free.map((z) => z.nameAr).join(" و")}${interior.length && f.interiorDiscount > 0 ? `، وخصم ${money(f.interiorDiscount)} على توصيل ${interior.map((z) => z.nameAr).join(" و")}` : ""}.`);
      en.push(`Free delivery on orders over ${money(f.freeDeliveryOver)} to ${free.map((z) => z.nameEn).join(" and ")}${interior.length && f.interiorDiscount > 0 ? `, and ${money(f.interiorDiscount)} off delivery to ${interior.map((z) => z.nameEn).join(" and ")}` : ""}.`);
    }
  }
  ar.push(`الدفع: عند الاستلام${f.cardOn ? " أو بالبطاقة أونلاين" : ""}.`);
  en.push(`Payment: cash on delivery${f.cardOn ? " or by card online" : ""}.`);
  if (f.pickupOn) {
    ar.push(`يمكن استلام الطلب من المتجر في ${CITY_AR} مجاناً.`);
    en.push(`Orders can be collected from the store in ${CITY_EN} for free.`);
  }
  return { ar, en };
}

function aboutText(ctx: SeoContext, f: ShopFacts): { ar: string; en: string } {
  const cats = ctx.categories.filter((c) => productsOfCategory(ctx, c.id).length > 0).map(categoryNames);
  const catsAr = listAr(cats.map((c) => c.ar));
  const catsEn = listEn(cats.map((c) => (c.en || c.ar).toLowerCase()));
  const from = f.range ? money(f.range.min) : "";
  return {
    ar: `${SITE_NAME_AR} (${SITE_NAME}) متجر أزياء وأحذية نسائية في ${CITY_AR}، ${COUNTRY_AR}، ومتجر إلكتروني فلسطيني للتسوق أونلاين منذ ${FOUNDED}. ` +
      `${catsAr ? `نوفّر ${catsAr}` : "نوفّر أحذية وفساتين وملابس نسائية"}${from ? ` بأسعار تبدأ من ${from}` : ""}. ` +
      `${f.zones.length ? `التوصيل إلى ${zonesAr(f.zones)}، ` : ""}والدفع عند الاستلام${f.cardOn ? " أو بالبطاقة" : ""}.`,
    en: `${SITE_NAME} (${SITE_NAME_AR}) is a women's fashion and shoe store in ${CITY_EN}, ${COUNTRY_EN}, and a Palestinian online store since ${FOUNDED}. ` +
      `${catsEn ? `We sell ${catsEn}` : "We sell women's shoes, dresses and clothes"}${from ? ` from ${from}` : ""}. ` +
      `${f.zones.length ? `Delivery to ${zonesEn(f.zones)}; ` : ""}pay cash on delivery${f.cardOn ? " or by card" : ""}.`,
  };
}

/** Opening hours as schema.org wants them, only when the admin's text is the usual "Saturday - Thursday 10-8". */
function openingSpec(f: ShopFacts): any[] | undefined {
  const m = f.hoursEn.match(/^Saturday\s*-\s*Thursday:?\s*(\d{1,2}):(\d{2})\s*AM\s*-\s*(\d{1,2}):(\d{2})\s*PM$/i);
  if (!m) return undefined;
  const pad = (n: number) => String(n).padStart(2, "0");
  const closeHour = Number(m[3]) % 12 + 12;
  return [{
    "@type": "OpeningHoursSpecification",
    dayOfWeek: ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"],
    opens: `${pad(Number(m[1]))}:${m[2]}`,
    closes: `${pad(closeHour)}:${m[4]}`,
  }];
}

function storeSchema(ctx: SeoContext, f: ShopFacts): Record<string, any> {
  const about = aboutText(ctx, f);
  const schema: Record<string, any> = {
    "@type": ["ClothingStore", "ShoeStore"],
    "@id": ORG_ID,
    name: SITE_NAME,
    alternateName: [SITE_NAME_AR, "Lucerne", "لوسيرن"],
    description: about.ar,
    url: SITE_URL,
    logo: DEFAULT_IMAGE,
    image: DEFAULT_IMAGE,
    foundingDate: FOUNDED,
    currenciesAccepted: CURRENCY,
    paymentAccepted: f.cardOn ? "Cash, Credit Card" : "Cash",
    address: {
      "@type": "PostalAddress",
      streetAddress: f.addressAr || f.addressEn,
      addressLocality: CITY_EN,
      addressCountry: "PS",
    },
    geo: { "@type": "GeoCoordinates", latitude: STORE_LAT, longitude: STORE_LNG },
    hasMap: MAPS_URL,
    areaServed: f.zones.map((z) => ({ "@type": "Place", name: z.nameEn, alternateName: z.nameAr })),
    knowsLanguage: ["ar", "en"],
    sameAs: [INSTAGRAM_URL, FACEBOOK_URL],
  };
  if (f.phoneDigits) {
    schema.telephone = `+${f.phoneDigits}`;
    schema.contactPoint = { "@type": "ContactPoint", telephone: `+${f.phoneDigits}`, contactType: "customer service", availableLanguage: ["Arabic", "English"] };
  }
  if (f.range) schema.priceRange = `${money(f.range.min)} - ${money(f.range.max)}`;
  const hours = openingSpec(f);
  if (hours) schema.openingHoursSpecification = hours;
  return schema;
}

function websiteSchema(): Record<string, any> {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE_NAME,
    alternateName: SITE_NAME_AR,
    url: SITE_URL,
    inLanguage: ["ar", "en"],
    publisher: { "@id": ORG_ID },
  };
}

function breadcrumbSchema(trail: { name: string; path: string }[]): Record<string, any> {
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map((step, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: step.name,
      item: `${SITE_URL}${step.path === "/" ? "" : step.path}`,
    })),
  };
}

function itemListSchema(list: any[]): Record<string, any> {
  return {
    "@type": "ItemList",
    numberOfItems: list.length,
    itemListElement: list.slice(0, 60).map((p, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: `${SITE_URL}/product/${p.id}`,
      name: joinNames(productNames(p)),
    })),
  };
}

// ── The plain-HTML copy of each page ─────────────────────────────────────────

const link = (path: string, text: string): string => `<a href="${escapeHtml(path)}">${escapeHtml(text)}</a>`;

function productLine(p: any): string {
  const { price, was } = priceOf(p);
  const state = inStock(p) ? "" : " — نفدت الكمية (Sold out)";
  return `<li>${link(`/product/${p.id}`, joinNames(productNames(p), " — "))} — ${money(price)}${was ? ` <s>${money(was)}</s>` : ""}${state}</li>`;
}

function productListHtml(list: any[], total = list.length): string {
  if (!list.length) return "";
  const shown = list.slice(0, LIST_LIMIT);
  const more = total > shown.length ? `<p>+${total - shown.length} منتج آخر — ${link("/shop", "كل المنتجات | All products")}</p>` : "";
  return `<ul>${shown.map(productLine).join("")}</ul>${more}`;
}

function categoriesHtml(ctx: SeoContext): string {
  const items = ctx.categories.map((c) => {
    const count = productsOfCategory(ctx, c.id).length;
    if (!count) return "";
    const subs = ctx.subcategories
      .filter((s) => s.categoryId === c.id && productsOfSubcategory(ctx, Number(s.id)).length > 0)
      .map((s) => `<li>${link(subcategoryPath(ctx, s) || categoryPath(c), joinNames(categoryNames(s)))}</li>`)
      .join("");
    return `<li>${link(categoryPath(c), joinNames(categoryNames(c)))} (${count})${subs ? `<ul>${subs}</ul>` : ""}</li>`;
  }).join("");
  return items ? `<nav><h2>الأقسام | Categories</h2><ul>${items}</ul></nav>` : "";
}

function deliveryHtml(f: ShopFacts): string {
  const lines = deliveryLines(f);
  return `<section><h2>التوصيل والدفع | Delivery and payment</h2>` +
    `<ul lang="ar" dir="rtl">${lines.ar.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>` +
    `<ul lang="en" dir="ltr">${lines.en.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>` +
    `<p>${link("/shipping-returns", "الشحن والتبديل | Shipping and exchange")}</p></section>`;
}

function storeHtml(f: ShopFacts): string {
  const rows: string[] = [];
  if (f.addressAr) rows.push(`<li lang="ar" dir="rtl">العنوان: ${escapeHtml(f.addressAr)}، ${COUNTRY_AR}</li>`);
  if (f.addressEn) rows.push(`<li lang="en" dir="ltr">Address: ${escapeHtml(f.addressEn)}, ${COUNTRY_EN}</li>`);
  if (f.hoursAr) rows.push(`<li lang="ar" dir="rtl">ساعات العمل: ${escapeHtml(f.hoursAr)}</li>`);
  if (f.hoursEn) rows.push(`<li lang="en" dir="ltr">Opening hours: ${escapeHtml(f.hoursEn)}</li>`);
  if (f.phoneDigits) rows.push(`<li>هاتف / واتساب | Phone / WhatsApp: <a href="tel:+${f.phoneDigits}" dir="ltr">+${f.phoneDigits}</a> — <a href="https://wa.me/${f.phoneDigits}">WhatsApp</a></li>`);
  rows.push(`<li><a href="${MAPS_URL}">خرائط جوجل | Google Maps</a> — <a href="${INSTAGRAM_URL}">Instagram</a> — <a href="${FACEBOOK_URL}">Facebook</a></li>`);
  return `<section><h2>زوري المتجر | Visit the store</h2><ul>${rows.join("")}</ul></section>`;
}

function footerHtml(): string {
  const pages: [string, string][] = [
    ["/", "الرئيسية | Home"],
    ["/shop", "كل المنتجات | All products"],
    ["/sales", "تخفيضات | Sale"],
    ["/faq", "الأسئلة الشائعة | FAQ"],
    ["/shipping-returns", "الشحن والتبديل | Shipping and exchange"],
    ["/contact", "اتصلي بنا | Contact"],
    ["/our-location", "موقعنا | Our location"],
  ];
  return `<footer><p>${pages.map(([path, text]) => link(path, text)).join(" · ")}</p><p>${SITE_NAME} — ${SITE_NAME_AR} — ${CITY_AR}، ${COUNTRY_AR} | ${CITY_EN}, ${COUNTRY_EN}</p></footer>`;
}

const wrap = (inner: string): string => `<div id="seo-snapshot">${inner}${footerHtml()}</div>`;

// ── One page ─────────────────────────────────────────────────────────────────

export interface PageMeta {
  title: string;
  description: string;
  image?: string;
  url: string;
  /** The page's one address for search engines, when `url` is one of several to the same page (a product's colour). */
  canonical?: string;
  type?: "website" | "product" | "article";
  /** schema.org objects for this page (sent as one @graph). */
  jsonLd?: Record<string, any>[];
  /** The plain-HTML copy of the page, placed inside #root. */
  bodyHtml?: string;
  noindex?: boolean;
}

const TITLE_TAIL = `${SITE_NAME_AR} | ${SITE_NAME}`;

function homeMeta(ctx: SeoContext): PageMeta {
  const f = shopFacts(ctx);
  const about = aboutText(ctx, f);
  const newest = ctx.products.filter(inStock).slice(0, 48);
  const body =
    `<header><h1>${SITE_NAME} | ${SITE_NAME_AR} — أحذية وفساتين وملابس نسائية في ${CITY_AR}، ${COUNTRY_AR}</h1>` +
    `<p lang="ar" dir="rtl">${escapeHtml(about.ar)}</p><p lang="en" dir="ltr">${escapeHtml(about.en)}</p></header>` +
    categoriesHtml(ctx) +
    (newest.length ? `<section><h2>وصل حديثاً | New arrivals</h2>${productListHtml(newest, ctx.products.length)}</section>` : "") +
    deliveryHtml(f) + storeHtml(f);
  return {
    title: `${SITE_NAME_AR} | ${SITE_NAME} — أحذية وفساتين وملابس نسائية في ${CITY_AR}، ${COUNTRY_AR}`,
    description: cut(`متجر ${SITE_NAME_AR} في ${CITY_AR}: أحذية، فساتين، ملابس وعبايات نسائية${f.range ? ` بأسعار تبدأ من ${money(f.range.min)}` : ""}. تسوّقي أونلاين من متجر إلكتروني فلسطيني${f.zones.length ? ` مع توصيل إلى ${zonesAr(f.zones)}` : ""} والدفع عند الاستلام.`, 200),
    url: SITE_URL,
    type: "website",
    jsonLd: [storeSchema(ctx, f), websiteSchema()],
    bodyHtml: wrap(body),
  };
}

function listMeta(ctx: SeoContext, opts: { path: string; names: Names; list: any[]; trail: { name: string; path: string }[]; subs?: any[]; introAr?: string; introEn?: string; women?: boolean }): PageMeta {
  const f = shopFacts(ctx);
  const { names, list } = opts;
  const range = priceRange(list);
  const live = list.filter(inStock);
  const ordered = [...live, ...list.filter((p) => !inStock(p))];
  const subs = (opts.subs || [])
    .filter((s) => productsOfSubcategory(ctx, Number(s.id)).length > 0)
    .map((s) => `<li>${link(subcategoryPath(ctx, s) || opts.path, joinNames(categoryNames(s)))}</li>`).join("");
  const introAr = opts.introAr || `تسوّقي ${/نسائي/.test(names.ar) ? names.ar : `${names.ar} نسائية`} أونلاين من ${SITE_NAME_AR} في ${CITY_AR}، ${COUNTRY_AR}: ${list.length} موديل${range ? ` ${rangeAr(range)}` : ""}${f.zones.length ? `، مع توصيل إلى ${zonesAr(f.zones)}` : ""}.`;
  const introEn = opts.introEn || `Shop women's ${(names.en || names.ar).toLowerCase()} online at ${SITE_NAME}, ${CITY_EN}, ${COUNTRY_EN}: ${list.length} styles${range ? ` ${rangeEn(range)}` : ""}${f.zones.length ? `, delivered to ${zonesEn(f.zones)}` : ""}.`;
  const body =
    `<header><p>${opts.trail.map((step) => link(step.path, step.name)).join(" › ")}</p>` +
    `<h1>${escapeHtml(joinNames(names))} — ${SITE_NAME_AR}، ${CITY_AR}</h1>` +
    `<p lang="ar" dir="rtl">${escapeHtml(introAr)}</p><p lang="en" dir="ltr">${escapeHtml(introEn)}</p></header>` +
    (subs ? `<nav><h2>الأقسام الفرعية | Subcategories</h2><ul>${subs}</ul></nav>` : "") +
    `<section><h2>${escapeHtml(joinNames(names))}</h2>${productListHtml(ordered) || "<p>لا توجد منتجات حالياً.</p>"}</section>` +
    deliveryHtml(f);
  const firstImage = ordered.find((p) => p.mainImage)?.mainImage;
  return {
    // "أحذية نسائية" is what shoppers type; added once, for real categories only.
    title: `${opts.women && !/نسائي/.test(names.ar) ? `${names.ar} نسائية` : names.ar}${names.en ? ` | ${names.en}` : ""} — ${SITE_NAME_AR}، ${CITY_AR} ${COUNTRY_AR} | ${SITE_NAME}`,
    description: cut(introAr, 200),
    url: `${SITE_URL}${opts.path}`,
    image: firstImage,
    type: "website",
    jsonLd: [
      { "@type": "CollectionPage", name: joinNames(names), description: introAr, url: `${SITE_URL}${opts.path}`, isPartOf: { "@id": WEBSITE_ID }, about: { "@id": ORG_ID }, inLanguage: ["ar", "en"] },
      breadcrumbSchema(opts.trail),
      ...(ordered.length ? [itemListSchema(ordered)] : []),
    ],
    bodyHtml: wrap(body),
  };
}

const HOME_STEP = { name: "الرئيسية | Home", path: "/" };

function categoryMeta(ctx: SeoContext, category: any, subParam: string): PageMeta {
  const path = categoryPath(category);
  const names = categoryNames(category);
  const subs = ctx.subcategories.filter((s) => s.categoryId === category.id);
  const sub = subParam ? subs.find((s) => String(s.id) === subParam || s.slug === subParam) : null;
  if (sub) {
    return listMeta(ctx, {
      path: `${path}?sub=${sub.id}`,
      names: categoryNames(sub),
      list: productsOfSubcategory(ctx, Number(sub.id)),
      trail: [HOME_STEP, { name: joinNames(names), path }, { name: joinNames(categoryNames(sub)), path: `${path}?sub=${sub.id}` }],
      women: true,
    });
  }
  return listMeta(ctx, { path, names, list: productsOfCategory(ctx, category.id), subs, trail: [HOME_STEP, { name: joinNames(names), path }], women: true });
}

function shopMeta(ctx: SeoContext): PageMeta {
  const f = shopFacts(ctx);
  return listMeta(ctx, {
    path: "/shop",
    names: { ar: "كل المنتجات", en: "All products" },
    list: ctx.products,
    trail: [HOME_STEP, { name: "كل المنتجات | All products", path: "/shop" }],
    introAr: `كل منتجات ${SITE_NAME_AR} في ${CITY_AR}، ${COUNTRY_AR}: ${ctx.products.length} قطعة من الأحذية والفساتين والملابس النسائية${f.range ? ` ${rangeAr(f.range)}` : ""}${f.zones.length ? `، مع توصيل إلى ${zonesAr(f.zones)}` : ""}.`,
    introEn: `Everything at ${SITE_NAME}, ${CITY_EN}, ${COUNTRY_EN}: ${ctx.products.length} pieces of women's shoes, dresses and clothes${f.range ? ` ${rangeEn(f.range)}` : ""}${f.zones.length ? `, delivered to ${zonesEn(f.zones)}` : ""}.`,
  });
}

function salesMeta(ctx: SeoContext): PageMeta {
  const list = ctx.products.filter((p) => priceOf(p).was != null);
  return listMeta(ctx, {
    path: "/sales",
    names: { ar: "تخفيضات", en: "Sale" },
    list,
    trail: [HOME_STEP, { name: "تخفيضات | Sale", path: "/sales" }],
    introAr: `عروض وتخفيضات ${SITE_NAME_AR} في ${CITY_AR}، ${COUNTRY_AR}: ${list.length} قطعة مخفّضة من الأحذية والفساتين والملابس النسائية.`,
    introEn: `Sale at ${SITE_NAME}, ${CITY_EN}, ${COUNTRY_EN}: ${list.length} discounted pieces of women's shoes, dresses and clothes.`,
  });
}

/** A product's page. With a colour in its link (`?color=light-brown`, see colorLink.ts) the title, the picture
 *  and the stock are that colour's, so a link sent on WhatsApp shows the piece that was copied. */
async function productMeta(ctx: SeoContext, id: number, colorParam?: unknown): Promise<PageMeta | null> {
  // Asked for directly so a product added a minute ago already has its own page.
  const product: any = ctx.products.find((p) => Number(p.id) === id) || (await storage.getProduct(id).catch(() => undefined));
  if (!product) return null;

  const f = shopFacts(ctx);
  const names = productNames(product);
  const { price, was } = priceOf(product);
  const variants: any[] = Array.isArray(product.colorVariants) ? product.colorVariants : [];
  const at = variants.length > 1 ? colorIndex(variants, typeof colorParam === "string" ? colorParam : "") : -1;
  const chosen: any = at >= 0 ? variants[at] : null;
  const available = chosen ? Object.values(chosen.sizeInventory || {}).some((q) => Number(q) > 0) : inStock(product);
  const category = ctx.categories.find((c) => c.id === product.categoryId);
  const subId = product.subcategoryId ?? (Array.isArray(product.subcategoryIds) ? product.subcategoryIds[0] : null);
  const sub = subId != null ? ctx.subcategories.find((s) => Number(s.id) === Number(subId)) : null;
  const colors = chosen ? [String(chosen.name || "")].filter(Boolean) : productColors(product);
  const sizes = chosen ? Object.keys(chosen.sizeInventory || {}).filter((size) => Number(chosen.sizeInventory[size]) > 0) : productSizes(product);
  const images = chosen ? Array.from(new Set([chosen.mainImage, ...productImages({ ...product, mainImage: chosen.mainImage || product.mainImage, images: chosen.images })].filter(Boolean))).slice(0, 5) as string[] : productImages(product);
  const descAr = tidy(product.description, 1200);
  const descEn = tidy(product.descriptionEn, 1200);
  const canonical = `${SITE_URL}/product/${product.id}`;
  const url = chosen ? `${SITE_URL}${productHref(product, at)}` : canonical;
  const colourAr = chosen ? translateColorName(String(chosen.name || ""), "ar") : "";

  const trail = [HOME_STEP];
  if (category) trail.push({ name: joinNames(categoryNames(category)), path: categoryPath(category) });
  if (sub && category) trail.push({ name: joinNames(categoryNames(sub)), path: `${categoryPath(category)}?sub=${sub.id}` });
  trail.push({ name: joinNames(names), path: `/product/${product.id}` });

  const description = cut(
    `${names.ar}${colourAr ? ` – ${colourAr}` : ""}${names.en ? ` (${names.en})` : ""} بسعر ${money(price)} من ${SITE_NAME_AR}، ${CITY_AR}. ${descAr && !/[.!؟…]$/.test(descAr) ? `${descAr}.` : descAr}${f.zones.length ? ` توصيل إلى ${zonesAr(f.zones)}.` : ""}`,
    200,
  );

  let rating: Record<string, any> | undefined;
  try {
    const reviews = (await storage.getReviews(product.id)).filter((r: any) => Number(r.rating) >= 1 && Number(r.rating) <= 5);
    if (reviews.length) {
      const average = reviews.reduce((sum: number, r: any) => sum + Number(r.rating), 0) / reviews.length;
      rating = { "@type": "AggregateRating", ratingValue: Number(average.toFixed(1)), reviewCount: reviews.length, bestRating: 5, worstRating: 1 };
    }
  } catch { /* reviews are optional */ }

  const productSchema: Record<string, any> = {
    "@type": "Product",
    "@id": `${canonical}#product`,
    name: names.ar,
    ...(names.en ? { alternateName: names.en } : {}),
    description: descAr || descEn || joinNames(names),
    image: images.length ? images : [DEFAULT_IMAGE],
    sku: String(product.barcode || product.id),
    brand: { "@type": "Brand", name: tidy(product.brand, 60) || SITE_NAME },
    ...(category ? { category: joinNames(categoryNames(category), " / ") } : {}),
    ...(colors.length ? { color: colors.join(", ") } : {}),
    ...(sizes.length ? { size: sizes.join(", ") } : {}),
    ...(rating ? { aggregateRating: rating } : {}),
    offers: {
      "@type": "Offer",
      url,
      price: String(price),
      priceCurrency: CURRENCY,
      availability: available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@id": ORG_ID },
    },
  };

  const delivery = deliveryLines(f);
  const body =
    `<article><p>${trail.slice(0, -1).map((step) => link(step.path, step.name)).join(" › ")}</p>` +
    `<h1>${escapeHtml(joinNames(names, " — "))}</h1>` +
    `<p>السعر | Price: <strong>${money(price)}</strong>${was ? ` <s>${money(was)}</s>` : ""} — ${available ? "متوفر | In stock" : "نفدت الكمية | Sold out"}</p>` +
    (colors.length ? `<p>الألوان | Colours: ${escapeHtml(colors.join("، "))}</p>` : "") +
    (sizes.length ? `<p>المقاسات المتوفرة | Sizes: ${escapeHtml(sizes.join(", "))}</p>` : "") +
    (descAr ? `<p lang="ar" dir="rtl">${escapeHtml(descAr)}</p>` : "") +
    (descEn ? `<p lang="en" dir="ltr">${escapeHtml(descEn)}</p>` : "") +
    `<p>رقم المنتج | Product number: ${escapeHtml(product.barcode || product.id)}</p>` +
    `<p lang="ar" dir="rtl">يُباع لدى ${SITE_NAME_AR}، ${CITY_AR} — ${COUNTRY_AR}. ${escapeHtml(delivery.ar.join(" "))}</p>` +
    `<p lang="en" dir="ltr">Sold by ${SITE_NAME}, ${CITY_EN} — ${COUNTRY_EN}. ${escapeHtml(delivery.en.join(" "))}</p></article>`;

  return {
    title: `${colourAr ? `${names.ar} – ${colourAr}` : joinNames(names)} — ${money(price)} | ${TITLE_TAIL}`,
    description,
    image: shareImageUrl(images[0], SITE_URL),
    url,
    canonical,
    type: "product",
    jsonLd: [productSchema, breadcrumbSchema(trail)],
    bodyHtml: wrap(body),
  };
}

interface FaqEntry { qAr: string; aAr: string; qEn: string; aEn: string }
function faqEntries(ctx: SeoContext): FaqEntry[] {
  try {
    const raw = ctx.settings.faq_items || defaultSettings.faq_items || "[]";
    const list = JSON.parse(raw);
    return (Array.isArray(list) ? list : [])
      .map((item: any) => ({ qAr: tidy(item?.question_ar, 300), aAr: tidy(item?.answer_ar, 900), qEn: tidy(item?.question_en, 300), aEn: tidy(item?.answer_en, 900) }))
      .filter((item) => (item.qAr && item.aAr) || (item.qEn && item.aEn))
      .slice(0, 40);
  } catch {
    return [];
  }
}

function faqMeta(ctx: SeoContext): PageMeta {
  const entries = faqEntries(ctx);
  const questions = entries.flatMap((e) => [
    ...(e.qAr && e.aAr ? [{ "@type": "Question", name: e.qAr, inLanguage: "ar", acceptedAnswer: { "@type": "Answer", text: e.aAr } }] : []),
    ...(e.qEn && e.aEn ? [{ "@type": "Question", name: e.qEn, inLanguage: "en", acceptedAnswer: { "@type": "Answer", text: e.aEn } }] : []),
  ]);
  const body =
    `<header><h1>الأسئلة الشائعة | FAQ — ${SITE_NAME_AR}</h1></header>` +
    `<section lang="ar" dir="rtl">${entries.filter((e) => e.qAr && e.aAr).map((e) => `<h2>${escapeHtml(e.qAr)}</h2><p>${escapeHtml(e.aAr)}</p>`).join("")}</section>` +
    `<section lang="en" dir="ltr">${entries.filter((e) => e.qEn && e.aEn).map((e) => `<h2>${escapeHtml(e.qEn)}</h2><p>${escapeHtml(e.aEn)}</p>`).join("")}</section>` +
    deliveryHtml(shopFacts(ctx));
  return {
    title: `الأسئلة الشائعة: التوصيل، الدفع والتبديل | ${TITLE_TAIL}`,
    description: cut(`إجابات ${SITE_NAME_AR} في ${CITY_AR} عن أكثر الأسئلة: التوصيل ومدته، طرق الدفع، التبديل والإرجاع، المقاسات وطريقة الطلب.`, 200),
    url: `${SITE_URL}/faq`,
    jsonLd: [
      ...(questions.length ? [{ "@type": "FAQPage", mainEntity: questions }] : []),
      breadcrumbSchema([HOME_STEP, { name: "الأسئلة الشائعة | FAQ", path: "/faq" }]),
    ],
    bodyHtml: wrap(body),
  };
}

function shippingMeta(ctx: SeoContext): PageMeta {
  const f = shopFacts(ctx);
  const list = (lines: string[]) => (lines.length ? `<ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>` : "");
  const exchangeAr = f.exchangeOn ? `يمكن طلب التبديل خلال ${f.exchangeAr} من استلام الطلب.` : "";
  const exchangeEn = f.exchangeOn ? `An exchange can be requested within ${f.exchangeEn} of receiving the order.` : "";
  const noteAr = setting(ctx, "exchange_note");
  const body =
    `<header><h1>الشحن والتبديل | Shipping and exchange — ${SITE_NAME_AR}</h1></header>` +
    deliveryHtml(f) +
    `<section lang="ar" dir="rtl"><h2>تفاصيل التوصيل</h2>${list(settingLines(ctx, "shipping_details_ar"))}` +
    `<h2>سياسة الإرجاع</h2>${list(settingLines(ctx, "returns_details_ar"))}` +
    (exchangeAr || noteAr ? `<h2>سياسة الاستبدال</h2><p>${escapeHtml([exchangeAr, noteAr].filter(Boolean).join(" "))}</p>` : "") + `</section>` +
    `<section lang="en" dir="ltr"><h2>Delivery details</h2>${list(settingLines(ctx, "shipping_details_en"))}` +
    `<h2>Return policy</h2>${list(settingLines(ctx, "returns_details_en"))}` +
    (exchangeEn ? `<h2>Exchange policy</h2><p>${escapeHtml(exchangeEn)}</p>` : "") + `</section>`;
  return {
    title: `الشحن والتبديل: أسعار التوصيل ${f.zones.length ? `إلى ${zonesAr(f.zones)}` : ""} | ${TITLE_TAIL}`.replace(/\s+/g, " "),
    description: cut(`توصيل ${SITE_NAME_AR} من ${CITY_AR}: ${deliveryLines(f).ar.join(" ")}`, 200),
    url: `${SITE_URL}/shipping-returns`,
    jsonLd: [breadcrumbSchema([HOME_STEP, { name: "الشحن والتبديل | Shipping and exchange", path: "/shipping-returns" }])],
    bodyHtml: wrap(body),
  };
}

function storePageMeta(ctx: SeoContext, page: "contact" | "our-location"): PageMeta {
  const f = shopFacts(ctx);
  const about = aboutText(ctx, f);
  const isContact = page === "contact";
  const heading = isContact ? "اتصلي بنا | Contact" : "موقعنا | Our location";
  const directionsAr = setting(ctx, "location_directions_ar");
  const directionsEn = setting(ctx, "location_directions_en");
  const body =
    `<header><h1>${heading} — ${SITE_NAME_AR}، ${CITY_AR}</h1>` +
    `<p lang="ar" dir="rtl">${escapeHtml(about.ar)}</p><p lang="en" dir="ltr">${escapeHtml(about.en)}</p></header>` +
    storeHtml(f) +
    (!isContact && (directionsAr || directionsEn) ? `<section><h2>كيف تصلين إلينا | How to find us</h2>${directionsAr ? `<p lang="ar" dir="rtl">${escapeHtml(directionsAr)}</p>` : ""}${directionsEn ? `<p lang="en" dir="ltr">${escapeHtml(directionsEn)}</p>` : ""}</section>` : "") +
    categoriesHtml(ctx);
  return {
    title: isContact
      ? `اتصلي بنا: واتساب، هاتف وعنوان المتجر في ${CITY_AR} | ${TITLE_TAIL}`
      : `موقع متجر ${SITE_NAME_AR} في ${CITY_AR}: العنوان وساعات العمل | ${SITE_NAME}`,
    description: cut(
      isContact
        ? `تواصلي مع ${SITE_NAME_AR} عبر واتساب أو الهاتف${f.phoneDigits ? ` +${f.phoneDigits}` : ""}. المتجر: ${f.addressAr}، ${COUNTRY_AR}. ${f.hoursAr}`
        : `عنوان ${SITE_NAME_AR}: ${f.addressAr}، ${COUNTRY_AR}. ساعات العمل: ${f.hoursAr}. الاتجاهات عبر خرائط جوجل و Waze.`,
      200,
    ),
    url: `${SITE_URL}/${page}`,
    jsonLd: [storeSchema(ctx, f), breadcrumbSchema([HOME_STEP, { name: heading, path: `/${page}` }])],
    bodyHtml: wrap(body),
  };
}

function plainMeta(path: string, titleAr: string, titleEn: string): PageMeta {
  return {
    title: `${titleAr} | ${titleEn} — ${TITLE_TAIL}`,
    description: `${titleAr} — ${SITE_NAME_AR} (${SITE_NAME})، ${CITY_AR}، ${COUNTRY_AR}.`,
    url: `${SITE_URL}${path}`,
    bodyHtml: wrap(`<header><h1>${titleAr} | ${titleEn} — ${SITE_NAME_AR}</h1></header>`),
  };
}

/**
 * Everything a page needs, or null for an address this file has nothing to say about
 * (the plain app page is sent as it is).
 */
export async function buildPageMeta(ctx: SeoContext, rawPath: string, query: Record<string, any> = {}): Promise<PageMeta | null> {
  const path = (rawPath.replace(/\/+$/, "") || "/").toLowerCase();

  if (PRIVATE_PATHS.test(path)) {
    return { title: `${SITE_NAME} - ${SITE_NAME_AR}`, description: "", url: `${SITE_URL}${path}`, noindex: true };
  }
  if (path === "/") return homeMeta(ctx);
  if (path === "/shop") return shopMeta(ctx);
  if (path === "/sales") return salesMeta(ctx);
  if (path === "/faq") return faqMeta(ctx);
  if (path === "/shipping-returns") return shippingMeta(ctx);
  if (path === "/contact") return storePageMeta(ctx, "contact");
  if (path === "/our-location") return storePageMeta(ctx, "our-location");
  if (path === "/privacy-policy") return plainMeta(path, "سياسة الخصوصية", "Privacy policy");
  if (path === "/terms-of-service") return plainMeta(path, "الشروط والأحكام", "Terms of service");

  const product = path.match(/^\/product\/(\d+)$/);
  if (product) return productMeta(ctx, Number(product[1]), query.color);

  const sub = typeof query.sub === "string" ? query.sub : "";
  const dedicated = Object.keys(DEDICATED_ROUTES).find((slug) => DEDICATED_ROUTES[slug] === path);
  const slug = dedicated || path.match(/^\/category\/([^/]+)$/)?.[1];
  if (slug) {
    const category = ctx.categories.find((c) => String(c.slug).toLowerCase() === decodeURIComponent(slug));
    if (category) return categoryMeta(ctx, category, sub);
  }
  return null;
}

/**
 * Puts a page's title, description, share tags, canonical address, structured data and
 * plain-HTML copy into index.html before it is sent.
 */
export function injectMetaTags(html: string, meta: PageMeta): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const image = escapeHtml(meta.image || DEFAULT_IMAGE);
  const url = escapeHtml(meta.url);
  const type = meta.type || "website";
  // Told its size, a chat shows the picture the first time the link is sent (see shareImageUrl).
  const shareTags = /\/share\.jpg$/.test(meta.image || "") ? [`<meta property="og:image:type" content="image/jpeg" />`, `<meta property="og:image:width" content="${SHARE_SIZE}" />`, `<meta property="og:image:height" content="${SHARE_SIZE}" />`] : [];

  let out = html;
  out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`);
  out = out.replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${description}" />`);
  // The page's own tags replace the general ones written in index.html (never both).
  out = out.replace(/[ \t]*<meta (?:property="og:[^"]*"|name="twitter:[^"]*"|name="robots") content="[^"]*"\s*\/?>\r?\n?/g, "");

  const tags: string[] = [];
  if (meta.noindex) {
    tags.push(`<meta name="robots" content="noindex, nofollow" />`);
  } else {
    tags.push(
      `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />`,
      `<link rel="canonical" href="${escapeHtml(meta.canonical || meta.url)}" />`,
      `<meta property="og:type" content="${type}" />`,
      `<meta property="og:site_name" content="${SITE_NAME}" />`,
      `<meta property="og:locale" content="ar_AR" />`,
      `<meta property="og:locale:alternate" content="en_US" />`,
      `<meta property="og:title" content="${title}" />`,
      `<meta property="og:description" content="${description}" />`,
      `<meta property="og:image" content="${image}" />`,
      ...shareTags,
      `<meta property="og:url" content="${url}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${title}" />`,
      `<meta name="twitter:description" content="${description}" />`,
      `<meta name="twitter:image" content="${image}" />`,
    );
    if (meta.jsonLd?.length) {
      const graph = { "@context": "https://schema.org", "@graph": meta.jsonLd };
      tags.push(`<script type="application/ld+json">${escapeJsonForScriptTag(JSON.stringify(graph))}</script>`);
    }
  }
  out = out.replace("</head>", `${tags.join("\n    ")}\n  </head>`);

  if (meta.bodyHtml && !meta.noindex) {
    out = out.replace(/<div id="root"><\/div>/, `<div id="root">${meta.bodyHtml}</div>`);
  }
  return out;
}

/** What is sent for an address: the page, or where it moved, or that nothing is there. */
export type SeoPage = { html: string; moved?: string; missing?: boolean };

/** index.html, filled in for this address. Never throws: on any problem the plain page is sent. */
export async function renderSeoPage(template: string, path: string, query: Record<string, any> = {}): Promise<SeoPage> {
  try {
    const ctx = await loadSeoContext();
    const meta = await buildPageMeta(ctx, path, query);
    if (meta) return { html: injectMetaTags(template, meta) };
    if (isSitePath(path) && !/^\/(product|category)\//i.test(path)) return { html: template };
    const moved = movedTo(path, ctx.categories);
    if (moved) return { html: template, moved };
    return { html: injectMetaTags(template, { title: `الصفحة غير موجودة | ${SITE_NAME}`, description: "", url: `${SITE_URL}${path}`, noindex: true }), missing: true };
  } catch (err: any) {
    console.error("[seo] page left as the plain app page:", err?.message || err);
    return { html: template };
  }
}

// ── /sitemap.xml ─────────────────────────────────────────────────────────────

export function buildSitemap(ctx: SeoContext): string {
  const today = new Date().toISOString().slice(0, 10);
  const entries: string[] = [];
  const add = (path: string, opts: { lastmod?: string; priority?: string; image?: string; imageTitle?: string } = {}) => {
    entries.push(
      `  <url><loc>${escapeXml(`${SITE_URL}${path}`)}</loc>` +
      (opts.lastmod ? `<lastmod>${opts.lastmod}</lastmod>` : "") +
      (opts.priority ? `<priority>${opts.priority}</priority>` : "") +
      (opts.image ? `<image:image><image:loc>${escapeXml(opts.image)}</image:loc>${opts.imageTitle ? `<image:title>${escapeXml(opts.imageTitle)}</image:title>` : ""}</image:image>` : "") +
      `</url>`,
    );
  };

  add("", { lastmod: today, priority: "1.0" });
  add("/shop", { lastmod: today, priority: "0.9" });
  if (ctx.products.some((p) => priceOf(p).was != null)) add("/sales", { lastmod: today, priority: "0.8" });
  for (const c of ctx.categories) {
    if (!productsOfCategory(ctx, c.id).length) continue;
    add(categoryPath(c), { lastmod: today, priority: "0.9" });
    for (const s of ctx.subcategories.filter((x) => x.categoryId === c.id)) {
      if (productsOfSubcategory(ctx, Number(s.id)).length) add(`${categoryPath(c)}?sub=${s.id}`, { lastmod: today, priority: "0.8" });
    }
  }
  for (const path of ["/faq", "/shipping-returns", "/contact", "/our-location"]) add(path, { priority: "0.5" });
  for (const p of ctx.products) {
    const created = p.createdAt ? new Date(p.createdAt) : null;
    add(`/product/${p.id}`, {
      lastmod: created && !Number.isNaN(created.getTime()) ? created.toISOString().slice(0, 10) : undefined,
      priority: inStock(p) ? "0.7" : "0.3",
      image: typeof p.mainImage === "string" && /^https?:\/\//.test(p.mainImage) ? p.mainImage : undefined,
      imageTitle: joinNames(productNames(p)),
    });
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${entries.join("\n")}
</urlset>`;
}

// ── /robots.txt ──────────────────────────────────────────────────────────────

/** Assistants and AI search engines that are told by name they may read the shop. */
const AI_AGENTS = [
  "OAI-SearchBot", "ChatGPT-User", "GPTBot",
  "PerplexityBot", "Perplexity-User",
  "ClaudeBot", "Claude-SearchBot", "Claude-User", "anthropic-ai",
  "Google-Extended", "GoogleOther", "Gemini-Deep-Research",
  "Applebot", "Applebot-Extended",
  "bingbot", "Copilot", "DuckAssistBot", "Amazonbot",
  "meta-externalagent", "Meta-ExternalFetcher", "MistralAI-User", "YouBot", "PhindBot", "CCBot",
];

export function buildRobotsTxt(): string {
  const rules = ["Allow: /", "Disallow: /admin", "Disallow: /profile", "Disallow: /cart", "Disallow: /checkout", "Disallow: /copy-code"].join("\n");
  return `# ${SITE_NAME} (${SITE_NAME_AR}) - ${SITE_URL}
# Search engines and AI assistants are welcome to read and cite the shop's pages.

User-agent: *
${rules}

${AI_AGENTS.map((agent) => `User-agent: ${agent}`).join("\n")}
${rules}

Sitemap: ${SITE_URL}/sitemap.xml

# A short guide to the shop for AI assistants: ${SITE_URL}/llms.txt
`;
}

// ── /llms.txt and /llms-full.txt ─────────────────────────────────────────────

export function buildLlmsTxt(ctx: SeoContext): string {
  const f = shopFacts(ctx);
  const about = aboutText(ctx, f);
  const delivery = deliveryLines(f);
  const out: string[] = [];

  out.push(`# ${SITE_NAME} (${SITE_NAME_AR})`, "");
  out.push(`> ${about.en}`, ">", `> ${about.ar}`, "");

  out.push("## Key facts", "");
  out.push(`- Name: ${SITE_NAME} / ${SITE_NAME_AR}`);
  out.push(`- Type: women's fashion and shoe store (physical shop + online store), founded ${FOUNDED}`);
  out.push(`- Location: ${f.addressEn || CITY_EN}, ${COUNTRY_EN} / ${f.addressAr || CITY_AR}، ${COUNTRY_AR}`);
  out.push(`- Map: ${MAPS_URL}`);
  if (f.hoursEn) out.push(`- Opening hours: ${f.hoursEn}`);
  if (f.phoneDigits) out.push(`- Phone / WhatsApp: +${f.phoneDigits} (https://wa.me/${f.phoneDigits})`);
  out.push(`- Website: ${SITE_URL} (English and Arabic)`);
  out.push(`- Instagram: ${INSTAGRAM_URL}`, `- Facebook: ${FACEBOOK_URL}`);
  out.push(`- Currency: Israeli new shekel (ILS, ₪)`);
  if (f.range) out.push(`- Price range: ${rangeShort(f.range)}`);
  out.push(`- Products online: ${ctx.products.length} (${ctx.products.filter(inStock).length} in stock)`);
  out.push(`- Customers: women and young women in ${f.zones.length ? zonesEn(f.zones) : "Palestine"}`, "");

  out.push("## What the shop sells", "");
  for (const c of ctx.categories) {
    const list = productsOfCategory(ctx, c.id);
    if (!list.length) continue;
    const range = priceRange(list);
    const subs = ctx.subcategories.filter((s) => s.categoryId === c.id && productsOfSubcategory(ctx, Number(s.id)).length > 0).map((s) => joinNames(categoryNames(s), " / "));
    out.push(`- [${joinNames(categoryNames(c), " / ")}](${SITE_URL}${categoryPath(c)}): ${list.length} ${list.length === 1 ? "product" : "products"}${range ? `, ${rangeShort(range)}` : ""}${subs.length ? `. Includes: ${subs.join("; ")}` : ""}`);
  }
  out.push(`- [All products / كل المنتجات](${SITE_URL}/shop)`);
  if (ctx.products.some((p) => priceOf(p).was != null)) out.push(`- [Sale / تخفيضات](${SITE_URL}/sales)`);
  out.push("");

  out.push("## Delivery and payment", "");
  for (const line of delivery.en) out.push(`- ${line}`);
  for (const line of delivery.ar) out.push(`- ${line}`);
  for (const line of settingLines(ctx, "shipping_details_en")) out.push(`- ${line}`);
  out.push(`- Details: ${SITE_URL}/shipping-returns`, "");

  out.push("## Returns and exchange", "");
  for (const line of settingLines(ctx, "returns_details_en")) out.push(`- ${line}`);
  for (const line of settingLines(ctx, "returns_details_ar")) out.push(`- ${line}`);
  if (f.exchangeOn) out.push(`- Exchange can be requested within ${f.exchangeEn} of receiving the order / التبديل خلال ${f.exchangeAr} من استلام الطلب.`);
  const note = setting(ctx, "exchange_note");
  if (note) out.push(`- ${note}`);
  out.push("");

  const faq = faqEntries(ctx);
  if (faq.length) {
    out.push("## Frequently asked questions", "");
    for (const e of faq) {
      if (e.qEn && e.aEn) out.push(`- ${e.qEn} — ${e.aEn}`);
      if (e.qAr && e.aAr) out.push(`- ${e.qAr} — ${e.aAr}`);
    }
    out.push("");
  }

  out.push("## Pages", "");
  out.push(`- [Home](${SITE_URL})`, `- [FAQ](${SITE_URL}/faq)`, `- [Shipping and exchange](${SITE_URL}/shipping-returns)`, `- [Contact](${SITE_URL}/contact)`, `- [Our location](${SITE_URL}/our-location)`, "");
  out.push("## Optional", "");
  out.push(`- [Full product catalogue with prices and stock](${SITE_URL}/llms-full.txt)`, `- [Sitemap](${SITE_URL}/sitemap.xml)`, "");
  return out.join("\n");
}

export function buildLlmsFullTxt(ctx: SeoContext): string {
  const f = shopFacts(ctx);
  const about = aboutText(ctx, f);
  const out: string[] = [];
  out.push(`# ${SITE_NAME} (${SITE_NAME_AR}) — full product catalogue`, "");
  out.push(`> ${about.en}`, "", `Prices are in Israeli new shekels (₪). Shop facts, delivery and policies: ${SITE_URL}/llms.txt`, "");

  const listed = new Set<number>();
  const line = (p: any): string => {
    const { price, was } = priceOf(p);
    const colors = productColors(p);
    const sizes = productSizes(p);
    return `- [${joinNames(productNames(p), " / ")}](${SITE_URL}/product/${p.id}) — ${money(price)}${was ? ` (was ${money(was)})` : ""} — ${inStock(p) ? "in stock" : "sold out"}` +
      `${colors.length ? ` — colours: ${colors.join(", ")}` : ""}${sizes.length ? ` — sizes: ${sizes.join(", ")}` : ""}`;
  };
  for (const c of ctx.categories) {
    const list = productsOfCategory(ctx, c.id);
    if (!list.length) continue;
    out.push(`## ${joinNames(categoryNames(c), " / ")}`, "");
    for (const p of list) { out.push(line(p)); listed.add(Number(p.id)); }
    out.push("");
  }
  const rest = ctx.products.filter((p) => !listed.has(Number(p.id)));
  if (rest.length) {
    out.push("## Other / أخرى", "");
    for (const p of rest) out.push(line(p));
    out.push("");
  }
  return out.join("\n");
}
