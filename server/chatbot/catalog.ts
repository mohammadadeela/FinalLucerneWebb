// ── Lucy's view of the shop's catalogue ───────────────────────────────────────
// Everything Lucy says about products comes from here: the search, "what is new",
// "what sells best", one product's details and "what goes with it".
//
// This file never touches the database. buildIndex() is handed the rows and turns them
// into a small searchable form; the functions below only read that form. So the rules
// can be read and tested in one place (script/test-lucy.ts).
//
// What is deliberately NOT in the index and can never reach the model or the customer:
// cost price, barcodes, exact stock quantities, anything about suppliers.

import { COLOR_FAMILIES, getColorFamily, resolveColorFamily, translateColorName } from "../../client/src/lib/colorFamilies";
import { productHrefById } from "../../client/src/lib/colorLink";
import { completeTheLook } from "../../client/src/lib/outfitMatch";
import { kindOf, type Kind } from "@shared/outfitKinds";
import { NEW_SEASON_MIN_DAYS, pickBestSellers, pickNewSeason } from "../home-rows";

const DAY = 24 * 60 * 60 * 1000;

/* ───────────────────────────── Text ───────────────────────────── */

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Arabic and Persian digits as 0-9. */
export function asciiDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
}

/** Makes Arabic and English text comparable: no accents, one form of each letter, lower case. */
export function norm(text: unknown): string {
  return asciiDigits(String(text ?? ""))
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ؤئ]/g, "ء")
    .replace(/[^\p{L}\p{N}.]+/gu, " ")
    .replace(/(^|\s)\.+|\.+(\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** The root-ish form of one word, so "الفساتين" and "فساتين", "sneakers" and "sneaker" meet. */
export function stem(word: string): string {
  let s = word;
  if (/^[a-z]/.test(s)) {
    if (s.length > 4 && s.endsWith("ies")) return s.slice(0, -3) + "y";
    if (s.length > 4 && /(ches|shes|sses|xes)$/.test(s)) return s.slice(0, -2);
    if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) return s.slice(0, -1);
    return s;
  }
  if (s.length > 5 && /^[وبفكل]ال/.test(s)) s = s.slice(3);
  else if (s.length > 4 && s.startsWith("لل")) s = s.slice(2);
  else if (s.length > 4 && s.startsWith("ال")) s = s.slice(2);
  for (const suffix of ["ات", "ين", "ون", "ان", "يه"]) {
    if (s.length - suffix.length >= 3 && s.endsWith(suffix)) return s.slice(0, -suffix.length);
  }
  if (s.length > 3 && (s.endsWith("ه") || s.endsWith("ي"))) s = s.slice(0, -1);
  return s;
}

const tokens = (text: unknown): string[] => norm(text).split(" ").filter((w) => w.length > 1 || /[\dx]/.test(w));
const stems = (text: unknown): string[] => tokens(text).map(stem);

/* ───────────────────────────── Vocabulary ───────────────────────────── */

// Words customers use for the same thing, in English, Arabic and the local dialect.
// A word in a customer's message also finds products described with any other word of its group.
const CONCEPTS: Record<string, string[]> = {
  shoes: ["shoe", "shoes", "footwear", "حذاء", "أحذية", "كندرة", "كنادر", "جزمة", "جزم", "صباط", "شوز", "بوط"],
  heels: ["heel", "heels", "pump", "pumps", "stiletto", "كعب", "كعوب", "كعبية"],
  sneakers: ["sneaker", "sneakers", "trainer", "trainers", "سنيكرز", "سنيكر", "سبورت", "رياضي", "sport", "sporty"],
  boots: ["boot", "boots", "بوت", "بوتات"],
  sandals: ["sandal", "sandals", "صندل", "صنادل"],
  slippers: ["slipper", "slippers", "slide", "slides", "mule", "mules", "شبشب", "شباشب", "شحاطة", "شحاطات", "بابوج"],
  flats: ["flat", "flats", "ballerina", "ballerinas", "loafer", "loafers", "فلات", "باليرينا", "لوفر"],
  dress: ["dress", "dresses", "gown", "gowns", "فستان", "فساتين", "فستانات"],
  abaya: ["abaya", "abayas", "عباية", "عبايات", "عباءة", "عبي"],
  top: ["top", "tops", "blouse", "blouses", "shirt", "shirts", "tee", "tshirt", "بلوزة", "بلايز", "بلوزات", "قميص", "قمصان", "تيشيرت", "توب", "بودي"],
  pants: ["pants", "pant", "trousers", "trouser", "jeans", "jean", "بنطلون", "بنطال", "بناطيل", "بنطلونات", "جينز"],
  skirt: ["skirt", "skirts", "تنورة", "تنانير"],
  jacket: ["jacket", "jackets", "coat", "coats", "blazer", "blazers", "cardigan", "جاكيت", "جاكيتات", "معطف", "بليزر", "كارديغان", "بالطو", "كوت"],
  set: ["set", "sets", "suit", "طقم", "أطقم", "طقوم", "سيت"],
  bag: ["bag", "bags", "purse", "clutch", "handbag", "handbags", "شنطة", "شنط", "شنتة", "شنت", "حقيبة", "حقائب", "جزدان", "كلتش"],
  belt: ["belt", "belts", "حزام", "أحزمة", "قشاط", "قشط"],
  accessory: ["accessory", "accessories", "jewelry", "jewellery", "اكسسوار", "إكسسوار", "اكسسوارات", "إكسسوارات", "مجوهرات"],
  clothes: ["clothes", "clothing", "apparel", "wear", "ملابس", "أواعي", "لبس", "ألبسة"],
  evening: ["evening", "party", "soiree", "occasion", "سهرة", "سهرات", "سواريه", "حفلة", "حفلات", "مناسبات", "مناسبة"],
  wedding: ["wedding", "engagement", "bridal", "bride", "عرس", "أعراس", "زفاف", "خطوبة", "خطبة", "عروس"],
  casual: ["casual", "everyday", "daily", "كاجوال", "كاجول"],
  formal: ["formal", "office", "رسمي", "رسمية"],
  winter: ["winter", "شتوي", "شتاء", "شتوية"],
  summer: ["summer", "صيفي", "صيف", "صيفية"],
};

// Occasion words that describe the same kind of piece: asking for a wedding also finds "evening".
const RELATED: Record<string, string[]> = { wedding: ["evening"], evening: ["wedding"] };

const conceptOfStem = new Map<string, string>();
const conceptStems = new Map<string, Set<string>>();
for (const [concept, words] of Object.entries(CONCEPTS)) {
  const set = new Set<string>();
  for (const word of words) for (const s of stems(word)) { set.add(s); if (!conceptOfStem.has(s)) conceptOfStem.set(s, concept); }
  conceptStems.set(concept, set);
}

// Colour words → colour family, from the shop's own colour list plus everyday spellings.
// Names in the shop's colour list that are a fabric, a print or an everyday word first: a
// customer who writes "كتان" wants linen, not the colour.
const NOT_A_COLOUR_WORD = new Set(stems("linen كتان parchment رقي عظمي snow ثلجي tiger تايجر zebra نيلي نمري honey earth rust"));
const colourOfStem = new Map<string, string>();
const addColour = (word: string, family: string) => {
  const parts = stems(word);
  if (parts.length === 1 && !colourOfStem.has(parts[0]) && !NOT_A_COLOUR_WORD.has(parts[0])) colourOfStem.set(parts[0], family);
};
for (const family of COLOR_FAMILIES) {
  if (family.key !== "neutral") { addColour(family.nameAr, family.key); addColour(family.nameEn, family.key); }
  addColour(family.key, family.key);
  for (const member of family.members) { addColour(member.nameAr, family.key); addColour(member.nameEn, family.key); }
}
const EXTRA_COLOURS: Record<string, string[]> = {
  black: ["سوداء", "سودا", "اسود", "بلاك"],
  white: ["بيضاء", "بيضا", "ابيض", "وايت"],
  red: ["حمراء", "حمرا", "احمر", "نبيتي"],
  blue: ["زرقاء", "زرقا", "ازرق", "كحلي", "navy", "سماوي"],
  green: ["خضراء", "خضرا", "اخضر", "زيتي", "olive"],
  yellow: ["صفراء", "صفرا", "اصفر"],
  pink: ["زهر", "زهري", "بينك", "وردية", "pink", "روز", "rose"],
  purple: ["موف", "بنفسجي", "ليلكي", "lilac", "mauve"],
  brown: ["بني", "جملي", "كاميل", "camel", "قهوجي", "شوكولا"],
  gray: ["رمادي", "رصاصي", "grey", "سكني"],
  neutral: ["بيج", "beige", "نود", "nude", "سكري"],
  gold: ["ذهبي", "دهبي", "جولد"],
  silver: ["فضي", "سلفر"],
  orange: ["برتقالي", "اورنج"],
};
for (const [family, words] of Object.entries(EXTRA_COLOURS)) for (const word of words) addColour(word, family);
const stemsOfColour = new Map<string, Set<string>>();
for (const [s, family] of colourOfStem) stemsOfColour.set(family, (stemsOfColour.get(family) || new Set<string>()).add(s));

// Words that carry no meaning for a search ("show me", "do you have", "بدي", "عندكم"...).
const STOP = new Set(
  stems(
    "i me my want need looking look for do you have any some the a an please can could would see show find get give with in of and or to is are it this that there what which something " +
      "color colour colors colours size sizes price prices nis ils shekel shekels available stock product products item items piece pieces thing things one ones more other another also too " +
      "بدي بدنا ابي ابغي اريد نريد ارغب نفسي حابه حابة عندكم عندك لديكم لديك في فيه هل ما ماذا شو ايش وش من على الى لو سمحت سمحتي ممكن يمكنني اشوف مشاهده رؤيه معرفه ورجيني فرجيني اعرضي اعرض ورجي فرجي شوفي " +
      "لون الوان باللون مقاس مقاسات نمره نمرة قياس سعر اسعار شيكل شيقل منتج منتجات قطعه قطعة قطع اشي شي شيء هاي هذا هذه هاد هادي يلي اللي الي مع او و ب ل كمان كمان غير تاني ثاني " +
      "add cart buy put take basket ضيف ضيفي ضيفيلي اضيف اضيفي حطي حطيلي سله السله للسله عالسله اشتري اطلب " +
      "كم قديش اديش متى وين ليش يوم ايام how much many when where why day days كيف حلو حلوه حلوة جميل جميله جميلة لي الي بتنصحيني تنصحيني انصحيني عندكو موجود موجوده متوفر متوفره يعني بس انا انتي اذا لو يا عم لوسي lucy hi hello hey مرحبا اهلا هلا السلام عليكم",
  ),
);

const NEW_WORDS = new Set(stems("new newest latest arrivals arrival recent recently fresh جديد جديده جداد الجديد جديدكم احدث وصلكم نزل نزلكم نازل"));
const SALE_WORDS = new Set(stems("sale sales offer offers discount discounts discounted deal deals reduced clearance عرض عروض خصم خصومات تخفيض تخفيضات تنزيلات تنزيل مخفض مخفضه"));
const BEST_WORDS = new Set(stems("best bestseller bestsellers bestselling popular trending trend favourite favorite مبيعا مبيع رائج رواجا ترند مطلوب طلبا الاكثر اشهر مشهور"));
const CODE_WORDS = new Set(stems("code codes coupon coupons promo voucher كود اكواد كوبون كوبونات قسيمه"));
const CHEAP_WORDS = new Set(stems("cheap cheapest cheaper affordable budget ارخص رخيص رخيصه اوفر اقتصادي"));
const DEAR_WORDS = new Set(stems("expensive premium luxury اغلى افخم فخم فاخر"));
const MAX_PRICE_WORDS = new Set(stems("under below less max maximum upto budget within تحت اقل لحد لغايه بحدود حدود ميزانيه ميزانيتي بسعر"));
const MIN_PRICE_WORDS = new Set(stems("over above more min minimum فوق اكثر اكتر اغلى"));
const SIZE_WORDS = new Set(stems("size sized مقاس مقاسي نمره نمرتي قياس قياسي"));
const MONEY_WORDS = new Set(stems("nis ils shekel shekels شيكل شيقل شواكل"));
const LETTER_SIZES = new Set(["xxs", "xs", "s", "m", "l", "xl", "xxl", "xxxl", "2xl", "3xl", "4xl"]);

/** For the tests: every word list, to check that no two of them claim the same word. */
export const vocabulary = () => ({ conceptOfStem, colourOfStem, STOP, NEW_WORDS, SALE_WORDS, BEST_WORDS, CHEAP_WORDS, DEAR_WORDS, SIZE_WORDS, MONEY_WORDS, CODE_WORDS });

/** One written form for a size: "38", "37.5", "XL". */
export function normSize(size: unknown): string {
  let s = asciiDigits(String(size ?? "")).trim().toUpperCase().replace(/^EU\s*/, "").replace(/\s+/g, "");
  if (s === "2XL") s = "XXL";
  if (s === "3XL") s = "XXXL";
  return s;
}

/* ───────────────────────────── The index ───────────────────────────── */

export interface CatalogVariant {
  /** The colour's name exactly as stored: it is what the product page and the cart use. */
  name: string;
  ar: string;
  en: string;
  family: string | null;
  tags: string[];
  image: string;
  /** Sizes of this colour that are in stock. */
  sizes: string[];
}

export interface CatalogItem {
  id: number;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
  brand: string;
  categoryId: number;
  subcategoryIds: number[];
  price: number;
  salePrice: number | null;
  image: string;
  variants: CatalogVariant[];
  /** True when the product really has colours to choose from (not just a single "Default"). */
  hasColours: boolean;
  /** Sizes in stock in any colour. */
  sizes: string[];
  inStock: boolean;
  createdAt: number;
  kind: Kind;
  /** Word stems of the name, colours and brand. */
  strong: Set<string>;
  /** Word stems of the description. */
  weak: Set<string>;
  text: string;
  /** The product row itself, for the shop's own row rules. Never sent anywhere. */
  raw: any;
}

export interface CatalogCategory { id: number; slug: string; ar: string; en: string; inStock: number; minPrice: number; maxPrice: number; sizes: string[] }
export interface CatalogSubcategory { id: number; categoryId: number; ar: string; en: string; inStock: number }

export interface CatalogIndex {
  at: number;
  items: CatalogItem[];
  byId: Map<number, CatalogItem>;
  categories: CatalogCategory[];
  subcategories: CatalogSubcategory[];
  rawProducts: any[];
  rawCategories: any[];
  /** How many days a piece counts as new (the admin's period, never less than a month). */
  newDays: number;
  sales: Map<number, { all: number; recent: number }>;
  categoryOfStem: Map<string, number[]>;
  subcategoryOfStem: Map<string, number[]>;
}

const stockedSizes = (inventory: unknown): string[] => {
  if (!inventory || typeof inventory !== "object") return [];
  return Object.entries(inventory as Record<string, unknown>).filter(([, qty]) => num(qty) > 0).map(([size]) => String(size).trim()).filter(Boolean);
};

const sizeOrder = (a: string, b: string): number => {
  const x = parseFloat(a), y = parseFloat(b);
  if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
  const letters = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "4XL"];
  const i = letters.indexOf(normSize(a)), j = letters.indexOf(normSize(b));
  if (i >= 0 && j >= 0) return i - j;
  return a.localeCompare(b);
};

