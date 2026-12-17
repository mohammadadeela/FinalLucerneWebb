import { COLOR_FAMILIES, getColorFamily, translateColorName } from "@/lib/colorFamilies";

/**
 * The shop's product search. It reads everything a customer may type: words from the
 * name or the description ("كعب 7 سم", "فستان ساتان طويل"), colours, sizes ("مقاس 38"),
 * prices ("تحت 200", "100-200", "₪150"), the product number ("#245"), categories,
 * brands, both languages at once, Arabic spelling variants (أ/ا, ة/ه, ى/ي), Arabic-Indic
 * digits, words in any order, words still being typed, and small typos.
 *
 * Results that match every word come first, best first; when nothing matches every word,
 * the closest products are returned and marked as such (exact: false).
 */

/* ── text ──────────────────────────────────────────────────────────────────── */

// Arabic letter forms that mean the same letter, the tatweel, the Arabic decimal mark,
// Arabic-Indic and Persian digits, and the short vowel marks (removed).
const CHAR_MAP: Record<string, string> = {
  "\u0623": "\u0627", // أ → ا
  "\u0625": "\u0627", // إ → ا
  "\u0622": "\u0627", // آ → ا
  "\u0671": "\u0627", // ٱ → ا
  "\u0649": "\u064A", // ى → ي
  "\u0629": "\u0647", // ة → ه
  "\u0624": "\u0648", // ؤ → و
  "\u0626": "\u064A", // ئ → ي
  "\u0621": "", // ء
  "\u0640": "", // tatweel
  "\u066B": ".", // Arabic decimal mark
};
const CHARS =
  /[\u0621-\u0626\u0629\u0640\u0649\u066B\u0671\u0660-\u0669\u06F0-\u06F9\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED]/g;
const mapChar = (c: string) => {
  const mapped = CHAR_MAP[c];
  if (mapped !== undefined) return mapped;
  const code = c.charCodeAt(0);
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
  if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
  if (code >= 0x0621 && code <= 0x0626) return c; // the plain letters in that range stay
  return ""; // a vowel mark
};

/** Lower case, Arabic letter forms unified, digits as 0-9, numbers apart from words ("7سم" → "7 سم"). */
function unifyLoose(input: unknown): string {
  return String(input ?? "")
    .toLowerCase()
    .replace(CHARS, mapChar)
    .replace(/\d(?=[^\d\s.,])|[^\d\s.,](?=\d)/g, "$& ");
}

/** The same with symbols kept and spaces tidied (for reading prices, sizes and numbers in a query). */
function unify(input: unknown): string {
  return unifyLoose(input).replace(/\s+/g, " ").trim();
}

/** Words only: everything that is not a letter or a number becomes a space (7.5 stays). */
export function normalizeText(input: unknown): string {
  return unifyLoose(input)
    .replace(/(\d)[.,](?=\d)/g, "$1\u0001")
    .replace(/[^\p{L}\p{N}\u0001]+/gu, " ")
    .replace(/\u0001/g, ".")
    .trim();
}

const ARABIC = /[\u0621-\u064A]/;
const NUMBER = /^\d+(?:\.\d+)?$/;

/** The word without the article and the small words glued to it: الكعب، بالجلد، للبنات، بكعب. */
function core(word: string): string {
  if (!ARABIC.test(word)) return word;
  const m = /^(?:[وف]?(?:[بكل]?ال|لل))(.+)$/.exec(word);
  if (m && m[1].length >= 2) return m[1];
  return word;
}

const stemCache = new Map<string, string[]>();
function stems(word: string): string[] {
  let out = stemCache.get(word);
  if (!out) {
    out = makeStems(word);
    if (stemCache.size > 50000) stemCache.clear();
    stemCache.set(word, out);
  }
  return out;
}

function makeStems(word: string): string[] {
  if (NUMBER.test(word)) return [word];
  const out: string[] = [word];
  const add = (w: string) => {
    if (w.length >= 2 && !out.includes(w)) out.push(w);
  };
  if (ARABIC.test(word)) {
    const c = core(word);
    add(c);
    // بكعب → كعب، ولون → لون (as an extra form only)
    if (c === word && word.length >= 4 && /^[وبل]/.test(word)) add(word.slice(1));
    for (const w of [...out]) {
      if (w.length >= 5 && /(?:ات|ين|ون)$/.test(w)) add(w.slice(0, -2));
      if (w.length >= 4 && w.endsWith("ه")) add(w.slice(0, -1));
    }
  } else {
    if (word.length > 4 && word.endsWith("ies")) add(word.slice(0, -3) + "y");
    else if (word.length > 4 && /(?:sses|shes|ches|xes|zes)$/.test(word)) add(word.slice(0, -2));
    else if (word.length > 3 && word.endsWith("s") && !/(?:ss|us|is)$/.test(word)) add(word.slice(0, -1));
  }
  return out;
}

interface Tok {
  w: string;
  s: string[];
}

/** The words of texts that are already normalized. */
function wordsOf(normalized: string[]): Tok[] {
  const seen = new Set<string>();
  const out: Tok[] = [];
  for (const text of normalized) {
    for (const w of text.split(" ")) {
      if (!w || seen.has(w)) continue;
      seen.add(w);
      out.push({ w, s: stems(w) });
    }
  }
  return out;
}

