export interface ColorMember {
  nameEn: string;
  nameAr: string;
  hex: string;
  /** True for alternate-spelling/transliteration aliases (e.g. "دهبي" for
   *  "ذهبي") that should still match products by name but shouldn't be
   *  offered as their own separate swatch in admin color pickers. */
  aliasOnly?: boolean;
}

export interface ColorFamily {
  key: string;
  nameAr: string;
  nameEn: string;
  hex: string;
  /** Optional CSS background (gradient/pattern) used instead of a flat hex
   *  for metallics and prints, where a single solid color misrepresents
   *  the swatch (e.g. gold, silver, animal print). */
  swatch?: string;
  /** When true, products with these colors are still recognized/translated,
   *  but the family (and its member colors) are hidden from the customer
   *  color filter (e.g. animal print). */
  hideInFilters?: boolean;
  members: ColorMember[];
}

export const COLOR_FAMILIES: ColorFamily[] = [
  {
    key: "black",
    nameAr: "أسود",
    nameEn: "Black",
    hex: "#000000",
    members: [
      { nameEn: "Black", nameAr: "أسود", hex: "#000000" },
      { nameEn: "Jet Black", nameAr: "أسود فاحم", hex: "#343434" },
      { nameEn: "Matte Black", nameAr: "أسود مطفي", hex: "#28282B" },
      { nameEn: "Charcoal", nameAr: "فحمي", hex: "#36454F" },
      { nameEn: "Onyx", nameAr: "أونيكس", hex: "#353935" },
      { nameEn: "Zebra Print", nameAr: "نقشة الحمار الوحشي", hex: "#3A3A3A" },
    ],
  },
  {
    key: "white",
    nameAr: "أبيض",
    nameEn: "White",
    hex: "#FFFFFF",
    members: [
      { nameEn: "White", nameAr: "أبيض", hex: "#FFFFFF" },
      { nameEn: "Ivory", nameAr: "عاجي", hex: "#FFFFF0" },
      { nameEn: "Cream", nameAr: "كريمي", hex: "#FFFDD0" },
      { nameEn: "Alabaster", nameAr: "ألاباستر", hex: "#EDEADE" },
      { nameEn: "Snow", nameAr: "ثلجي", hex: "#FFFAFA" },
    ],
  },
  {
    key: "gold",
    nameAr: "ذهبي",
    nameEn: "Gold",
    hex: "#D4AF37",
    members: [
      { nameEn: "Gold", nameAr: "ذهبي", hex: "#D4AF37" },
      { nameEn: "Gold", nameAr: "دهبي", hex: "#D4AF37", aliasOnly: true },
      { nameEn: "Antique Gold", nameAr: "ذهبي عتيق", hex: "#C5A028" },
      { nameEn: "Rose Gold", nameAr: "ذهبي وردي", hex: "#B76E79" },
    ],
  },
  {
    key: "silver",
    nameAr: "فضي",
    nameEn: "Silver",
    hex: "#C0C0C0",
    swatch: "linear-gradient(135deg, #F4F4F4 0%, #C0C0C0 45%, #8A8A8A 100%)",
    members: [
      { nameEn: "Silver", nameAr: "فضي", hex: "#C0C0C0" },
      { nameEn: "Silver", nameAr: "سلفر", hex: "#C0C0C0", aliasOnly: true },
      { nameEn: "Metallic Gunmetal", nameAr: "رصاصي ميتاليك", hex: "#71797E" },
      { nameEn: "Platinum", nameAr: "بلاتيني", hex: "#E5E4E2" },
    ],
  },
  {
    key: "neutral",
    nameAr: "محايد",
    nameEn: "Neutral / Off-White",
    hex: "#F5F5DC",
    members: [
      { nameEn: "Beige", nameAr: "بيج", hex: "#F5F5DC" },
      { nameEn: "Off White", nameAr: "أوف وايت", hex: "#FAF9F6" },
      { nameEn: "Linen", nameAr: "كتاني", hex: "#E9DCC9" },
      { nameEn: "Bone White", nameAr: "عظمي", hex: "#F9F6EE" },
      { nameEn: "Parchment", nameAr: "رقي", hex: "#FCF5E5" },
      { nameEn: "Sugar White", nameAr: "سكري", hex: "#FBFAF5" },
    ],
  },
  {
    key: "yellow",
    nameAr: "أصفر",
    nameEn: "Yellow",
    hex: "#FFFF00",
    members: [
      { nameEn: "Yellow", nameAr: "أصفر", hex: "#FFFF00" },
      { nameEn: "Mustard Yellow", nameAr: "أصفر خردلي", hex: "#FFDB58" },
      { nameEn: "Lemon Yellow", nameAr: "أصفر ليموني", hex: "#FAFA33" },
    ],
  },
  {
    key: "orange",
    nameAr: "برتقالي",
    nameEn: "Orange",
    hex: "#FFA500",
    members: [
      { nameEn: "Orange", nameAr: "برتقالي", hex: "#FFA500" },
      { nameEn: "Dark Orange", nameAr: "برتقالي داكن", hex: "#8B4000" },
      { nameEn: "Coral", nameAr: "مرجاني", hex: "#FF7F50" },
      { nameEn: "Peach", nameAr: "خوخي", hex: "#FFE5B4" },
    ],
  },
  {
    key: "red",
    nameAr: "أحمر",
    nameEn: "Red",
    hex: "#D22B2B",
    members: [
      { nameEn: "Red", nameAr: "أحمر", hex: "#D22B2B" },
      { nameEn: "Dark Red", nameAr: "أحمر داكن", hex: "#8B0000" },
      { nameEn: "Crimson", nameAr: "قرمزي", hex: "#DC143C" },
      { nameEn: "Scarlet", nameAr: "قرمزي فاتح", hex: "#FF2400" },
      { nameEn: "Burgundy", nameAr: "خمري", hex: "#800020" },
      { nameEn: "Maroon", nameAr: "عنابي", hex: "#800000" },
    ],
  },
  {
    key: "pink",
    nameAr: "وردي",
    nameEn: "Pink",
    hex: "#FFC0CB",
    members: [
      { nameEn: "Pink", nameAr: "وردي", hex: "#FFC0CB" },
      { nameEn: "Hot Pink", nameAr: "وردي صاخب", hex: "#FF69B4" },
      { nameEn: "Light Pink", nameAr: "وردي فاتح", hex: "#FFB6C1" },
      { nameEn: "Fuchsia", nameAr: "فوشيا", hex: "#FF00FF" },
      { nameEn: "Fuchsia", nameAr: "فوشي", hex: "#FF00FF", aliasOnly: true },
      { nameEn: "Dusty Pink", nameAr: "زهري", hex: "#DDA0A0" },
      { nameEn: "Light Dusty Pink", nameAr: "زهري فاتح", hex: "#E8C4C4" },
    ],
  },
  {
    key: "purple",
    nameAr: "بنفسجي",
    nameEn: "Purple",
    hex: "#800080",
    members: [
      { nameEn: "Purple", nameAr: "بنفسجي", hex: "#800080" },
      { nameEn: "Violet", nameAr: "بنفسجي فاتح", hex: "#7F00FF" },
      { nameEn: "Lavender", nameAr: "لافندر", hex: "#E6E6FA" },
      { nameEn: "Orchid", nameAr: "أوركيد", hex: "#DA70D6" },
    ],
  },
  {
    key: "blue",
    nameAr: "أزرق",
    nameEn: "Blue",
    hex: "#4169E1",
    members: [
      { nameEn: "Blue", nameAr: "أزرق", hex: "#4169E1" },
      { nameEn: "Navy Blue", nameAr: "كحلي", hex: "#000080" },
      { nameEn: "Midnight Blue", nameAr: "أزرق منتصف الليل", hex: "#191970" },
      { nameEn: "Sky Blue", nameAr: "سماوي", hex: "#87CEEB" },
      { nameEn: "Baby Blue", nameAr: "أزرق فاتح", hex: "#89CFF0" },
      { nameEn: "Light Blue", nameAr: "أزرق فاتح", hex: "#ADD8E6" },
      { nameEn: "Royal Blue", nameAr: "أزرق ملكي", hex: "#4169E1" },
    ],
  },
  {
    key: "turquoise",
    nameAr: "تركوازي",
    nameEn: "Turquoise",
    hex: "#06b6d4",
    members: [
      { nameEn: "Turquoise", nameAr: "تركوازي", hex: "#06b6d4" },
      { nameEn: "Turquoise", nameAr: "تركواز", hex: "#06b6d4", aliasOnly: true },
      { nameEn: "Teal Blue", nameAr: "تركوازي غامق", hex: "#0e7490" },
    ],
  },
  {
    key: "green",
    nameAr: "أخضر",
    nameEn: "Green",
    hex: "#008000",
    members: [
      { nameEn: "Green", nameAr: "أخضر", hex: "#008000" },
      { nameEn: "Dark Green", nameAr: "أخضر داكن", hex: "#023020" },
      { nameEn: "Olive Green", nameAr: "زيتي", hex: "#808000" },
      { nameEn: "Lime Green", nameAr: "أخضر ليموني", hex: "#32CD32" },
      { nameEn: "Mint Green", nameAr: "أخضر نعناعي", hex: "#98FB98" },
      { nameEn: "Emerald Green", nameAr: "أخضر زمردي", hex: "#50C878" },
      { nameEn: "Snake Print", nameAr: "نقشة الأفعى", hex: "#8A9A7A" },
    ],
  },
  {
    key: "brown",
    nameAr: "بني",
    nameEn: "Brown",
    hex: "#7B3F00",
    members: [
      { nameEn: "Brown", nameAr: "بني", hex: "#7B3F00" },
      { nameEn: "Chocolate", nameAr: "شوكولاتي", hex: "#7B3F00" },
      { nameEn: "Coffee", nameAr: "قهوي", hex: "#6F4E37" },
      { nameEn: "Tan", nameAr: "رملي", hex: "#D2B48C" },
      { nameEn: "Khaki", nameAr: "كاكي", hex: "#F0E68C" },
      { nameEn: "Camel", nameAr: "جملي", hex: "#C19A6B" },
      { nameEn: "Mahogany", nameAr: "ماهوجني", hex: "#C04000" },
      { nameEn: "Leopard Print", nameAr: "نقشة الفهد", hex: "#C19A6B" },
      { nameEn: "Leopard Print", nameAr: "نقشة فهد", hex: "#C19A6B", aliasOnly: true },
      { nameEn: "Tiger Print", nameAr: "نقشة نمر", hex: "#C19A6B" },
      { nameEn: "Tiger", nameAr: "تايجر", hex: "#C19A6B" },
      { nameEn: "Animal Print", nameAr: "نقشة حيوانية", hex: "#C19A6B" },
    ],
  },
  {
    key: "gray",
    nameAr: "رمادي",
    nameEn: "Gray",
    hex: "#808080",
    members: [
      { nameEn: "Gray", nameAr: "رمادي", hex: "#808080" },
      { nameEn: "Dark Gray", nameAr: "رمادي داكن", hex: "#A9A9A9" },
      { nameEn: "Light Gray", nameAr: "رمادي فاتح", hex: "#D3D3D3" },
      { nameEn: "Slate Gray", nameAr: "رمادي أردوازي", hex: "#708090" },
      { nameEn: "Gunmetal", nameAr: "رصاصي", hex: "#6E7A82" },
    ],
  },

];