export interface BuildOptions {
  newDays?: number;
  sales?: Map<number, { all: number; recent: number }> | Record<number, { all: number; recent: number }>;
  now?: number;
}

export function buildIndex(products: any[], categories: any[], subcategories: any[], options: BuildOptions = {}): CatalogIndex {
  const catById = new Map<number, any>(categories.map((c) => [Number(c.id), c]));
  const subById = new Map<number, any>(subcategories.filter((s) => s.isActive !== false).map((s) => [Number(s.id), s]));
  const sales = options.sales instanceof Map ? options.sales : new Map<number, { all: number; recent: number }>(Object.entries(options.sales || {}).map(([id, v]) => [Number(id), v]));

  const items: CatalogItem[] = products.map((p) => {
    const cat = catById.get(Number(p.categoryId));
    const subIds = [...new Set<number>([...(Array.isArray(p.subcategoryIds) ? p.subcategoryIds : []), ...(p.subcategoryId ? [p.subcategoryId] : [])].map(Number))].filter((id) => subById.has(id));
    const subs = subIds.map((id) => subById.get(id));
    const rawVariants: any[] = Array.isArray(p.colorVariants) ? p.colorVariants.filter((v: any) => v && typeof v === "object") : [];
    const totalStock = num(p.stockQuantity);
    const variants: CatalogVariant[] = rawVariants.map((v) => {
      const name = String(v.name || "").trim();
      const family = resolveColorFamily(String(v.colorCode || ""), name)?.key ?? null;
      let sizes = stockedSizes(v.sizeInventory);
      // A colour with sizes but no stock sheet: its sizes are available while the product is.
      if (!sizes.length && !Object.keys(v.sizeInventory || {}).length && totalStock > 0 && Array.isArray(v.sizes)) sizes = v.sizes.map(String);
      return {
        name,
        ar: translateColorName(name, "ar"),
        en: translateColorName(name, "en"),
        family,
        tags: Array.isArray(v.colorTags) ? v.colorTags.map(String) : [],
        image: String(v.mainImage || ""),
        sizes: sizes.sort(sizeOrder),
      };
    });
    let sizes = [...new Set(variants.flatMap((v) => v.sizes))];
    if (!variants.length) {
      sizes = stockedSizes(p.sizeInventory);
      if (!sizes.length && !Object.keys(p.sizeInventory || {}).length && totalStock > 0 && Array.isArray(p.sizes)) sizes = p.sizes.map(String);
    }
    const price = num(p.price);
    const discount = p.discountPrice != null && p.discountPrice !== "" ? num(p.discountPrice) : 0;
    const hasColours = variants.length > 1 || (variants.length === 1 && variants[0].name !== "Default" && variants[0].name !== "");
    const colourWords = hasColours ? variants.flatMap((v) => [v.name, v.ar, v.en, v.family || "", ...v.tags]) : [];
    // The product's own words. Its category and types are not here: a word that names one of
    // those is already read as a filter, and "high" must not find everything in "High Heels".
    const strongText = [p.name, p.nameEn, p.brand, ...colourWords].join(" ");
    const weakText = [p.description, p.descriptionEn].join(" ");
    return {
      id: Number(p.id),
      nameAr: String(p.name || "").trim(),
      nameEn: String(p.nameEn || "").trim(),
      descAr: String(p.description || "").trim(),
      descEn: String(p.descriptionEn || "").trim(),
      brand: String(p.brand || "").trim(),
      categoryId: Number(p.categoryId) || 0,
      subcategoryIds: subIds,
      price,
      salePrice: discount > 0 && discount < price ? discount : null,
      image: String(variants[0]?.image || p.mainImage || ""),
      variants,
      hasColours,
      sizes: sizes.sort(sizeOrder),
      inStock: totalStock > 0,
      createdAt: +new Date(p.createdAt || 0) || 0,
      kind: kindOf(p, categories),
      strong: new Set(stems(strongText)),
      weak: new Set(stems(weakText)),
      text: norm(`${strongText} ${weakText}`),
      raw: p,
    };
  });

  const stocked = items.filter((i) => i.inStock);
  const catInfo: CatalogCategory[] = categories.map((c) => {
    const mine = stocked.filter((i) => i.categoryId === Number(c.id));
    const prices = mine.map((i) => i.salePrice ?? i.price).filter((n) => n > 0);
    return {
      id: Number(c.id),
      slug: String(c.slug || ""),
      ar: String(c.nameAr || c.name || "").trim(),
      en: String(c.name || c.nameAr || "").trim(),
      inStock: mine.length,
      minPrice: prices.length ? Math.min(...prices) : 0,
      maxPrice: prices.length ? Math.max(...prices) : 0,
      sizes: [...new Set(mine.flatMap((i) => i.sizes))].sort(sizeOrder),
    };
  });
  const subInfo: CatalogSubcategory[] = [...subById.values()].map((s) => ({
    id: Number(s.id),
    categoryId: Number(s.categoryId),
    ar: String(s.nameAr || s.name || "").trim(),
    en: String(s.name || s.nameAr || "").trim(),
    inStock: stocked.filter((i) => i.subcategoryIds.includes(Number(s.id))).length,
  }));

  // Which words mean which category / type: its own name, plus every other word of the same
  // group ("كنادر" finds the category named "أحذية"). In a name of several words only the
  // words that name a kind of piece count ("كعب عالي" is found by "كعب", never by "عالي").
  const wordsOf = (names: unknown[]): Set<string> => {
    const all = new Set<string>();
    for (const name of names) {
      const own = stems(name).filter((s) => !STOP.has(s) && !/^\d+$/.test(s));
      const kinds = own.filter((s) => conceptOfStem.has(s));
      for (const s of own.length > 1 && kinds.length ? kinds : own) {
        all.add(s);
        const concept = conceptOfStem.get(s);
        if (concept) for (const other of conceptStems.get(concept)!) if (!STOP.has(other)) all.add(other);
      }
    }
    return all;
  };
  const put = (into: Map<string, number[]>, s: string, id: number) => {
    const list = into.get(s) || [];
    if (!list.includes(id)) list.push(id);
    into.set(s, list);
  };
  const categoryOfStem = new Map<string, number[]>();
  const subcategoryOfStem = new Map<string, number[]>();
  const categoryWords = new Map<number, Set<string>>();
  for (const c of categories) {
    const words = wordsOf([c.name, c.nameAr, c.slug]);
    categoryWords.set(Number(c.id), words);
    for (const s of words) put(categoryOfStem, s, Number(c.id));
  }
  for (const sub of subById.values()) {
    // A word that already names the parent category ("shoes" in "casual shoes") stays the category's.
    const parent = categoryWords.get(Number(sub.categoryId)) || new Set<string>();
    const words = [...wordsOf([sub.name, sub.nameAr])].filter((s) => !parent.has(s));
    for (const s of words) put(subcategoryOfStem, s, Number(sub.id));
  }

  return {
    at: options.now ?? Date.now(),
    items,
    byId: new Map(items.map((i) => [i.id, i])),
    categories: catInfo,
    subcategories: subInfo,
    rawProducts: products,
    rawCategories: categories,
    newDays: Math.max(NEW_SEASON_MIN_DAYS, Math.min(90, num(options.newDays) || NEW_SEASON_MIN_DAYS)),
    sales,
    categoryOfStem,
    subcategoryOfStem,
  };
}