function toTokens(texts: unknown[]): Tok[] {
  return wordsOf(texts.map(normalizeText));
}

/* ── words that mean the same thing ────────────────────────────────────────── */

const CONCEPTS: string[][] = [
  // shoes
  ["shoe", "shoes", "footwear", "حذاء", "احذيه", "جزمه", "جزم", "كندره", "كنادر", "شوز", "شوزات", "صباط", "صبابيط"],
  ["heel", "heels", "heeled", "كعب", "كعوب", "هيلز"],
  ["sandal", "sandals", "صندل", "صنادل", "صندال"],
  ["slipper", "slippers", "slide", "slides", "شبشب", "شباشب", "شحاطه", "شحاطات"],
  ["boot", "boots", "booties", "بوت", "بوط", "بوتات", "بواط"],
  ["sneaker", "sneakers", "trainer", "trainers", "sport", "sports", "سنيكرز", "سنيكر", "كوتشي", "رياضي", "رياضيه", "سبورت"],
  ["flat", "flats", "ballerina", "ballet", "باليرينا", "فلات", "مسطح", "مسطحه"],
  ["platform", "بلاتفورم"],
  ["loafer", "loafers", "moccasin", "moccasins", "لوفر", "موكاسان", "مكاسين"],
  ["wedge", "wedges", "ويدج"],
  ["stiletto", "stilettos", "pump", "pumps", "ستيليتو", "ستلتو"],
  // clothes
  ["dress", "dresses", "gown", "gowns", "فستان", "فساتين", "فسطان", "فسطين", "روب"],
  ["abaya", "abayas", "عبايه", "عبايات", "عباءه", "عباءات"],
  ["jilbab", "جلباب", "جلابيب", "جلابيه", "جلابيات"],
  ["kaftan", "caftan", "قفطان", "كفتان"],
  ["blouse", "blouses", "top", "tops", "shirt", "shirts", "tshirt", "بلوزه", "بلوزات", "بلايز", "قميص", "قمصان", "توب", "تيشيرت", "تيشيرتات"],
  ["skirt", "skirts", "تنوره", "تنانير", "تنورات", "جيبه", "جيبات"],
  ["pants", "pant", "trousers", "trouser", "بنطلون", "بنطلونات", "بنطال", "بناطيل", "سروال"],
  ["jeans", "jean", "denim", "جينز", "دنيم"],
  ["jacket", "jackets", "blazer", "blazers", "جاكيت", "جاكيتات", "جاكيته", "جاكت", "بليزر"],
  ["coat", "coats", "trench", "معطف", "معاطف", "كوت", "بالطو"],
  ["set", "sets", "suit", "suits", "outfit", "طقم", "اطقم", "سيت", "بدله", "بدلات", "تايير"],
  ["cardigan", "sweater", "sweaters", "jumper", "knit", "knitwear", "كارديجان", "كارديغان", "تريكو", "كنزه", "كنزات", "بلوفر", "سويتر"],
  ["hoodie", "hoodies", "sweatshirt", "هودي"],
  ["pajama", "pajamas", "pyjama", "pyjamas", "بيجامه", "بيجامات", "منامه"],
  ["scarf", "scarves", "shawl", "hijab", "شال", "شالات", "حجاب", "ايشارب", "لفحه", "طرحه"],
  ["bag", "bags", "handbag", "handbags", "purse", "purses", "clutch", "tote", "حقيبه", "حقائب", "شنطه", "شنط", "جزدان", "كلتش"],
  ["wallet", "wallets", "محفظه", "محافظ"],
  ["belt", "belts", "حزام", "احزمه", "قشاط", "قشط", "اقشطه"],
  ["accessory", "accessories", "jewelry", "jewellery", "اكسسوار", "اكسسوارات", "مجوهرات"],
  ["necklace", "necklaces", "عقد", "قلاده", "سنسال", "سلسال"],
  ["earring", "earrings", "حلق", "اقراط", "قرط"],
  ["bracelet", "bracelets", "اسواره", "اساور", "سواره"],
  ["ring", "rings", "خاتم", "خواتم"],
  ["watch", "watches", "ساعه", "ساعات"],
  ["sunglasses", "glasses", "نظاره", "نظارات"],
  // materials
  ["leather", "جلد", "جلدي", "جلديه"],
  ["suede", "شمواه", "شامواه", "شاموا", "سويد"],
  ["satin", "ساتان", "ستان"],
  ["lace", "دانتيل", "دانتال"],
  ["tulle", "تول"],
  ["silk", "حرير", "حريري"],
  ["cotton", "قطن", "قطني", "قطنيه"],
  ["linen", "كتان"],
  ["chiffon", "شيفون"],
  ["velvet", "مخمل", "قطيفه"],
  ["wool", "woolen", "صوف", "صوفي", "صوفيه"],
  ["crepe", "كريب"],
  ["sequin", "sequins", "glitter", "ترتر", "لامع", "لامعه"],
  ["pearl", "pearls", "لولو"],
  ["patent", "لميع", "فارنيش"],
  // occasions and style
  ["evening", "party", "soiree", "سهره", "سهرات", "سواريه", "حفله", "حفلات", "مناسبه", "مناسبات"],
  ["wedding", "bridal", "bride", "عرس", "اعراس", "زفاف", "عروس", "خطوبه"],
  ["casual", "daily", "everyday", "كاجوال", "كجوال", "يومي", "يوميه"],
  ["formal", "classic", "elegant", "رسمي", "رسميه", "كلاسيك", "كلاسيكي", "كلاسيكيه", "انيق", "انيقه"],
  ["summer", "صيفي", "صيفيه", "صيف"],
  ["winter", "شتوي", "شتويه", "شتا"],
  ["modest", "محتشم", "محتشمه", "شرعي"],
  // shape
  ["high", "tall", "عالي", "عاليه", "مرتفع", "مرتفعه"],
  ["low", "واطي", "واطيه", "منخفض", "منخفضه"],
  ["long", "maxi", "طويل", "طويله", "ماكسي"],
  ["short", "mini", "قصير", "قصيره", "ميني"],
  ["midi", "ميدي"],
  ["wide", "loose", "oversize", "oversized", "واسع", "واسعه", "اوفرسايز"],
  ["slim", "fitted", "tight", "ضيق", "ضيقه", "فيت"],
  ["sleeve", "sleeves", "اكمام"],
  ["sleeveless", "سليفلس"],
  ["open", "مفتوح", "مفتوحه"],
  ["closed", "مغلق", "مغلقه", "مسكر", "مسكره"],
  ["pointed", "مدبب", "مدببه"],
  ["zipper", "zip", "سحاب", "سحابه", "زيبر"],
  ["buckle", "بكله", "ابزيم", "توكه"],
  ["bow", "فيونكه", "فيونكات"],
  ["printed", "print", "pattern", "منقوش", "منقوشه", "مشجر", "مطبوع"],
  ["floral", "flower", "flowers", "ورود", "زهور", "مورد"],
  ["striped", "stripes", "مقلم", "مقلمه"],
  ["plain", "solid", "ساده"],
  ["embroidered", "embroidery", "مطرز", "مطرزه", "تطريز"],
  ["cm", "centimeter", "centimeters", "سم", "سنتي", "سانتي", "سنتيمتر", "سانتيمتر", "سانتيم", "سنتم"],
  ["women", "woman", "ladies", "lady", "نسائي", "نسائيه", "نساء", "حريمي", "ستاتي"],
  ["girls", "girl", "kids", "بنات", "بناتي", "اطفال"],
  // shop words (matched by the product's flags too)
  ["sale", "sales", "discount", "discounts", "offer", "offers", "deal", "deals", "تخفيض", "تخفيضات", "خصم", "خصومات", "تنزيلات", "اوكازيون", "عروض", "عرض"],
  ["new", "newest", "latest", "arrival", "arrivals", "جديد", "جديده", "جديدنا", "احدث"],
];

