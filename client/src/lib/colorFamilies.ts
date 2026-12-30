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
  /** What the shop's filter calls it, when its own name says too little. */
  filterAr?: string;
  filterEn?: string;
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
      { nameEn: "Black", nameAr: "سوداء", hex: "#000000", aliasOnly: true },
      { nameEn: "Black", nameAr: "سودا", hex: "#000000", aliasOnly: true },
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
      { nameEn: "White", nameAr: "بيضاء", hex: "#FFFFFF", aliasOnly: true },
      { nameEn: "White", nameAr: "بيضا", hex: "#FFFFFF", aliasOnly: true },
    ],
  },
  {
    key: "gold",
    nameAr: "ذهبي",
    nameEn: "Gold",
    hex: "#D4AF37",
    swatch: "linear-gradient(135deg, #FFF3C4 0%, #E3C35A 40%, #BF9730 100%)",
    members: [
      { nameEn: "Gold", nameAr: "ذهبي", hex: "#D4AF37" },
      { nameEn: "Gold", nameAr: "دهبي", hex: "#D4AF37", aliasOnly: true },
      { nameEn: "Antique Gold", nameAr: "ذهبي عتيق", hex: "#C5A028" },
      { nameEn: "Rose Gold", nameAr: "ذهبي وردي", hex: "#B76E79" },
      { nameEn: "Golden", nameAr: "جولد", hex: "#D4AF37", aliasOnly: true },
      { nameEn: "Rose Gold", nameAr: "روز جولد", hex: "#B76E79", aliasOnly: true },
    ],
  },
  {
    key: "silver",
    nameAr: "فضي",
    nameEn: "Silver",
    hex: "#C0C0C0",
    swatch: "linear-gradient(135deg, #FFFFFF 0%, #D9DCE1 40%, #ABAFB7 100%)",
    members: [
      { nameEn: "Silver", nameAr: "فضي", hex: "#C0C0C0" },
      { nameEn: "Silver", nameAr: "سلفر", hex: "#C0C0C0", aliasOnly: true },
      { nameEn: "Metallic Gunmetal", nameAr: "رصاصي ميتاليك", hex: "#71797E" },
      { nameEn: "Platinum", nameAr: "بلاتيني", hex: "#E5E4E2" },
    ],
  },
  {
    key: "neutral",
    nameAr: "بيج",
    nameEn: "Beige",
    filterAr: "بيج وأوف وايت",
    filterEn: "Beige & off-white",
    hex: "#F5F5DC",
    members: [
      { nameEn: "Beige", nameAr: "بيج", hex: "#F5F5DC" },
      { nameEn: "Off White", nameAr: "أوف وايت", hex: "#FAF9F6" },
      { nameEn: "Linen", nameAr: "كتاني", hex: "#E9DCC9" },
      { nameEn: "Bone White", nameAr: "عظمي", hex: "#F9F6EE" },
      { nameEn: "Parchment", nameAr: "رقي", hex: "#FCF5E5" },
      { nameEn: "Sugar White", nameAr: "سكري", hex: "#FBFAF5" },
      { nameEn: "Nude", nameAr: "نود", hex: "#E3BC9A", aliasOnly: true },
      { nameEn: "Nude", nameAr: "نودي", hex: "#E3BC9A", aliasOnly: true },
      { nameEn: "Champagne", nameAr: "شامبين", hex: "#F7E7CE", aliasOnly: true },
      { nameEn: "Champagne", nameAr: "شمبانيا", hex: "#F7E7CE", aliasOnly: true },
      { nameEn: "Ecru", nameAr: "إيكرو", hex: "#F3EFE0", aliasOnly: true },
      { nameEn: "Vanilla", nameAr: "فانيلا", hex: "#F3E5AB", aliasOnly: true },
      { nameEn: "Neutral", nameAr: "محايد", hex: "#F5F5DC", aliasOnly: true },
      { nameEn: "Taupe", nameAr: "بيج رمادي", hex: "#B3A394", aliasOnly: true },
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
      { nameEn: "Yellow", nameAr: "صفراء", hex: "#FFFF00", aliasOnly: true },
      { nameEn: "Yellow", nameAr: "صفرا", hex: "#FFFF00", aliasOnly: true },
      { nameEn: "Mustard", nameAr: "خردلي", hex: "#D9A521", aliasOnly: true },
      { nameEn: "Lemon", nameAr: "ليموني", hex: "#FAFA33", aliasOnly: true },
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
      { nameEn: "Apricot", nameAr: "مشمشي", hex: "#FBCEB1", aliasOnly: true },
      { nameEn: "Orange", nameAr: "أورنج", hex: "#FFA500", aliasOnly: true },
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
      { nameEn: "Red", nameAr: "حمراء", hex: "#D22B2B", aliasOnly: true },
      { nameEn: "Red", nameAr: "حمرا", hex: "#D22B2B", aliasOnly: true },
      { nameEn: "Wine", nameAr: "نبيتي", hex: "#722F37", aliasOnly: true },
      { nameEn: "Wine", nameAr: "نبيذي", hex: "#722F37", aliasOnly: true },
      { nameEn: "Bordeaux", nameAr: "بوردو", hex: "#5F021F", aliasOnly: true },
      { nameEn: "Maroon", nameAr: "مارون", hex: "#800000", aliasOnly: true },
      { nameEn: "Brick Red", nameAr: "قرميدي", hex: "#9C3B2E", aliasOnly: true },
      { nameEn: "Brick Red", nameAr: "طوبي", hex: "#9C3B2E", aliasOnly: true },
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
      { nameEn: "Rose", nameAr: "روز", hex: "#F4A6B7", aliasOnly: true },
      { nameEn: "Pink", nameAr: "بينك", hex: "#FFC0CB", aliasOnly: true },
      { nameEn: "Salmon", nameAr: "سلموني", hex: "#FA8072", aliasOnly: true },
      { nameEn: "Salmon", nameAr: "سلمون", hex: "#FA8072", aliasOnly: true },
      { nameEn: "Carnation", nameAr: "قرنفلي", hex: "#F7A8B8", aliasOnly: true },
      { nameEn: "Magenta", nameAr: "ماجنتا", hex: "#FF0090", aliasOnly: true },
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
      { nameEn: "Mauve", nameAr: "موف", hex: "#8E6C88" },
      { nameEn: "Lilac", nameAr: "ليلكي", hex: "#C8A2C8", aliasOnly: true },
      { nameEn: "Plum", nameAr: "برقوقي", hex: "#5C2751", aliasOnly: true },
      { nameEn: "Eggplant", nameAr: "باذنجاني", hex: "#483248", aliasOnly: true },
      { nameEn: "Purple", nameAr: "أرجواني", hex: "#800080", aliasOnly: true },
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
      { nameEn: "Navy", nameAr: "نيفي", hex: "#000080", aliasOnly: true },
      { nameEn: "Indigo", nameAr: "نيلي", hex: "#2E3A87", aliasOnly: true },
      { nameEn: "Baby Blue", nameAr: "لبني", hex: "#89CFF0", aliasOnly: true },
      { nameEn: "Blue", nameAr: "زرقاء", hex: "#4169E1", aliasOnly: true },
      { nameEn: "Blue", nameAr: "زرقا", hex: "#4169E1", aliasOnly: true },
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
      { nameEn: "Turquoise", nameAr: "فيروزي", hex: "#06b6d4", aliasOnly: true },
      { nameEn: "Petrol", nameAr: "بترولي", hex: "#005F6A", aliasOnly: true },
      { nameEn: "Teal", nameAr: "أزرق مخضر", hex: "#0D7377", aliasOnly: true },
      { nameEn: "Tiffany Blue", nameAr: "تيفاني", hex: "#81D8D0", aliasOnly: true },
      { nameEn: "Aqua", nameAr: "أكوا", hex: "#00CED1", aliasOnly: true },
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
      { nameEn: "Green", nameAr: "خضراء", hex: "#008000", aliasOnly: true },
      { nameEn: "Green", nameAr: "خضرا", hex: "#008000", aliasOnly: true },
      { nameEn: "Olive", nameAr: "زيتوني", hex: "#808000", aliasOnly: true },
      { nameEn: "Mint", nameAr: "مينت", hex: "#98FB98", aliasOnly: true },
      { nameEn: "Mint", nameAr: "نعناعي", hex: "#98FB98", aliasOnly: true },
      { nameEn: "Pistachio", nameAr: "فستقي", hex: "#93C572", aliasOnly: true },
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
      { nameEn: "Dark Brown", nameAr: "بني غامق", hex: "#3E2723" },
      { nameEn: "Light Brown", nameAr: "بني فاتح", hex: "#A0754F" },
      { nameEn: "Honey", nameAr: "عسلي", hex: "#B5713A" },
      { nameEn: "Camel", nameAr: "كاميل", hex: "#C19A6B", aliasOnly: true },
      { nameEn: "Havana", nameAr: "هافان", hex: "#8A5A33", aliasOnly: true },
      { nameEn: "Caramel", nameAr: "كراميل", hex: "#AF6F3A", aliasOnly: true },
      { nameEn: "Caramel", nameAr: "كاراميل", hex: "#AF6F3A", aliasOnly: true },
      { nameEn: "Cognac", nameAr: "كونياك", hex: "#9A463D", aliasOnly: true },
      { nameEn: "Chocolate", nameAr: "شوكولا", hex: "#7B3F00", aliasOnly: true },
      { nameEn: "Coffee", nameAr: "قهوجي", hex: "#6F4E37", aliasOnly: true },
      { nameEn: "Mocha", nameAr: "موكا", hex: "#6D4C3D", aliasOnly: true },
      { nameEn: "Chestnut", nameAr: "كستنائي", hex: "#954535", aliasOnly: true },
      { nameEn: "Hazelnut", nameAr: "بندقي", hex: "#A8784C", aliasOnly: true },
      { nameEn: "Copper", nameAr: "نحاسي", hex: "#B87333", aliasOnly: true },
      { nameEn: "Bronze", nameAr: "برونزي", hex: "#A97142", aliasOnly: true },
      { nameEn: "Rust", nameAr: "صدئ", hex: "#A5492A", aliasOnly: true },
      { nameEn: "Earth", nameAr: "ترابي", hex: "#A07855", aliasOnly: true },
      { nameEn: "Leopard Print", nameAr: "نمري", hex: "#C19A6B", aliasOnly: true },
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
      { nameEn: "Ash Gray", nameAr: "سكني", hex: "#6B6E70" },
      { nameEn: "Grey", nameAr: "فيراني", hex: "#8A8D8F", aliasOnly: true },
    ],
  },

];