/* ───────────────────────────── Understanding a request ───────────────────────────── */

export type SortBy = "relevance" | "newest" | "price_low" | "price_high" | "best_selling";

export interface SearchArgs {
  query?: string;
  category?: string;
  color?: string;
  size?: string;
  minPrice?: number;
  maxPrice?: number;
  onSale?: boolean;
  newOnly?: boolean;
  sort?: SortBy;
  page?: number;
  limit?: number;
}

export interface SearchPlan {
  categoryIds: number[];
  subcategoryIds: number[];
  colour: string | null;
  size: string | null;
  minPrice: number;
  maxPrice: number;
  onSale: boolean;
  newOnly: boolean;
  sort: SortBy;
  /** Each free word of the request with the other words that mean the same. */
  groups: { word: string; stems: Set<string> }[];
  page: number;
  limit: number;
  /** False when the text held nothing about shopping (a greeting, a policy question...). */
  shopping: boolean;
}

const colourFamilyOf = (text: string): string | null => {
  const parts = stems(text);
  for (const s of parts) if (colourOfStem.has(s)) return colourOfStem.get(s)!;
  return text.trim() ? getColorFamily(text)?.key ?? null : null;
};

const SIZE_NAMES: Record<string, string> = { small: "S", medium: "M", large: "L", xlarge: "XL", xsmall: "XS", سمول: "S", صغير: "S", ميديوم: "M", وسط: "M", لارج: "L", كبير: "L" };
const EXTRA = new Set(["x", "extra", "اكس", "اكسترا"]);
const DOUBLE = new Set(["xx", "double", "دبل", "دوبل"]);