export function normalizeArabic(s: string): string {
  return s
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .trim();
}

function normalizeKey(s: string): string {
  return normalizeArabic(s.toLowerCase().trim());
}

const ALL_NAMES = new Map<string, { family: ColorFamily; member: ColorMember }>();
COLOR_FAMILIES.forEach((f) => {
  f.members.forEach((m) => {
    ALL_NAMES.set(normalizeKey(m.nameEn), { family: f, member: m });
    ALL_NAMES.set(normalizeKey(m.nameAr), { family: f, member: m });
  });
});

export function getColorFamily(colorName: string): ColorFamily | null {
  const key = normalizeKey(colorName);
  const exact = ALL_NAMES.get(key);
  if (exact) return exact.family;
  for (const family of COLOR_FAMILIES) {
    if (key.includes(normalizeKey(family.nameAr)) || key.includes(family.nameEn.toLowerCase())) {
      return family;
    }
    for (const member of family.members) {
      if (key.includes(member.nameEn.toLowerCase()) || key.includes(normalizeKey(member.nameAr))) return family;
    }
  }
  return null;
}

/** The shop's own colour names (site setting "color_names"), for colours the built-in list does not know. */
let CUSTOM_COLOR_NAMES: Record<string, { ar?: string; en?: string }> = {};
export function setCustomColorNames(map: Record<string, { ar?: string; en?: string }> | null | undefined) {
  CUSTOM_COLOR_NAMES = {};
  for (const [name, value] of Object.entries(map || {})) CUSTOM_COLOR_NAMES[String(name).trim().toLowerCase()] = value || {};
}