export function normalizeArabic(s: string): string {
  return s
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .trim();
}
/** The names that a product's colours are saved under: no two are the same. A sale finds its colour by the name, so under one
    name for two a piece of the second would come off the first one's shelf. */
export function namesApart(names: string[]): string[] {
  const taken = new Set<string>(), read = (name: string) => normalizeArabic(name.toLowerCase()).replace(/\s+/g, " ");
  return names.map((typed) => {
    const own = typed.trim();
    let name = own;
    for (let n = 2; own && taken.has(read(name)); n++) name = `${own} ${n}`;
    taken.add(read(name));
    return name;
  });
}

function normalizeKey(s: string): string {
  return normalizeArabic(s.toLowerCase().trim());
}

const ALL_NAMES = new Map<string, { family: ColorFamily; member: ColorMember }>();
for (const aliases of [false, true]) {
  for (const family of COLOR_FAMILIES) for (const member of family.members) {
    if (!!member.aliasOnly !== aliases) continue;
    // Another spelling never takes the place of a colour's own name.
    for (const name of [member.nameEn, member.nameAr]) if (!aliases || !ALL_NAMES.has(normalizeKey(name))) ALL_NAMES.set(normalizeKey(name), { family, member });
  }
}

/* More ways shops write a colour. They name a product's colour and put it under the right filter, and that is
   all: they are not in the lists above, so the search and the chat still read "جينز" as jeans and "قهوة" as coffee. */