// Spoken forms of the colours (feminine and dialect) next to the names in COLOR_FAMILIES.
const EXTRA_COLOR_WORDS: Record<string, string[]> = {
  black: ["سودا", "سوداء"],
  white: ["بيضا", "بيضاء"],
  red: ["حمرا", "حمراء"],
  green: ["خضرا", "خضراء"],
  blue: ["زرقا", "زرقاء", "كحلي", "navy"],
  yellow: ["صفرا", "صفراء"],
  brown: ["بني", "بنيه", "قهوه", "قهوي", "شوكولا"],
  pink: ["زهري", "زهريه", "بمبي", "وردي", "ورديه", "روز"],
  purple: ["بنفسجي", "موف", "ليلكي"],
  gray: ["رمادي", "رماديه", "سكني", "سكنيه", "grey"],
  gold: ["ذهبيه", "دهبي"],
  silver: ["فضيه"],
  neutral: ["بيج", "بيجي", "beige", "nude", "نود"],
};

const SALE_WORD = "sale";
const NEW_WORD = "new";

/** For each word, the alternative words that mean the same (its group, all forms). */
const conceptsOf = new Map<string, number[]>();
const conceptWords: string[][] = [];

function addConcept(words: string[]) {
  const id = conceptWords.length;
  const forms = new Set<string>();
  for (const word of words) {
    const n = normalizeText(word);
    if (!n || n.includes(" ")) continue;
    forms.add(n);
    forms.add(core(n));
  }
  const list = Array.from(forms);
  conceptWords.push(list);
  for (const f of list) {
    const ids = conceptsOf.get(f) || [];
    if (!ids.includes(id)) ids.push(id);
    conceptsOf.set(f, ids);
  }
}

CONCEPTS.forEach(addConcept);
for (const family of COLOR_FAMILIES) {
  addConcept([
    family.nameEn,
    family.nameAr,
    ...family.members.flatMap((m) => [m.nameEn, m.nameAr]),
    ...(EXTRA_COLOR_WORDS[family.key] || []),
  ]);
}