/** "large", "اكس لارج", "دبل اكس لارج" → the letter size, and how many words it took. */
function sizeByName(word: string, next?: string, afterNext?: string): { size: string; used: number } | null {
  if (DOUBLE.has(word) && next && EXTRA.has(next) && afterNext && SIZE_NAMES[afterNext] === "L") return { size: "XXL", used: 3 };
  if (EXTRA.has(word) && next && SIZE_NAMES[next]) {
    const base = SIZE_NAMES[next];
    return base === "L" ? { size: "XL", used: 2 } : base === "S" ? { size: "XS", used: 2 } : null;
  }
  // "صغير / كبير / وسط" are everyday words: they only mean a size right after "مقاس".
  return SIZE_NAMES[word] && !["صغير", "كبير", "وسط"].includes(word) ? { size: SIZE_NAMES[word], used: 1 } : null;
}

const isSizeToken = (t: string): boolean => LETTER_SIZES.has(t) || /^(3[4-9]|4[0-6])(\.5)?$/.test(t);

/**
 * Turns what was asked (the model's tool arguments, or the customer's own words) into exact
 * filters. Category, colour, size, price and "new / on sale / best selling" are recognised
 * wherever they were written; whatever words are left are searched in the products' text.
 */
export function planSearch(index: CatalogIndex, args: SearchArgs = {}): SearchPlan {
  const plan: SearchPlan = {
    categoryIds: [], subcategoryIds: [], colour: null, size: null,
    minPrice: Math.max(0, num(args.minPrice)), maxPrice: Math.max(0, num(args.maxPrice)),
    onSale: args.onSale === true, newOnly: args.newOnly === true,
    sort: (["relevance", "newest", "price_low", "price_high", "best_selling"] as SortBy[]).includes(args.sort as SortBy) ? (args.sort as SortBy) : "relevance",
    groups: [], page: Math.max(1, Math.min(20, Math.floor(num(args.page)) || 1)), limit: Math.max(1, Math.min(8, Math.floor(num(args.limit)) || 6)),
    shopping: false,
  };

  const addTaxonomy = (s: string): boolean => {
    const subs = index.subcategoryOfStem.get(s);
    const cats = index.categoryOfStem.get(s);
    if (subs?.length) { for (const id of subs) if (!plan.subcategoryIds.includes(id)) plan.subcategoryIds.push(id); }
    if (cats?.length) { for (const id of cats) if (!plan.categoryIds.includes(id)) plan.categoryIds.push(id); }
    return !!(subs?.length || cats?.length);
  };

  const understood = (s: string): boolean =>
    conceptOfStem.has(s) || colourOfStem.has(s) || index.categoryOfStem.has(s) || index.subcategoryOfStem.has(s) ||
    NEW_WORDS.has(s) || SALE_WORDS.has(s) || BEST_WORDS.has(s) || CHEAP_WORDS.has(s) || DEAR_WORDS.has(s) || SIZE_WORDS.has(s) || STOP.has(s);

  const leftover: string[] = [];
  const read = (text: string) => {
    const words = tokens(text);
    for (let i = 0; i < words.length; i++) {
      let word = words[i];
      let s = stem(word);
      // "لعرس", "بالأسود", "وكعب": a joined-on "for / in / and" is dropped when what is left is a known word.
      if (!understood(s) && word.length > 3 && /^[وبلفك]/.test(word) && understood(stem(word.slice(1)))) {
        word = word.slice(1);
        s = stem(word);
      }
      const next = words[i + 1];

      // "تحت 150", "under 200 nis", "أقل من 100"
      const priceWord = MAX_PRICE_WORDS.has(s) ? "max" : MIN_PRICE_WORDS.has(s) ? "min" : null;
      if (priceWord) {
        let j = i + 1;
        if (words[j] && ["من", "than", "عن", "to"].includes(words[j])) j++;
        const amount = words[j] && /^\d+(\.\d+)?$/.test(words[j]) ? parseFloat(words[j]) : NaN;
        if (Number.isFinite(amount) && amount >= 10) {
          if (priceWord === "max") plan.maxPrice = amount; else plan.minPrice = amount;
          i = j;
          if (words[i + 1] && MONEY_WORDS.has(stem(words[i + 1]))) i++;
          continue;
        }
        // No amount after it: the word may still mean "cheapest" or "best selling" below.
      }
      // "مقاس 38", "size M", "مقاس لارج"
      if (SIZE_WORDS.has(s)) {
        const named = next ? sizeByName(next, words[i + 2], words[i + 3]) ?? (SIZE_NAMES[next] ? { size: SIZE_NAMES[next], used: 1 } : null) : null;
        if (named) { plan.size = named.size; i += named.used; }
        else if (next && isSizeToken(next)) { plan.size = normSize(next); i++; }
        continue;
      }
      // "38" or "xl" alone; a number followed by a currency is a budget, not a size
      if (/^\d+(\.\d+)?$/.test(word)) {
        const value = parseFloat(word);
        if (next && MONEY_WORDS.has(stem(next)) && value >= 10) { plan.maxPrice = plan.maxPrice || value; i++; continue; }
        if (isSizeToken(word) && !plan.size) plan.size = normSize(word);
        continue;
      }
      if (LETTER_SIZES.has(word) && word.length > 1 && !plan.size) { plan.size = normSize(word); continue; }
      const named = sizeByName(word, next, words[i + 2]);
      if (named && !plan.size) { plan.size = named.size; i += named.used - 1; continue; }
      if (MONEY_WORDS.has(s)) continue;

      if (NEW_WORDS.has(s)) { plan.newOnly = true; continue; }
      // "كود خصم" / "discount code" is a question about codes, not a request for discounted pieces.
      if (SALE_WORDS.has(s)) { if (!words.some((w) => CODE_WORDS.has(stem(w)))) plan.onSale = true; continue; }
      if (BEST_WORDS.has(s)) { if (plan.sort === "relevance") plan.sort = "best_selling"; continue; }
      if (CHEAP_WORDS.has(s)) { plan.sort = "price_low"; continue; }
      if (DEAR_WORDS.has(s)) { plan.sort = "price_high"; continue; }
      if (colourOfStem.has(s) && !plan.colour) { plan.colour = colourOfStem.get(s)!; continue; }
      if (addTaxonomy(s)) continue;
      // "عرس" has no type of its own in this shop, but "سهرة" does: a related word's type counts.
      const related = (RELATED[conceptOfStem.get(s) || ""] || []).flatMap((concept) => [...conceptStems.get(concept)!]);
      if (related.some((other) => addTaxonomy(other))) continue;
      if (STOP.has(s) || s.length < 2 || priceWord) continue;
      leftover.push(word);
    }
  };

  if (args.category) read(String(args.category).slice(0, 80));
  if (args.query) read(String(args.query).slice(0, 200));
  if (args.color) plan.colour = colourFamilyOf(String(args.color).slice(0, 40)) ?? plan.colour;
  if (args.size) plan.size = normSize(String(args.size).slice(0, 10)) || plan.size;

  // "casual shoes": a type and its own category were both named, so the type is what is meant.
  // A type from another category than the one named ("dresses and heels") keeps both.
  if (plan.subcategoryIds.length && plan.categoryIds.length) {
    const parentOf = (id: number) => index.subcategories.find((sub) => sub.id === id)?.categoryId ?? -1;
    const narrowed = plan.subcategoryIds.filter((id) => plan.categoryIds.includes(parentOf(id)));
    if (narrowed.length) {
      const covered = new Set(narrowed.map(parentOf));
      plan.subcategoryIds = narrowed;
      plan.categoryIds = plan.categoryIds.filter((id) => !covered.has(id));
    }
  }

  const seen = new Set<string>();
  for (const word of leftover) {
    const s = stem(word);
    if (seen.has(s)) continue;
    seen.add(s);
    const group = new Set<string>([s]);
    const concept = conceptOfStem.get(s);
    if (concept) {
      for (const other of conceptStems.get(concept)!) group.add(other);
      for (const related of RELATED[concept] || []) for (const other of conceptStems.get(related)!) group.add(other);
    }
    plan.groups.push({ word, stems: group });
  }
  plan.groups = plan.groups.slice(0, 6);

  plan.shopping = !!(
    plan.categoryIds.length || plan.subcategoryIds.length || plan.colour || plan.size || plan.minPrice || plan.maxPrice ||
    plan.onSale || plan.newOnly || plan.sort !== "relevance" || plan.groups.some((g) => conceptOfStem.has(stem(g.word)))
  );
  return plan;
}