const ALSO_WRITTEN: [ar: string, en: string, family: string, hex: string][] = [
  ["سيلفر", "Silver", "silver", "#C0C0C0"],
  ["شمباني", "Champagne", "neutral", "#F7E7CE"],
  ["لحمي", "Nude", "neutral", "#E3BC9A"],
  ["حليبي", "Milk White", "neutral", "#FBF7EC"],
  ["زهر", "Pink", "pink", "#FFC0CB"],
  ["بيبي بينك", "Baby Pink", "pink", "#F4C2C2"],
  ["عنبي", "Grape", "purple", "#5B2A54"],
  ["بيبي بلو", "Baby Blue", "blue", "#89CFF0"],
  ["جينز", "Denim", "blue", "#4F6D8F"],
  ["دنيم", "Denim", "blue", "#4F6D8F"],
  ["تفاحي", "Apple Green", "green", "#8DB600"],
  ["جلد نمر", "Leopard Print", "brown", "#C19A6B"],
  ["شوكولاتة", "Chocolate", "brown", "#7B3F00"],
  ["قهوة", "Coffee", "brown", "#6F4E37"],
  ["كابتشينو", "Cappuccino", "brown", "#A87E5D"],
  ["تان", "Tan", "brown", "#C68E5B"],
];
for (const [nameAr, nameEn, familyKey, hex] of ALSO_WRITTEN) {
  const family = COLOR_FAMILIES.find((f) => f.key === familyKey)!;
  if (!ALL_NAMES.has(normalizeKey(nameAr))) ALL_NAMES.set(normalizeKey(nameAr), { family, member: { nameEn, nameAr, hex, aliasOnly: true } });
}