/** Phrases that are one idea, rewritten to it (in queries and in product texts). */
const PHRASES: [RegExp, string][] = [
  [/(?:^|\s)(?:بدون|بلا|من غير|without|no)\s+(?:ال)?(?:كعب|heels?)(?=\s|$)/g, " flat "],
  [/(?:^|\s)(?:بدون|بلا|من غير|without|no)\s+(?:ال)?(?:اكمام|كم|sleeves?)(?=\s|$)/g, " sleeveless "],
  [/(?:^|\s)(?:high\s+heels?|هاي\s+هيلز)(?=\s|$)/g, " heel "],
  [/(?:^|\s)t\s+shirts?(?=\s|$)/g, " tshirt "],
];

function rewritePhrases(text: string): string {
  let out = text;
  for (const [re, to] of PHRASES) out = out.replace(re, to);
  return out;
}

/* ── words that carry no meaning in a search ───────────────────────────────── */

const STOP = new Set(
  [
    "في", "فى", "من", "مع", "على", "عن", "او", "و", "ب", "ل", "ك", "ع", "ال", "الى", "اللي", "يلي", "الي", "هل",
    "شو", "ايش", "اشي", "شي", "بدي", "بدنا", "ابغي", "ابي", "اريد", "عايز", "عايزه", "حابه", "حابب", "ممكن", "لو",
    "سمحت", "عندكم", "عندك", "فيه", "يكون", "لون", "الوان", "كم", "ما", "هاد", "هاي", "هذا", "هذه", "هيك", "انا",
    "اني", "لي", "عشان", "علشان", "بس", "كمان", "جدا", "كتير", "كثير", "يا", "مقاس", "مقاسات", "قياس", "نمره", "سعر",
    "بسعر", "حق", "تبع", "منتج", "منتجات", "قطعه", "شيكل", "شيقل",
    "the", "a", "an", "and", "or", "with", "for", "in", "of", "on", "to", "at", "by", "i", "im", "me", "my", "want",
    "need", "looking", "show", "find", "search", "please", "any", "some", "that", "this", "is", "are", "have", "has",
    "do", "you", "your", "color", "colour", "colors", "colours", "size", "sizes", "price", "item", "items", "product",
    "products", "something", "nis", "ils",
  ].map((w) => normalizeText(w)),
);

const isStop = (w: string) =>
  STOP.has(w) || STOP.has(core(w)) || (w.length >= 4 && /^[وبل]/.test(w) && STOP.has(w.slice(1)));

/** cm, سم, سانتي… */
const isUnit = (w: string) => (conceptsOf.get(w) || []).some((id) => conceptWords[id].includes("cm"));

/* ── a product, ready to be searched ───────────────────────────────────────── */

export interface SearchTaxonomy {
  categories?: any[] | null;
  subcategories?: any[] | null;
}

interface Doc {
  p: any;
  order: number;
  id: string;
  name: Tok[];
  nameText: string;
  brand: Tok[];
  taxonomy: Tok[];
  colors: Tok[];
  desc: Tok[];
  descText: string;
  flags: Tok[];
  sizes: Set<string>;
  price: number;
  inStock: boolean;
}

const taxonomyMaps = new WeakMap<object, Map<number, any>>();
function byId(list: any[] | null | undefined): Map<number, any> {
  if (!Array.isArray(list)) return new Map();
  let map = taxonomyMaps.get(list);
  if (!map) {
    map = new Map(list.map((item) => [Number(item?.id), item]));
    taxonomyMaps.set(list, map);
  }
  return map;
}

const docCache = new WeakMap<object, { cats: unknown; subs: unknown; doc: Doc }>();

/** A colour's words in both languages with its family's names, kept per colour name. */
const colorWordsCache = new Map<string, string[]>();
function colorWords(name: string): string[] {
  let words = colorWordsCache.get(name);
  if (!words) {
    const texts: unknown[] = [name, translateColorName(name, "ar"), translateColorName(name, "en")];
    const family = getColorFamily(name);
    if (family) texts.push(family.nameAr, family.nameEn);
    words = texts.map(normalizeText).filter(Boolean);
    if (colorWordsCache.size > 5000) colorWordsCache.clear();
    colorWordsCache.set(name, words);
  }
  return words;
}

const familyWords = new Map<string, string[]>(
  COLOR_FAMILIES.map((f) => [f.key, [normalizeText(f.nameAr), normalizeText(f.nameEn)]]),
);

/** A category's or subcategory's words, kept per object. */
const taxonWordsCache = new WeakMap<object, string[]>();
function taxonWords(item: any): string[] {
  if (!item || typeof item !== "object") return [];
  let words = taxonWordsCache.get(item);
  if (!words) {
    words = [item.name, item.nameAr ?? item.name_ar, String(item.slug || "").replace(/[-_]+/g, " ")]
      .map(normalizeText)
      .filter(Boolean);
    taxonWordsCache.set(item, words);
  }
  return words;
}

function priceOf(p: any): number {
  const sale = Number(p?.discountPrice);
  const base = Number(p?.price);
  return sale > 0 ? sale : Number.isFinite(base) ? base : 0;
}