export function translateColorName(colorName: string, targetLang: "ar" | "en"): string {
  const custom = CUSTOM_COLOR_NAMES[String(colorName || "").trim().toLowerCase()]?.[targetLang];
  if (custom) return custom;
  const key = normalizeKey(colorName);
  const exact = ALL_NAMES.get(key);
  if (exact) return targetLang === "ar" ? exact.member.nameAr : exact.member.nameEn;
  return colorName;
}

export function getMemberHex(colorName: string): string | null {
  const key = normalizeKey(colorName);
  const exact = ALL_NAMES.get(key);
  if (exact) return exact.member.hex;
  return null;
}

export interface GroupedColor {
  familyKey: string;
  nameAr: string;
  nameEn: string;
  hex: string;
  swatch?: string;
  originalNames: string[];
}

export function groupColorsByFamily(
  colors: { name: string; colorCode: string }[]
): GroupedColor[] {
  const grouped = new Map<string, GroupedColor>();
  const ungrouped: GroupedColor[] = [];

  for (const c of colors) {
    const family = getColorFamily(c.name);
    if (family) {
      // Families flagged hideInFilters (e.g. animal print) are intentionally
      // excluded from the customer color filter — and their member colors
      // must NOT fall through to the ungrouped list either.
      if (family.hideInFilters) continue;
      if (!grouped.has(family.key)) {
        grouped.set(family.key, {
          familyKey: family.key,
          nameAr: family.nameAr,
          nameEn: family.nameEn,
          hex: family.hex,
          swatch: family.swatch,
          originalNames: [c.name],
        });
      } else {
        const g = grouped.get(family.key)!;
        if (!g.originalNames.includes(c.name)) {
          g.originalNames.push(c.name);
        }
      }
    } else {
      ungrouped.push({
        familyKey: `custom_${c.name}`,
        nameAr: c.name,
        nameEn: c.name,
        hex: c.colorCode,
        originalNames: [c.name],
      });
    }
  }

  // Canonical display order: core colors first (including gold & silver as
  // main colors), then chromatics light → dark.
  const FAMILY_ORDER = [
    "black", "white", "gold", "silver", "neutral", "yellow", "orange",
    "red", "pink", "purple", "blue", "turquoise", "green", "brown", "gray",
  ];
  const orderOf = (key: string) => {
    const i = FAMILY_ORDER.indexOf(key);
    return i === -1 ? FAMILY_ORDER.length : i;
  };
  const sortedFamilies = Array.from(grouped.values()).sort(
    (a, b) => orderOf(a.familyKey) - orderOf(b.familyKey)
  );

  return [...sortedFamilies, ...ungrouped];
}