/* The colours a name says, word by word: "بني غامق" is brown, "أسود وأبيض" black and white, "ذهبي وردي"
   (rose gold) gold and not pink. Whole words only: "لبني" (baby blue) is not "بني", "multicolored" not red. */
const PHRASES = new Map<string, string>();
const wordsOf = (name: string) => normalizeKey(name).split(/[^a-z0-9\u0600-\u06ff]+/).filter(Boolean);
ALL_NAMES.forEach(({ family }, name) => PHRASES.set(wordsOf(name).join(" "), family.key));
const LONGEST = Math.max(...Array.from(PHRASES.keys(), (phrase) => phrase.split(" ").length));
/** "والأبيض" → والابيض, الابيض, ابيض; "ورديه" → وردي. */
const formsOf = (word: string): string[] => {
  const forms = [word];
  for (const prefix of ["و", "ال", "وال", "بال"]) if (word.startsWith(prefix) && word.length > prefix.length + 2) forms.push(word.slice(prefix.length));
  return [...forms, ...forms.filter((f) => f.endsWith("يه")).map((f) => f.slice(0, -1))];
};
const namedCache = new Map<string, string[]>();

/** The filter colours a colour's name says, in the order it says them; none when it says no colour ("داكن", "مشكل"). */
export function familiesInName(name: unknown): string[] {
  const text = String(name ?? "").trim();
  if (!text) return [];
  const known = namedCache.get(text);
  if (known) return known;
  const found: string[] = [];
  const add = (key: string | undefined) => { if (key && !found.includes(key)) found.push(key); };
  const words = wordsOf(text);
  for (let i = 0; i < words.length; i++) {
    let taken = 0;
    for (let size = Math.min(LONGEST, words.length - i); size > 0 && !taken; size--) {
      const rest = words.slice(i + 1, i + size);
      const key = formsOf(words[i]).map((first) => PHRASES.get([first, ...rest].join(" "))).find(Boolean);
      if (key) { add(key); taken = size; }
    }
    if (taken) i += taken - 1;
  }
  if (namedCache.size > 5000) namedCache.clear();
  namedCache.set(text, found);
  return found;
}