function sizesOf(p: any): Set<string> {
  const out = new Set<string>();
  const addFrom = (sizes: unknown, inventory: unknown) => {
    const inv = inventory && typeof inventory === "object" ? (inventory as Record<string, number>) : null;
    const list: string[] = Array.isArray(sizes) && sizes.length ? sizes : inv ? Object.keys(inv) : [];
    for (const size of list) {
      // A size nobody can buy right now is not a match for "مقاس 38".
      if (inv && inv[size] !== undefined && Number(inv[size]) <= 0) continue;
      const n = normalizeText(size);
      if (n) out.add(n.replace(/\s+/g, ""));
      for (const part of n.split(" ")) if (part) out.add(part);
    }
  };
  const variants: any[] = Array.isArray(p?.colorVariants) ? p.colorVariants : [];
  if (variants.length) for (const v of variants) addFrom(v?.sizes, v?.sizeInventory);
  else addFrom(p?.sizes, p?.sizeInventory);
  return out;
}

function docOf(p: any, order: number, tax: SearchTaxonomy): Doc {
  const cached = docCache.get(p);
  if (cached && cached.cats === tax.categories && cached.subs === tax.subcategories) {
    cached.doc.order = order;
    return cached.doc;
  }

  // Each text is normalized once: names and descriptions in every language the product has.
  const nameNorms = [p?.name, p?.nameEn, p?.nameAr].map(normalizeText).filter(Boolean);
  const descNorms = [p?.description, p?.descriptionEn, p?.descriptionAr].map(normalizeText).filter(Boolean);

  const cats = byId(tax.categories);
  const subs = byId(tax.subcategories);
  const taxonomyTexts: string[] = [...taxonWords(cats.get(Number(p?.categoryId)))];
  const subIds = new Set<number>();
  if (p?.subcategoryId != null) subIds.add(Number(p.subcategoryId));
  if (Array.isArray(p?.subcategoryIds)) for (const id of p.subcategoryIds) subIds.add(Number(id));
  subIds.forEach((id) => taxonomyTexts.push(...taxonWords(subs.get(id))));

  const colorTexts: string[] = [];
  const addColor = (name: unknown, tags?: unknown) => {
    const text = String(name ?? "").trim();
    if (text) colorTexts.push(...colorWords(text));
    if (Array.isArray(tags)) for (const tag of tags) colorTexts.push(...(familyWords.get(String(tag)) || []));
  };
  const variants: any[] = Array.isArray(p?.colorVariants) ? p.colorVariants : [];
  if (variants.length) for (const v of variants) addColor(v?.name, v?.colorTags);
  else if (Array.isArray(p?.colors)) for (const c of p.colors) addColor(c);

  const price = priceOf(p);
  const onSale = Number(p?.discountPrice) > 0 && Number(p?.discountPrice) < Number(p?.price);
  const flags: string[] = [];
  if (onSale) flags.push(SALE_WORD);
  if (p?.isNewArrival) flags.push(NEW_WORD);

  const nameText = nameNorms.join(" | ");
  const descText = descNorms.join(" | ");

  const doc: Doc = {
    p,
    order,
    id: String(p?.id ?? ""),
    // Ideas written as phrases count as their word ("بدون كعب" is "flat", not "heel").
    name: wordsOf(nameNorms.map((t) => rewritePhrases(` ${t} `))),
    nameText,
    brand: toTokens([p?.brand]),
    taxonomy: wordsOf(taxonomyTexts),
    colors: wordsOf(colorTexts),
    desc: wordsOf(descNorms.map((t) => rewritePhrases(` ${t} `))),
    descText,
    flags: wordsOf(flags),
    sizes: sizesOf(p),
    price,
    inStock: Number(p?.stockQuantity ?? 1) > 0,
  };
  docCache.set(p, { cats: tax.categories, subs: tax.subcategories, doc });
  return doc;
}

/* ── the query ─────────────────────────────────────────────────────────────── */

interface Alt {
  s: string;
  w: number;
}

interface QTok {
  raw: string;
  numeric: boolean;
  /** a number followed by cm/سم: a measurement, not a size or a price */
  measure: boolean;
  /** xs, xl, xxl…: a size */
  sizeWord: boolean;
  /** a word with a known meaning (no partial-word matching for it) */
  concept: boolean;
  /** the unit after a number ("7 سم"): counts when found, but is not required */
  optional: boolean;
  alts: Alt[];
}

interface PriceRule {
  min?: number;
  max?: number;
  near?: number;
  /** "<50" keeps the old meaning: strictly below */
  strictMax?: boolean;
  strictMin?: boolean;
}

interface Parsed {
  tokens: QTok[];
  price: PriceRule | null;
  productId: string | null;
  sizes: string[];
  /** the whole query was one number: a product number, a size or a price */
  bareNumber: number | null;
  phrase: string;
}

const NUM = "(\\d+(?:\\.\\d+)?)";
const CUR = "(?:₪|\\$|شيكل|شيقل|شواقل|nis|ils|shekels?)";
const LETTER_SIZE = /^(?:xxs|xs|xl|xxl|xxxl|[2-5]xl)$/;

function near(value: number): PriceRule {
  return { near: value };
}