/* ───────────────────────────── Searching ───────────────────────────── */

export interface Hit { item: CatalogItem; variant: CatalogVariant | null }

export interface SearchResult {
  hits: Hit[];
  /** How many products match in all (the hits are one page of them). */
  total: number;
  /** Filters that had to be dropped to find anything, in the order they were dropped. */
  dropped: ("size" | "colour" | "price" | "new" | "sale" | "subcategory" | "words")[];
  /** Asked-for words no shown product mentions. */
  missingWords: string[];
  listingUrl: string;
  plan: SearchPlan;
}

const salesScore = (index: CatalogIndex, id: number): number => {
  const s = index.sales.get(id);
  return s ? s.all + s.recent * 2 : 0;
};

const variantMatches = (v: CatalogVariant, family: string): boolean => v.family === family || v.tags.includes(family);

const DEDICATED: Record<string, string> = { dresses: "/dresses", shoes: "/shoes", clothes: "/clothes" };

/** The shop page that lists what a search was about, with the same filters applied. */
export function listingUrl(index: CatalogIndex, plan: SearchPlan): string {
  const cat = plan.categoryIds.length === 1 ? index.categories.find((c) => c.id === plan.categoryIds[0]) : undefined;
  const sub = plan.subcategoryIds.length === 1 ? index.subcategories.find((s) => s.id === plan.subcategoryIds[0]) : undefined;
  const parent = cat || (sub ? index.categories.find((c) => c.id === sub.categoryId) : undefined);
  let base = parent ? DEDICATED[parent.slug] ?? `/category/${encodeURIComponent(parent.slug)}` : plan.onSale ? "/sales" : "/shop";
  if (!parent && plan.onSale) base = "/sales";
  const params = new URLSearchParams();
  if (sub && parent) params.set("sub", String(sub.id));
  if (plan.colour) params.set("color", plan.colour);
  if (plan.size) params.set("size", plan.size);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

function filterOnce(index: CatalogIndex, plan: SearchPlan, now: number): { hit: Hit; matched: number; score: number }[] {
  const since = now - index.newDays * DAY;
  const out: { hit: Hit; matched: number; score: number }[] = [];
  for (const item of index.items) {
    if (!item.inStock) continue;
    if (plan.subcategoryIds.length || plan.categoryIds.length) {
      const inType = item.subcategoryIds.some((id) => plan.subcategoryIds.includes(id));
      if (!inType && !plan.categoryIds.includes(item.categoryId)) continue;
    }
    const price = item.salePrice ?? item.price;
    if (plan.maxPrice > 0 && price > plan.maxPrice) continue;
    if (plan.minPrice > 0 && price < plan.minPrice) continue;
    if (plan.onSale && item.salePrice == null) continue;
    if (plan.newOnly && item.createdAt < since) continue;

    // Colour and size are checked together: "black in 38" needs the black one to have a 38.
    let variant: CatalogVariant | null = null;
    if (plan.colour && !item.hasColours) {
      // A piece with no colours to choose from: its colour is whatever its name says ("شنطة سوداء").
      const words = stemsOfColour.get(plan.colour);
      if (!words || ![...words].some((s) => item.strong.has(s))) continue;
      if (plan.size && !item.sizes.some((s) => normSize(s) === plan.size)) continue;
    } else if (plan.colour) {
      const inColour = item.variants.filter((v) => variantMatches(v, plan.colour!));
      if (!inColour.length) continue;
      variant = plan.size ? inColour.find((v) => v.sizes.some((s) => normSize(s) === plan.size)) ?? null : inColour.find((v) => v.sizes.length > 0) ?? inColour[0];
      if (!variant) continue;
    } else if (plan.size) {
      if (!item.sizes.some((s) => normSize(s) === plan.size)) continue;
      variant = item.variants.find((v) => v.sizes.some((s) => normSize(s) === plan.size)) ?? null;
    }

    let matched = 0, score = 0;
    for (const group of plan.groups) {
      let best = 0;
      for (const s of group.stems) {
        if (item.strong.has(s)) { best = 4; break; }
        if (item.weak.has(s)) best = Math.max(best, 1.5);
      }
      if (!best && group.word.length >= 4 && item.text.includes(norm(group.word))) best = 1;
      if (best) { matched++; score += best; }
    }
    if (plan.groups.length && !matched) continue;
    out.push({ hit: { item, variant }, matched, score });
  }
  return out;
}

export function runSearch(index: CatalogIndex, plan: SearchPlan, now = Date.now()): SearchResult {
  const base: Omit<SearchResult, "hits" | "total" | "dropped" | "missingWords"> = { listingUrl: listingUrl(index, plan), plan };
  const noFilters = !plan.categoryIds.length && !plan.subcategoryIds.length && !plan.colour && !plan.size && !plan.minPrice && !plan.maxPrice && !plan.onSale && !plan.groups.length;

  // "What's new?" with nothing else asked: exactly the home page's New Arrivals row.
  if (noFilters && plan.newOnly && plan.sort !== "price_low" && plan.sort !== "price_high") {
    const since = now - index.newDays * DAY;
    const row = pickNewSeason(index.rawProducts, plan.limit, index.newDays, now, plan.page - 1, plan.limit);
    const hits = row.map((p: any) => index.byId.get(Number(p.id))).filter((i): i is CatalogItem => !!i).map((item) => ({ item, variant: null }));
    if (hits.length) {
      return { ...base, hits, total: index.items.filter((i) => i.inStock && i.createdAt >= since).length, dropped: [], missingWords: [] };
    }
  }
  // "What sells best?" with nothing else asked: exactly the shop's best-seller rule.
  if (noFilters && !plan.newOnly && plan.sort === "best_selling" && plan.page === 1) {
    const ranked = index.items
      .filter((i) => i.inStock && salesScore(index, i.id) > 0)
      .map((i) => ({ p: i.raw, score: salesScore(index, i.id) }))
      .sort((a, b) => b.score - a.score || +new Date(b.p.createdAt || 0) - +new Date(a.p.createdAt || 0));
    const row = pickBestSellers(ranked, plan.limit);
    const hits = row.map((p: any) => index.byId.get(Number(p.id))).filter((i): i is CatalogItem => !!i).map((item) => ({ item, variant: null }));
    if (hits.length) return { ...base, hits, total: ranked.length, dropped: [], missingWords: [] };
  }

  let found = filterOnce(index, plan, now);
  const dropped: SearchResult["dropped"] = [];
  let used = plan;

  if (!found.length) {
    // Nothing fits everything that was asked. Find what is closest, and say what was let go.
    const relax: [SearchResult["dropped"][number], (p: SearchPlan) => SearchPlan, boolean][] = [
      ["size", (p) => ({ ...p, size: null }), !!plan.size],
      ["colour", (p) => ({ ...p, colour: null }), !!plan.colour],
      ["price", (p) => ({ ...p, minPrice: 0, maxPrice: 0 }), plan.minPrice > 0 || plan.maxPrice > 0],
      ["new", (p) => ({ ...p, newOnly: false, sort: p.sort === "relevance" ? "newest" : p.sort }), plan.newOnly],
      ["sale", (p) => ({ ...p, onSale: false }), plan.onSale],
      ["subcategory", (p) => ({ ...p, subcategoryIds: [], categoryIds: [...new Set([...p.categoryIds, ...index.subcategories.filter((s) => p.subcategoryIds.includes(s.id)).map((s) => s.categoryId)])] }), plan.subcategoryIds.length > 0],
      ["words", (p) => ({ ...p, groups: [] }), plan.groups.length > 0 && (plan.categoryIds.length > 0 || plan.subcategoryIds.length > 0)],
    ];
    const active = relax.filter((r) => r[2]);
    for (const [name, change] of active) {
      const attempt = filterOnce(index, change(plan), now);
      if (attempt.length) { found = attempt; dropped.push(name); used = change(plan); break; }
    }
    if (!found.length) {
      let current = plan;
      for (const [name, change] of active) {
        current = change(current);
        dropped.push(name);
        const attempt = filterOnce(index, current, now);
        if (attempt.length) { found = attempt; used = current; break; }
      }
      if (!found.length) dropped.length = 0;
    }
  }

  const bySales = (a: Hit, b: Hit) => salesScore(index, b.item.id) - salesScore(index, a.item.id) || b.item.createdAt - a.item.createdAt || b.item.id - a.item.id;
  const priceOf = (h: Hit) => h.item.salePrice ?? h.item.price;
  const sort = used.newOnly && used.sort === "relevance" ? "newest" : used.sort;
  found.sort((a, b) => {
    if (sort === "newest") return b.hit.item.createdAt - a.hit.item.createdAt || b.hit.item.id - a.hit.item.id;
    if (sort === "price_low") return priceOf(a.hit) - priceOf(b.hit) || bySales(a.hit, b.hit);
    if (sort === "price_high") return priceOf(b.hit) - priceOf(a.hit) || bySales(a.hit, b.hit);
    if (sort === "best_selling") return bySales(a.hit, b.hit);
    return b.matched - a.matched || b.score - a.score || bySales(a.hit, b.hit);
  });

  const start = (plan.page - 1) * plan.limit;
  const hits = found.slice(start, start + plan.limit).map((f) => f.hit);
  const shownMatches = found.slice(start, start + plan.limit);
  const missingWords = used.groups
    .filter((group) => !shownMatches.some((f) => [...group.stems].some((s) => f.hit.item.strong.has(s) || f.hit.item.weak.has(s)) || f.hit.item.text.includes(norm(group.word))))
    .map((group) => group.word);
  return { ...base, listingUrl: listingUrl(index, used), hits, total: found.length, dropped, missingWords };
}

/* ───────────────────────────── One product ───────────────────────────── */

export const nameOf = (item: CatalogItem, lang: "ar" | "en"): string => (lang === "en" ? item.nameEn || item.nameAr : item.nameAr || item.nameEn);

/** Where a product opens, on the colour that was asked for when there is one. */
export function productUrl(item: CatalogItem, variant?: CatalogVariant | null): string {
  return variant && item.hasColours && variant.name ? productHrefById(item.id, variant.name) : `/product/${item.id}`;
}

export interface ProductCard { id: number; name: string; price: number; salePrice: number | null; image: string; url: string }

/**
 * Product numbers a customer quotes in a message. The product number is the product's id —
 * the number shown (and copied) on every product page.
 *
 * Explicit forms: "#245", "رقم المنتج 245", "المنتج رقم 245", "كود القطعة 245", "موديل 245",
 * "product 245", "product no. 245", "item #245", or a pasted product link (/product/245).
 * A plain "رقم 245" / "#245" is a product number only when orders are not being talked about
 * (then it is an order number). A message that is only a number is not explicit: it may be a
 * size or a price, so it is returned with explicit = false for the AI to weigh.
 * Only numbers that are real products are returned (at most 3).
 */
export function quotedProductNumbers(
  index: CatalogIndex,
  message: string,
  orderTalk: boolean,
): { ids: number[]; explicit: boolean } {
  const text = asciiDigits(String(message ?? ""))
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .slice(0, 600);
  const found: number[] = [];
  const collect = (re: RegExp) => {
    for (const m of Array.from(text.matchAll(re))) {
      const id = parseInt(m[1], 10);
      if (Number.isInteger(id) && id > 0 && index.byId.has(id) && !found.includes(id)) found.push(id);
    }
  };
  const PIECE = "(?:ال)?(?:منتج|قطعه|موديل|صنف)";
  collect(/\/product\/(\d{1,7})(?!\d)/g);
  collect(new RegExp(`(?:رقم|كود)\\s*${PIECE}\\s*[:#]?\\s*(\\d{1,7})(?!\\d)`, "g"));
  collect(new RegExp(`${PIECE}\\s*(?:رقم|كود)?\\s*[:#]?\\s*(\\d{1,7})(?![\\d.])(?!\\s*(?:شيكل|شيقل|₪|nis|ils))`, "g"));
  collect(/(?:^|[^a-z])(?:product|item|model)\s*(?:no\.?|number|num|code|id)?\s*[:#.]?\s*(\d{1,7})(?!\d)/g);
  if (!orderTalk) {
    collect(/#\s*(\d{1,7})(?!\d)/g);
    collect(/(?:^|[^\p{L}])(?:رقم|كود|code|no\.|number)\s*[:#]?\s*(\d{1,7})(?!\d)/gu);
  }
  if (found.length) return { ids: found.slice(0, 3), explicit: true };
  const lone = /^\s*(\d{1,7})\s*$/.exec(text);
  if (lone && !orderTalk) {
    const id = parseInt(lone[1], 10);
    if (index.byId.has(id)) return { ids: [id], explicit: false };
  }
  return { ids: [], explicit: false };
}

export function toCard(hit: Hit, lang: "ar" | "en"): ProductCard {
  const { item, variant } = hit;
  return { id: item.id, name: nameOf(item, lang), price: item.price, salePrice: item.salePrice, image: (variant?.image || item.image), url: productUrl(item, variant) };
}

/** What the model is told about a product in a list. Short on purpose. */
export function toBrief(index: CatalogIndex, hit: Hit, lang: "ar" | "en", now = Date.now(), everyColour = false): Record<string, unknown> {
  const { item, variant } = hit;
  const cat = index.categories.find((c) => c.id === item.categoryId);
  const out: Record<string, unknown> = { id: item.id, name: nameOf(item, lang), category: cat ? (lang === "en" ? cat.en : cat.ar) : undefined, price: item.salePrice ?? item.price };
  if (item.salePrice != null) out.priceBeforeDiscount = item.price;
  if (item.hasColours) out.colours = item.variants.map((v) => (lang === "en" ? v.en : v.ar)).slice(0, 8);
  if (variant && item.hasColours) { out.shownColour = lang === "en" ? variant.en : variant.ar; out.sizesInThisColour = variant.sizes.slice(0, 14); }
  else if (item.sizes.length) out.sizesInStock = item.sizes.slice(0, 14);
  // When the exact colour-and-size asked for is not there, the model needs to see what is:
  // "no 38 in red, but black has it".
  if (everyColour && item.hasColours) out.sizesByColour = Object.fromEntries(item.variants.slice(0, 8).map((v) => [lang === "en" ? v.en : v.ar, v.sizes.slice(0, 14)]));
  if (item.createdAt >= now - index.newDays * DAY) out.isNew = true;
  return out;
}

/** Everything a customer may know about one product. */
export function describeProduct(index: CatalogIndex, id: number, lang: "ar" | "en", now = Date.now()): Record<string, unknown> | null {
  const item = index.byId.get(Number(id));
  if (!item) return null;
  const cat = index.categories.find((c) => c.id === item.categoryId);
  const subs = index.subcategories.filter((s) => item.subcategoryIds.includes(s.id));
  const description = (lang === "en" ? item.descEn || item.descAr : item.descAr || item.descEn).replace(/\s+/g, " ").slice(0, 700);
  const out: Record<string, unknown> = {
    id: item.id,
    productNumber: item.id,
    name: nameOf(item, lang),
    category: cat ? (lang === "en" ? cat.en : cat.ar) : undefined,
    subcategories: subs.map((s) => (lang === "en" ? s.en : s.ar)),
    price: item.salePrice ?? item.price,
    availability: item.inStock ? "in_stock" : "sold_out",
    description,
  };
  if (item.brand) out.brand = item.brand;
  if (item.salePrice != null) { out.priceBeforeDiscount = item.price; out.discountPercent = Math.round((1 - item.salePrice / item.price) * 100); }
  if (item.hasColours) out.colours = item.variants.map((v) => ({ colour: lang === "en" ? v.en : v.ar, sizesInStock: v.sizes, soldOut: v.sizes.length === 0 && item.sizes.length > 0 ? true : undefined }));
  else if (item.sizes.length) out.sizesInStock = item.sizes;
  if (item.createdAt >= now - index.newDays * DAY) out.isNew = true;
  return out;
}

/** The colour of a product a customer means by "black", "الأسود", "Jet Black"... */
export function findVariant(item: CatalogItem, colour: string | null | undefined): CatalogVariant | null {
  if (!item.hasColours) return item.variants[0] ?? null;
  const wanted = norm(colour);
  if (!wanted) return null;
  const exact = item.variants.find((v) => [v.name, v.ar, v.en].some((n) => norm(n) === wanted));
  if (exact) return exact;
  const family = colourFamilyOf(String(colour));
  return (family && item.variants.find((v) => variantMatches(v, family))) || null;
}

/** Pieces of other kinds that make an outfit with this one: the product page's own rule. */
export function completeLook(index: CatalogIndex, id: number, limit = 6): Hit[] {
  const item = index.byId.get(Number(id));
  if (!item) return [];
  const ranked = [...index.sales.entries()].sort((a, b) => (b[1].all + b[1].recent * 2) - (a[1].all + a[1].recent * 2)).slice(0, 40).map(([pid]) => pid);
  const picks: any[] = completeTheLook(item.raw, index.rawProducts, index.rawCategories, ranked, limit);
  return picks.map((p) => index.byId.get(Number(p.id))).filter((i): i is CatalogItem => !!i && i.inStock).map((i) => ({ item: i, variant: null }));
}

/** A short map of the shop for the model: what is sold, how much of it, in which sizes and prices. */
export function catalogMap(index: CatalogIndex, lang: "ar" | "en"): string {
  const lines: string[] = [];
  for (const c of index.categories) {
    if (!c.inStock) continue;
    const subs = index.subcategories.filter((s) => s.categoryId === c.id && s.inStock > 0).map((s) => (lang === "en" ? s.en : s.ar));
    lines.push(`- ${lang === "en" ? c.en : c.ar}: ${c.inStock} product${c.inStock === 1 ? "" : "s"}, ₪${c.minPrice}–₪${c.maxPrice}${c.sizes.length ? `, sizes ${c.sizes.slice(0, 16).join(" ")}` : ""}${subs.length ? `; types: ${subs.join(", ")}` : ""}`);
  }
  return lines.join("\n") || "(the catalogue is empty right now)";
}