export function getColorFamily(colorName: string): ColorFamily | null {
  const key = familiesInName(colorName)[0];
  return (key && COLOR_FAMILIES.find((family) => family.key === key)) || null;
}

/** The shop's own colour names (site setting "color_names"), for colours the built-in list does not know. */
let CUSTOM_COLOR_NAMES: Record<string, { ar?: string; en?: string }> = {};
export function setCustomColorNames(map: Record<string, { ar?: string; en?: string }> | null | undefined) {
  CUSTOM_COLOR_NAMES = {};
  for (const [name, value] of Object.entries(map || {})) CUSTOM_COLOR_NAMES[String(name).trim().toLowerCase()] = value || {};
}

/* Words that say how a colour looks, not which one it is; a stuff ("Leather") goes after the colour. */
const LOOKS = new Map<string, { en: string; after?: boolean }>(
  Object.entries({
    "فاتح": "Light", "غامق": "Dark", "داكن": "Dark", "مطفي": "Matte", "مط": "Matte", "لامع": "Shiny", "لماع": "Shiny", "لميع": "Patent",
    "محروق": "Burnt", "معدني": "Metallic", "ميتاليك": "Metallic", "عسكري": "Army", "باستيل": "Pastel", "شفاف": "Clear", "ملون": "Multicolor",
    "متعدد الالوان": "Multicolor", "مشكل": "Mixed", "مشجر": "Floral", "مورد": "Floral", "منقط": "Dotted", "مخطط": "Striped", "كاروهات": "Checked", "ساده": "Plain",
    "جلد افعي": "Snake Print", "ثعباني": "Snake Print", "كروكو": "Croco",
    "جلد": ">Leather", "شمواه": ">Suede", "شامواه": ">Suede", "مخمل": ">Velvet", "مخملي": ">Velvet", "ساتان": ">Satin", "قماش": ">Fabric", "جليتر": ">Glitter", "خيش": ">Jute",
  }).map(([ar, en]) => [normalizeKey(ar), en.startsWith(">") ? { en: en.slice(1), after: true } : { en }] as const),
);
const NAMED = new Map<string, string>();
ALL_NAMES.forEach(({ member }, name) => { if (!NAMED.has(wordsOf(name).join(" "))) NAMED.set(wordsOf(name).join(" "), member.nameEn); });

/** "أسود لميع" → "Patent Black", "أبيض وأسود" → "White & Black"; null when one of its words is not known. */
function englishByWords(name: string): string | null {
  const words = wordsOf(name);
  const before: string[] = [], colours: string[] = [], after: string[] = [];
  for (let i = 0; i < words.length; ) {
    let taken = 0;
    for (let size = Math.min(LONGEST, words.length - i); size > 0 && !taken; size--) {
      const rest = words.slice(i + 1, i + size);
      for (const first of formsOf(words[i])) {
        const phrase = [first, ...rest].join(" "), colour = NAMED.get(phrase), look = LOOKS.get(phrase);
        if (!colour && !look) continue;
        (colour ? colours : look!.after ? after : before).push(colour ?? look!.en);
        taken = size;
        break;
      }
    }
    if (!taken) return null;
    i += taken;
  }
  return [...before, colours.join(" & "), ...after].filter(Boolean).join(" ") || null;
}