function parseQuery(query: string): Parsed {
  let s = ` ${unify(query)} `;
  let price: PriceRule | null = null;
  let productId: string | null = null;
  const sizes: string[] = [];

  const take = (re: RegExp, use: (m: RegExpExecArray) => void) => {
    const m = re.exec(s);
    if (!m) return false;
    use(m);
    s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length);
    return true;
  };

  // The product number: "#245", "#0245", "رقم 245", "رقم المنتج 245", "المنتج رقم 245",
  // "كود 245", "product 245", "product no. 245", "code 245".
  take(
    new RegExp(
      `(?:^|\\s)(?:#|(?:رقم|كود)(?:\\s+(?:ال)?(?:منتج|قطعه|قطعة|موديل))?|(?:ال)?(?:منتج|قطعه|قطعة|موديل)\\s+(?:رقم|كود)|(?:product|item)(?:\\s*(?:no\\.?|number|num|id|code))?|code|id|no\\.?|number)\\s*[:#]?\\s*#?\\s*(\\d{1,7})(?=\\s|$)`,
    ),
    (m) => {
      productId = String(parseInt(m[1], 10));
    },
  );

  // Sizes: "مقاس 38", "size 38 or 39", "مقاس xl".
  take(
    new RegExp(`(?:^|\\s)(?:مقاس|المقاس|بمقاس|قياس|بقياس|نمره|نمر|size|sizes|sz)\\s*((?:[a-z0-9.]{1,5})(?:\\s*(?:,|/|او|or|و|and)\\s*[a-z0-9.]{1,5})*)(?=\\s|$)`),
    (m) => {
      for (const part of m[1].split(/\s*(?:,|\/|او|or|و|and)\s*|\s+/)) if (part) sizes.push(part);
    },
  );

  // Prices.
  const P = (body: string) => new RegExp(`(?:^|\\s)${body}(?=\\s|$)`);
  const both = (a: string, b: string) => {
    const lo = parseFloat(a);
    const hi = parseFloat(b);
    return lo <= hi ? { min: lo, max: hi } : { min: hi, max: lo };
  };
  take(P(`(?:بين|between)\\s*${NUM}\\s*${CUR}?\\s*(?:و|and|-|–|الى|to|حتى)\\s*${NUM}\\s*${CUR}?`), (m) => {
    price = both(m[1], m[2]);
  }) ||
    take(P(`(?:من|from)\\s*${NUM}\\s*${CUR}?\\s*(?:-|–|الى|to|حتى|ل|لحد|لغايه)\\s*${NUM}\\s*${CUR}?`), (m) => {
      price = both(m[1], m[2]);
    });
  if (!price) {
    take(P(`(<=?|تحت|اقل من|ارخص من|under|below|less than|cheaper than|up to|upto|max|لحد|لغايه|حتى)\\s*${NUM}\\s*${CUR}?`), (m) => {
      price = { max: parseFloat(m[2]), strictMax: m[1] === "<" };
    });
    take(P(`(>=?|فوق|اكثر من|اعلى من|اغلى من|over|above|more than|min)\\s*${NUM}\\s*${CUR}?`), (m) => {
      const min = parseFloat(m[2]);
      price = { ...(price || {}), min, strictMin: m[1] === ">" };
    });
  }
  if (!price) {
    take(P(`${CUR}\\s*${NUM}`), (m) => {
      price = near(parseFloat(m[1]));
    }) ||
      take(P(`${NUM}\\s*${CUR}`), (m) => {
        price = near(parseFloat(m[1]));
      }) ||
      take(P(`(?:سعر|بسعر|السعر|price|priced|cost)\\s*${NUM}`), (m) => {
        price = near(parseFloat(m[1]));
      }) ||
      take(P(`ب\\s*(\\d{2,}(?:\\.\\d+)?)`), (m) => {
        price = near(parseFloat(m[1]));
      });
  }

  // Currency words left over (whole words only: "details" keeps its "ils").
  let rest = s.replace(new RegExp(`(^|\\s)${CUR}(?=\\s|$)`, "g"), "$1 ");

  // The old price syntax as the whole query: "100-200", "100 to 200".
  if (!price) {
    const range = new RegExp(`^\\s*${NUM}\\s*(?:-|–|to|الى)\\s*${NUM}\\s*$`).exec(rest);
    if (range) {
      price = both(range[1], range[2]);
      rest = " ";
    }
  }

  const words = normalizeText(rewritePhrases(` ${rest} `)).split(" ").filter(Boolean);
  const bareNumber =
    words.length === 1 && NUMBER.test(words[0]) && !price && !productId && !sizes.length ? parseFloat(words[0]) : null;

  const tokens: QTok[] = [];
  words.forEach((raw, i) => {
    if (isStop(raw)) return;
    const numeric = NUMBER.test(raw);
    const next = words[i + 1];
    const measure = numeric && !!next && isUnit(next);
    const sizeWord = LETTER_SIZE.test(raw);
    // Lone letters are not words to look for.
    if (!numeric && raw.length < 2) return;
    const optional = !numeric && i > 0 && NUMBER.test(words[i - 1]) && isUnit(raw);
    const alts: Alt[] = [];
    const addAlt = (form: string, weight: number) => {
      const found = alts.find((a) => a.s === form);
      if (found) found.w = Math.max(found.w, weight);
      else alts.push({ s: form, w: weight });
    };
    const groups = new Set<number>([...(conceptsOf.get(raw) || []), ...(conceptsOf.get(core(raw)) || [])]);
    if (numeric) {
      addAlt(raw, 1);
    } else if (groups.size) {
      addAlt(raw, 1);
      addAlt(core(raw), 1);
      groups.forEach((id) => conceptWords[id].forEach((form) => addAlt(form, 0.92)));
    } else {
      stems(raw).forEach((form, k) => addAlt(form, k === 0 ? 1 : 0.95));
    }
    tokens.push({ raw, numeric, measure, sizeWord, concept: groups.size > 0, optional, alts });
  });

  return {
    tokens,
    price,
    productId,
    sizes: sizes.map((x) => normalizeText(x)).filter(Boolean),
    bareNumber,
    phrase: words.filter((w) => !isStop(w)).join(" "),
  };
}