export function productMatchesColorFamily(
  productColors: string[],
  selectedFamilyKeys: string[],
  allGroups: GroupedColor[],
  colorTags?: string[]
): boolean {
  for (const key of selectedFamilyKeys) {
    if (colorTags && colorTags.includes(key)) return true;
    const group = allGroups.find((g) => g.familyKey === key);
    if (!group) continue;
    for (const pc of productColors) {
      if (group.originalNames.some((n) => normalizeKey(n) === normalizeKey(pc))) {
        return true;
      }
    }
  }
  return false;
}

/* ─── Which filter family does a colour belong to? ───────────────────────────
 * The customer colour filter groups products by these family keys, so the key
 * has to be right. Raw RGB distance is NOT good enough: a dark brown such as
 * #3a261d is numerically closer to black than to the catalogue's brown, and a
 * beige such as #efece1 is closer to white than to "Neutral / Off-White".
 * So the colour's NAME decides first (the same lookup the storefront filter
 * uses), and only when the name is unknown do we classify by hue / lightness. */

function hexToHsl(hex: string): { h: number; s: number; l: number; chroma: number } | null {
  let x = String(hex || "").replace("#", "").trim();
  if (x.length === 3) x = x.split("").map((c) => c + c).join("");
  if (x.length !== 6 || /[^0-9a-fA-F]/.test(x)) return null;
  const r = parseInt(x.slice(0, 2), 16) / 255;
  const g = parseInt(x.slice(2, 4), 16) / 255;
  const b = parseInt(x.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s, l, chroma: d };
}

