/* The kinds of piece the shop sells and how they go together. Shared by the product page rows
 * (client/src/lib/outfitMatch.ts) and the cart suggestions (shared/cartSuggest.ts), so the
 * browser and the server always agree on what completes what.
 */

export type P = any;

export type Kind = "dress" | "abaya" | "top" | "bottom" | "shoes" | "bag" | "belt" | "accessory" | "other";

const KIND_WORDS: [Kind, RegExp][] = [
  ["abaya", /abaya|عباي|عبايه|عبايات/i],
  ["dress", /dress|gown|jumpsuit|فستان|فساتين|جمبسوت/i],
  ["shoes", /shoe|heel|\bboot|sneaker|sandal|\bflats?\b|slipper|loafer|حذاء|أحذية|احذية|شوز|كعب|بوت|صندل|سنيكر/i],
  ["bag", /bag|clutch|wallet|purse|backpack|حقيبة|حقائب|شنطة|شنط|محفظة|كلتش/i],
  ["belt", /belt|حزام|أحزمة|احزمة|قشاط|أقشطة|اقشطة/i],
  ["accessory", /accessor|jewel|scarf|\bhat\b|glasses|\bwatch|necklace|earring|bracelet|إكسسوار|اكسسوار|مجوهرات|وشاح|شال|قبعة|نظارة|ساعة|عقد|حلق|اسوارة|إسوارة/i],
  ["bottom", /\bpants?\b|trouser|skirt|jeans?\b|\bshorts\b|legging|بنطلون|بنطال|بناطيل|تنورة|تنانير|جينز|شورت/i],
  ["top", /\btops?\b|blouse|shirt|\btee\b|sweater|jacket|\bcoat|cardigan|hoodie|blazer|vest|بلوزة|بلوزات|قميص|قمصان|تيشيرت|كنزة|جاكيت|معطف|بليزر|ملابس|clothes/i],
];

export function kindOf(product: P, categories: P[] | undefined): Kind {
  const cat = (categories || []).find((c) => c.id === product?.categoryId);
  const fromCategory = `${cat?.name || ""} ${cat?.nameAr || ""} ${cat?.slug || ""}`;
  // The product's own name is more exact than a broad category such as "clothes".
  const fromName = `${product?.name || ""} ${product?.nameAr || ""}`;
  for (const text of [fromName, fromCategory]) {
    for (const [kind, words] of KIND_WORDS) if (words.test(text)) return kind;
  }
  return "other";
}

/** What completes each kind, best first. */
export const COMPLETES: Record<Kind, Kind[]> = {
  dress: ["shoes", "bag", "accessory", "belt", "abaya"],
  abaya: ["bag", "shoes", "accessory", "dress"],
  top: ["bottom", "shoes", "bag", "accessory", "belt"],
  bottom: ["top", "shoes", "belt", "bag", "accessory"],
  shoes: ["bag", "dress", "bottom", "accessory", "top"],
  bag: ["shoes", "dress", "accessory", "abaya", "top"],
  belt: ["bottom", "dress", "bag", "shoes"],
  accessory: ["dress", "bag", "top", "shoes"],
  other: ["dress", "shoes", "bag", "top", "bottom", "accessory"],
};

function hue(hex: string | undefined): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return -1;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  // Black, white, grey and beige go with everything: treated as neutral.
  if (max - min < 0.12) return -2;
  let h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}
export const hues = (p: P) => ((p?.colorVariants as any[]) || []).map((v) => hue(v?.colorCode)).filter((h) => h !== -1);

/** 0–1: how well two pieces' colours sit together. */
export function colourHarmony(a: P, b: P): number {
  const ha = hues(a), hb = hues(b);
  if (!ha.length || !hb.length) return 0.5;
  let best = 0;
  for (const x of ha) {
    for (const y of hb) {
      if (x === -2 || y === -2) { best = Math.max(best, 0.85); continue; } // a neutral always works
      const d = Math.min(Math.abs(x - y), 360 - Math.abs(x - y));
      best = Math.max(best, d <= 25 ? 1 : d >= 150 ? 0.8 : d <= 60 ? 0.6 : 0.3);
    }
  }
  return best;
}

export const priceOf = (p: P) => parseFloat(String(p?.discountPrice || p?.price)) || 0;
export const onSale = (p: P) => !!p?.discountPrice && Number(p.discountPrice) > 0 && Number(p.discountPrice) < Number(p.price);