/* ── matching ──────────────────────────────────────────────────────────────── */

const W = { name: 10, brand: 8, taxonomy: 8, colors: 7, flags: 6, size: 6, desc: 4 } as const;

function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  // Optimal string alignment distance (swapped letters count as one typo).
  const prev2 = new Array(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return false;
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j];
    prev = cur;
  }
  return prev[b.length] <= max;
}

/** How well one query word matches one product word (0 = not at all, 1 = the same word). */
function wordScore(q: QTok, t: Tok, fuzzy: boolean): number {
  if (q.numeric) {
    if (t.w === q.raw) return 1;
    if (t.w.startsWith(q.raw + ".")) return 0.6; // 7 → 7.5
    return 0;
  }
  let best = 0;
  for (const a of q.alts) {
    for (const s of t.s) {
      if (s === a.s) {
        const v = a.w * (s === t.w ? 1 : 0.96);
        if (v > best) best = v;
      }
    }
  }
  if (best) return best;
  // Still typing: "فست" → "فستان", "sand" → "sandals".
  for (const a of q.alts) {
    if (a.s.length < 2) continue;
    for (const s of t.s) {
      if (s.length > a.s.length && s.startsWith(a.s)) {
        const v = a.w * (a.s.length >= 3 ? 0.8 : 0.6);
        if (v > best) best = v;
      }
    }
  }
  if (best) return best;
  // Inside a longer word (glued words), for words that are not common terms.
  if (!q.concept && q.raw.length >= 4 && t.w.length > q.raw.length && t.w.includes(q.raw)) return 0.5;
  if (fuzzy && q.raw.length >= 4 && t.w.length >= 3) {
    if (withinEdits(q.raw, t.w, q.raw.length >= 7 ? 2 : 1)) return 0.45;
  }
  return 0;
}

function fieldScore(q: QTok, field: Tok[], fuzzy: boolean): number {
  let best = 0;
  for (const t of field) {
    const v = wordScore(q, t, fuzzy);
    if (v > best) {
      best = v;
      if (best >= 1) break;
    }
  }
  return best;
}

function priceNearScore(value: number, price: number): number {
  // Same tolerance as before: ±20%, at least ±25 ₪.
  const tolerance = Math.max(25, value * 0.2);
  const off = Math.abs(price - value);
  return off <= tolerance ? 1 - (off / tolerance) * 0.5 : 0;
}

/** The best score of one query word on a product, over every part of the product. */
function tokenScore(q: QTok, d: Doc, fuzzy: boolean, bare: boolean): number {
  let best = 0;
  const consider = (v: number) => {
    if (v > best) best = v;
  };
  if (q.numeric) {
    const value = parseFloat(q.raw);
    // The product number, also typed with leading zeros ("0245" as the admin list shows it).
    if (d.id === q.raw || (/^\d+$/.test(q.raw) && d.id === String(parseInt(q.raw, 10)))) consider(bare ? 60 : 9);
    if (!q.measure && d.sizes.has(q.raw)) consider(W.size * (bare ? 1.2 : 1));
    if (!q.measure && (bare || value >= 50)) {
      const v = priceNearScore(value, d.price);
      if (v) consider(5 * v);
    }
    consider(fieldScore(q, d.name, false) * W.name);
    consider(fieldScore(q, d.desc, false) * W.desc);
    return best;
  }
  if (q.sizeWord && d.sizes.has(q.raw)) consider(W.size);
  consider(fieldScore(q, d.name, fuzzy) * W.name);
  if (best >= W.name) return best;
  consider(fieldScore(q, d.brand, fuzzy) * W.brand);
  consider(fieldScore(q, d.taxonomy, fuzzy) * W.taxonomy);
  consider(fieldScore(q, d.colors, fuzzy) * W.colors);
  consider(fieldScore(q, d.flags, false) * W.flags);
  consider(fieldScore(q, d.desc, fuzzy) * W.desc);
  return best;
}

function passesRules(d: Doc, parsed: Parsed): boolean {
  if (parsed.productId && d.id !== parsed.productId) return false;
  if (parsed.sizes.length && !parsed.sizes.some((s) => d.sizes.has(s) || d.sizes.has(s.replace(/\s+/g, "")))) return false;
  const rule = parsed.price;
  if (rule) {
    if (rule.near !== undefined && !priceNearScore(rule.near, d.price)) return false;
    if (rule.min !== undefined && (rule.strictMin ? d.price <= rule.min : d.price < rule.min)) return false;
    if (rule.max !== undefined && (rule.strictMax ? d.price >= rule.max : d.price > rule.max)) return false;
  }
  return true;
}