/** Family key for a colour code, judged by hue / lightness (no name needed). */
export function familyKeyFromHex(hex: string): string | null {
  const c = hexToHsl(hex);
  if (!c) return null;
  const { h, s, l, chroma } = c;

  // On the grey axis: black, white or gray by lightness only.
  if (chroma < 0.05) return l < 0.25 ? "black" : l > 0.93 ? "white" : "gray";
  // Practically black whatever the tint (a vivid dark green is still green).
  if (l < 0.1 && chroma < 0.14) return "black";
  // Dark and nearly colourless cool tones (charcoal, onyx) are black. Warm dark
  // tones are NOT: those are dark browns.
  const warm = h >= 5 && h < 55;
  if (l < 0.3 && chroma < 0.12 && !warm) return "black";
  // Pale lavender / lilac.
  if (l > 0.85 && chroma < 0.12 && h >= 235 && h < 300) return "purple";
  // Near-white.
  if (l > 0.93 && chroma < 0.08) return "white";
  // Light, muted, warm tones: beige, linen, cream.
  if (l > 0.8 && chroma < 0.2 && h >= 20 && h < 70) return "neutral";
  // Greyish cool mid-tones: slate / gunmetal.
  if (chroma < 0.16 && l >= 0.3 && l <= 0.85 && h >= 170 && h < 260) return "gray";

  if (h < 15 || h >= 345) return l > 0.7 ? "pink" : "red";
  if (h < 45) {
    if (l > 0.8) return "orange"; // peach
    if (s >= 0.7 && l >= 0.45) return "orange";
    return "brown";
  }
  if (h < 70) {
    if (l < 0.3 && h < 55) return "brown";
    if (l < 0.4) return "green"; // olive
    return "yellow";
  }
  if (h < 165) return "green";
  if (h < 200) return l > 0.65 && h >= 185 ? "blue" : "turquoise"; // sky / baby blue vs turquoise / teal
  if (h < 255) return "blue";
  if (h < 295) return "purple";
  return l < 0.35 ? "purple" : "pink";
}

/**
 * The family a colour belongs to: its NAME first (same matching the customer
 * filter uses, so the tag and the filter always agree), then an exact catalogue
 * hex, then hue / lightness.
 */
export function resolveColorFamily(hex: string, name?: string | null): ColorFamily | null {
  if (name && String(name).trim()) {
    const byName = getColorFamily(String(name));
    if (byName) return byName;
  }
  const lower = String(hex || "").toLowerCase();
  const exact = COLOR_FAMILIES.find((f) => f.members.some((m) => m.hex.toLowerCase() === lower));
  if (exact) return exact;
  const key = familyKeyFromHex(hex);
  return (key && COLOR_FAMILIES.find((f) => f.key === key)) || null;
}