export function translateColorName(colorName: string, targetLang: "ar" | "en"): string {
  const custom = CUSTOM_COLOR_NAMES[String(colorName || "").trim().toLowerCase()]?.[targetLang];
  if (custom) return custom;
  const key = normalizeKey(colorName);
  const exact = ALL_NAMES.get(key);
  if (exact) return targetLang === "ar" ? exact.member.nameAr : exact.member.nameEn;
  if (targetLang === "en" && /[\u0600-\u06ff]/.test(key)) return englishByWords(colorName) ?? colorName;
  return colorName;
}

/** A piece's colour as the till shows it: in Arabic the shop's own word stays, in English it is translated. */
export function pieceColour(colorName: string | null | undefined, ar: boolean): string {
  const name = String(colorName || "").trim();
  if (!name || (ar && /[\u0600-\u06ff]/.test(name))) return name;
  return translateColorName(name, ar ? "ar" : "en");
}

/** Whether a colour of a product is already this one of the palette, in either language. */
export const isColorNamed = (name: string, member: ColorMember): boolean => {
  const key = normalizeKey(name);
  return !!key && (key === normalizeKey(member.nameAr) || key === normalizeKey(member.nameEn));
};

export function getMemberHex(colorName: string): string | null {
  const key = normalizeKey(colorName);
  const exact = ALL_NAMES.get(key);
  if (exact) return exact.member.hex;
  return null;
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
  if (chroma < 0.05) return l < 0.25 ? "black" : l > 0.88 ? "white" : "gray";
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
  // Light, muted, warm tones: beige, linen, cream, sand.
  if (l > 0.8 && chroma < 0.2 && h >= 20 && h < 70) return "neutral";
  if (l > 0.65 && chroma <= 0.3 && h >= 20 && h < 50) return "neutral";
  // Greyish cool mid-tones: slate / gunmetal.
  if (chroma < 0.16 && l >= 0.3 && l <= 0.85 && h >= 170 && h < 260) return "gray";

  // Dark and dull: browns with a red tint; muted light reds are dusty pinks; wine and burgundy are reds.
  if (h < 15 && l < 0.4 && (s < 0.35 || (h >= 12 && l < 0.3))) return "brown";
  if (h < 20 && l > 0.75) return "pink";
  if (h < 15 || h >= 345) return l > 0.7 || (l > 0.5 && s < 0.45) ? "pink" : "red";
  if (h >= 325 && l < 0.4 && s >= 0.5) return "red";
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

/** What a colour code is called: the nearest name inside the family its hue gives ("#3a261d" → بني, never أسود). */
export function nameOfColorCode(hex: string, lang: "ar" | "en"): string {
  const names = (members: ColorMember[]) => members.filter((m) => !m.aliasOnly && !/print|tiger/i.test(m.nameEn));
  const rgb = (code: string) => [1, 3, 5].map((at) => parseInt(code.slice(at, at + 2), 16));
  const family = resolveColorFamily(hex);
  if (!family || !/^#[0-9a-f]{6}$/i.test(hex)) return "";
  const own = rgb(hex);
  const far = (member: ColorMember) => rgb(member.hex).reduce((sum, v, i) => sum + (v - own[i]) ** 2, 0);
  const near = names(family.members).reduce((best, member) => (far(member) < far(best) ? member : best));
  return lang === "ar" ? near.nameAr : near.nameEn;
}

/* ─── The shop's colour filter ──────────────────────────────────────────────────
   One rule for the filter, the search, the chat and the circles on the cards. */

/** One colour of a product, as it is saved. `colorTags`: the filter colours picked in the product's form. */
export interface ColorLike { name?: string | null; colorCode?: string | null; colorTags?: unknown }

const FAMILY_KEYS = new Set(COLOR_FAMILIES.map((family) => family.key));
/** The product has no colour of its own ("Default" is what is saved for it). */
const NO_COLOR = /^(default|افتراضي|بدون لون|لون واحد|one colou?r)$/i;
/** The form's colour before one is picked. */
const NOT_PICKED = /^#?0{3}(0{3})?$/;

/**
 * The filter colours of one colour of a product. Its NAME decides: "جملي" is brown whatever was
 * saved beside it (years of products carry a tag that was once guessed from the colour code, camel as
 * gold and dark brown as black). A piece in several colours keeps the others that were picked for it.
 * A name that says no colour goes by what was picked, then by the colour code.
 */
export function colorFamiliesOf(color: ColorLike | null | undefined): string[] {
  const picked = Array.isArray(color?.colorTags) ? Array.from(new Set(color!.colorTags.map(String))).filter((key) => FAMILY_KEYS.has(key)) : [];
  const name = String(color?.name ?? "").trim();
  const named = familiesInName(name);
  if (named.length) return picked.some((key) => named.includes(key)) ? [...named, ...picked.filter((key) => !named.includes(key))] : [...named];
  if (picked.length || !name || NO_COLOR.test(name)) return picked;
  const code = String(color?.colorCode ?? "").trim();
  const seen = NOT_PICKED.test(code) ? null : resolveColorFamily(code);
  return seen ? [seen.key] : [];
}

/** What a colour's circle shows: the colour itself, and beside it the other colours of a piece that has several. */
export function swatchesOf(color: ColorLike): string[] {
  const families = colorFamiliesOf(color).map((key) => COLOR_FAMILIES.find((family) => family.key === key)!);
  const code = String(color.colorCode ?? "").trim();
  // Never picked: the name knows better than the form's black.
  const own = code && !(NOT_PICKED.test(code) && families[0] && families[0].key !== "black") ? code : getMemberHex(String(color.name ?? "")) ?? families[0]?.hex ?? "#d1d5db";
  return [own, ...families.slice(1).map((family) => family.hex)];
}

interface ColoredProduct { colorVariants?: unknown; colors?: unknown }
const productFamilies = new WeakMap<object, Set<string>>();

/** Every filter colour a product is found under. */
export function productColorFamilies(product: ColoredProduct): Set<string> {
  let keys = productFamilies.get(product);
  if (!keys) {
    const variants: ColorLike[] = Array.isArray(product.colorVariants) && product.colorVariants.length ? product.colorVariants : (Array.isArray(product.colors) ? product.colors : []).map((name) => ({ name: String(name) }));
    keys = new Set(variants.flatMap(colorFamiliesOf));
    productFamilies.set(product, keys);
  }
  return keys;
}

/** Whether a product comes in one of the colours picked in the filter (none picked: every product). */
export const productInColors = (product: ColoredProduct, picked: readonly string[]): boolean => {
  if (!picked.length) return true;
  const own = productColorFamilies(product);
  return picked.some((key) => own.has(key));
};

/** How a family's circle is painted. A metal's light runs over the whole circle, its thin edge included: a
 *  gradient that starts at the edge begins again under it, and showed as a square inside the circle. */
export const swatchStyle = (family: { hex: string; swatch?: string }): { background: string } =>
  ({ background: family.swatch ? `${family.swatch} border-box` : family.hex });

export interface GroupedColor { familyKey: string; nameAr: string; nameEn: string; hex: string; swatch?: string }

/** Main colours first, then the rest from light to dark. */
const FILTER_ORDER = ["black", "white", "neutral", "brown", "gold", "silver", "gray", "red", "pink", "purple", "blue", "turquoise", "green", "yellow", "orange"];

/** The colours worth a circle in the filter: the ones these products come in. */
export function colorGroupsOf(products: readonly ColoredProduct[]): GroupedColor[] {
  const present = new Set<string>();
  for (const product of products) productColorFamilies(product).forEach((key) => present.add(key));
  return FILTER_ORDER.flatMap((key) => {
    const family = COLOR_FAMILIES.find((f) => f.key === key);
    if (!family || family.hideInFilters || !present.has(key)) return [];
    return [{ familyKey: key, nameAr: family.filterAr ?? family.nameAr, nameEn: family.filterEn ?? family.nameEn, hex: family.hex, swatch: family.swatch }];
  });
}