interface Scored {
  d: Doc;
  score: number;
  /** how many of the required words it has */
  matched: number;
}

function scoreAll(products: any[], query: string, tax: SearchTaxonomy, allowFuzzy: boolean) {
  const parsed = parseQuery(query);
  const hasRules = !!(parsed.price || parsed.productId || parsed.sizes.length);
  if (!parsed.tokens.length && !hasRules) return { parsed, scored: [] as Scored[], empty: true };

  const docs: Doc[] = [];
  products.forEach((p, i) => {
    if (!p || typeof p !== "object") return;
    const d = docOf(p, i, tax);
    if (passesRules(d, parsed)) docs.push(d);
  });
  const bare = parsed.bareNumber !== null;
  const n = parsed.tokens.length;
  const scores = docs.map(() => new Array<number>(n).fill(0));

  parsed.tokens.forEach((q, k) => {
    let hits = 0;
    docs.forEach((d, i) => {
      const v = tokenScore(q, d, false, bare);
      scores[i][k] = v;
      if (v > 0) hits++;
    });
    // A word that matches nothing at all is probably mistyped: allow small typos for it.
    if (!hits && allowFuzzy && !q.numeric) {
      docs.forEach((d, i) => {
        scores[i][k] = tokenScore(q, d, true, bare);
      });
    }
  });

  const phrase = parsed.phrase;
  const scored: Scored[] = docs.map((d, i) => {
    let score = 0;
    let matched = 0;
    scores[i].forEach((v, k) => {
      score += v;
      if (v > 0 && !parsed.tokens[k].optional) matched++;
    });
    if (n === 0) score = 1; // price / size / number rules alone
    if (phrase && n > 0) {
      if (d.nameText.startsWith(phrase) || d.nameText.includes(`| ${phrase}`)) score += 18;
      else if (d.nameText.includes(phrase)) score += 12;
      else if (n > 1 && d.descText.includes(phrase)) score += 5;
    }
    if (parsed.price?.near !== undefined) score += priceNearScore(parsed.price.near, d.price) * 3;
    if (!d.inStock) score -= 3;
    return { d, score, matched };
  });
  return { parsed, scored, empty: false };
}

const requiredCount = (parsed: Parsed) => parsed.tokens.filter((t) => !t.optional).length;

/** Products with every required word (or, with no words, every product that fits the rules). */
function fullMatches(parsed: Parsed, scored: Scored[]): Scored[] {
  if (!parsed.tokens.length) return scored;
  const required = requiredCount(parsed);
  return scored.filter((s) => s.matched === required);
}

const byRank = (a: Scored, b: Scored) =>
  b.score - a.score || Number(b.d.inStock) - Number(a.d.inStock) || a.d.order - b.d.order;

export interface SearchOutcome<T = any> {
  /** best first */
  results: T[];
  /** false: nothing matched every word, these are the closest products */
  exact: boolean;
}

/** Search the shop. */
export function searchProducts<T = any>(products: T[] | null | undefined, query: string, tax: SearchTaxonomy = {}): SearchOutcome<T> {
  const list = Array.isArray(products) ? products : [];
  if (!query.trim() || !list.length) return { results: [], exact: true };
  const { parsed, scored, empty } = scoreAll(list, query, tax, true);
  if (empty) return { results: [], exact: true };
  const full = fullMatches(parsed, scored);
  if (full.length) return { results: full.sort(byRank).map((s) => s.d.p as T), exact: true };
  if (requiredCount(parsed) < 2) return { results: [], exact: true };
  // Nothing has every word: the products with the most of them.
  const most = Math.max(0, ...scored.map((s) => s.matched));
  if (!most) return { results: [], exact: true };
  const closest = scored
    .filter((s) => s.matched === most)
    .sort(byRank)
    .map((s) => s.d.p as T);
  return { results: closest, exact: false };
}

/**
 * For the search box on a list page: a test that keeps the products matching every word,
 * in the page's own order. Returns null for an empty query (keep everything).
 */
export function createProductFilter<T = any>(
  query: string,
  products: T[] | null | undefined,
  tax: SearchTaxonomy = {},
): ((product: T) => boolean) | null {
  const q = query.trim();
  if (!q) return null;
  const list = Array.isArray(products) ? products : [];
  const { parsed, scored, empty } = scoreAll(list, q, tax, true);
  const lower = q.toLowerCase();
  // What the box found before (the name containing the text) is always still found.
  const byName = (p: any) => String(p?.name ?? "").toLowerCase().includes(lower);
  if (empty) return (p) => byName(p);
  const keep = new Set<unknown>(fullMatches(parsed, scored).map((s) => s.d.p));
  return (p) => keep.has(p) || byName(p);
}

/** Prepare the products for searching ahead of time, so the first search is instant. */
export function warmSearchIndex(products: any[] | null | undefined, tax: SearchTaxonomy = {}): void {
  if (!Array.isArray(products)) return;
  products.forEach((p, i) => {
    if (p && typeof p === "object") docOf(p, i, tax);
  });
}

/** The words of a query worth highlighting in a product name. */
export function highlightWords(query: string): string[] {
  return String(query || "")
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[#₪$<>=]+|[₪$]+$/g, ""))
    .filter((w) => w.length >= 2);
}
