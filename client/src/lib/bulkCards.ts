/* The products of the bulk upload and the photos they are made of. A photo is a product by itself, or one colour of the
   product that the admin made of a group of photos. When the groups change, the products made of them follow. */

export interface CardVariant {
  name: string;
  colorCode: string;
  mainImage?: string;
}
export interface Card {
  /** Its main photo. A product is known by it. */
  imageUrl: string;
  name: string;
  nameAr: string;
  nameEn?: string;
  description: string;
  descriptionEn?: string;
  variants: CardVariant[];
  extraImages?: string[];
  videoUrl?: string;
}
/** The group each photo is in, for those that are in one. */
export type PhotoGroups = Record<string, number>;

/** Every photo that already has a product card here (its AI work is done and saved). */
export const photosWithCards = (cards: Card[]) =>
  new Set(cards.flatMap((p) => [p.imageUrl, ...p.variants.map((v) => v.mainImage || ""), ...(p.extraImages || [])]).filter(Boolean));

export const without = <T,>(all: Record<string, T>, photos: Set<string>): Record<string, T> =>
  Object.fromEntries(Object.entries(all).filter(([photo]) => !photos.has(photo)));

// ── A product in several colours: they are said once, in its description, and not in its name ──
const ARABIC_COLOR_WORDS = [
  // Basic colors
  "أحمر","أسود","أبيض","أزرق","أخضر","أصفر","وردي","بنفسجي","برتقالي",
  "بيج","رمادي","ذهبي","فضي","بني","زيتي","كحلي","تركواز","كريمي",
  // Extended fashion colors
  "خمري","عنابي","نيلي","قرمزي","مشمشي","فيروزي","ليلكي","بلاتيني",
  "نحاسي","برونزي","خردلي","زهري","سلمون","فحمي","ترابي","سماوي",
  "رصاصي","قهوي","توتي","عقيقي","لبني","قرنفلي","ليموني","موف",
  "مارون","لافندر","بيرل","شامبين","أوف وايت","أوف-وايت","تيفاني",
  "صدئ","خوخي","أرجواني","نعناعي","كاراميل","شوكولاتي","طوبي","دموي",
];
// Longest first, so compound words like "أوف وايت" are removed before "أبيض".
const LONGEST_FIRST = [...ARABIC_COLOR_WORDS].sort((a, b) => b.length - a.length);
const stripArabicColors = (text: string) => LONGEST_FIRST.reduce((left, color) => left.split(color).join(""), text || "").replace(/\s{2,}/g, " ").trim();
const ONE_COLOR = `(?:${LONGEST_FIRST.join("|")})`;
const SAID = new RegExp(`متوفر باللون ${ONE_COLOR}(?: و${ONE_COLOR})*`);
const unsaid = (text = "") => (SAID.test(text) ? text.replace(SAID, "").replace(/\s{2,}/g, " ").trim() : text);
/** «متوفر باللون أسود وبيج», for the colours that its colours (and its name) name. */
function colorList(p: Card): string {
  const colors: string[] = [];
  for (const text of [...p.variants.map((v) => v.name || ""), p.name || "", p.nameAr || ""])
    for (const color of ARABIC_COLOR_WORDS) if (text.includes(color) && !colors.includes(color)) colors.push(color);
  return colors.length ? `متوفر باللون ${colors.join(" و")}` : "";
}
function injectAfterWords(text: string, phrase: string, n = 12): string {
  if (!phrase || !text) return text;
  const words = text.split(/\s+/);
  if (words.length <= n) return `${text} ${phrase}`;
  words.splice(n, 0, phrase);
  return words.join(" ");
}
/** Its description, with the colours that were written in it as they are now. */
export function colorsSaidAgain(p: Card): string {
  const list = colorList(p);
  return list ? p.description.replace(SAID, list) : unsaid(p.description);
}
function sayColors<C extends Card>(p: C): C {
  if (p.variants.length < 2) return p;
  return { ...p, name: stripArabicColors(p.name), nameAr: stripArabicColors(p.nameAr), description: injectAfterWords(p.description, colorList(p)) };
}

/** Several photos as one product: the first one's, with the colour (or, when it is the same colour, only the photo) of the others. */
function join<C extends Card>([first, ...others]: C[]): C {
  if (!others.length) return first;
  const variants = [...first.variants], extraImages = [...(first.extraImages ?? [])];
  for (const other of others) {
    for (const v of other.variants) if (!variants.some((had) => had.colorCode.toLowerCase() === v.colorCode.toLowerCase())) variants.push(v);
    extraImages.push(other.imageUrl, ...(other.extraImages ?? []));
  }
  return sayColors({ ...first, variants, extraImages: Array.from(new Set(extraImages)), videoUrl: first.videoUrl ?? others.find((o) => o.videoUrl)?.videoUrl });
}

/** A product without one of its colours, and the photos that go with it. When its main photo is one of them, the next colour's
    takes its place; the last photo a product has stays. */
export function withoutColor<C extends Card>(card: C, color: number, answers: Record<string, Card>): { card: C; gone: string[] } {
  const { mainImage } = card.variants[color], variants = card.variants.filter((_, i) => i !== color);
  const code = (photo: string) => answers[photo]?.variants[0]?.colorCode.toLowerCase();
  const others = new Set(variants.map((v) => v.mainImage));
  // (Another photo of the same colour is only beside it.)
  const its = mainImage ? [mainImage, ...(card.extraImages ?? []).filter((u) => u !== mainImage && !others.has(u) && code(u) && code(u) === code(mainImage))] : [];
  const imageUrl = its.includes(card.imageUrl) ? variants.find((v) => v.mainImage)?.mainImage : card.imageUrl;
  const gone = imageUrl ? its : its.filter((u) => u !== card.imageUrl);
  const extraImages = (card.extraImages ?? []).filter((u) => !gone.includes(u) && u !== imageUrl);
  return { card: { ...card, imageUrl: imageUrl ?? card.imageUrl, variants, extraImages, description: colorsSaidAgain({ ...card, variants }) }, gone };
}

const TEXTS = ["name", "nameAr", "nameEn", "description", "descriptionEn"] as const;

/**
 * The products, when the photos are grouped as they are in `groups`. `fresh`: photos that have no product yet, each filled in
 * by itself. A product whose photos are still together stays as it is. The others are made again, and keep what was typed on
 * them: their price, category and sizes, and the words that were changed by hand. `answers`: what the AI wrote of each photo
 * alone. (The same list comes back when nothing changes.)
 */
export function cardsByGroups<C extends Card>(cards: C[], fresh: C[], groups: PhotoGroups, answers: Record<string, C>): C[] {
  /** The photos a product is made of. Those that were only added to it by hand are not. */
  const ownPhotos = (card: C) => [card.imageUrl, ...card.variants.map((v) => v.mainImage || "")].filter(Boolean);
  const taken = new Set(cards.flatMap(ownPhotos));
  const photosOf = new Map(cards.map((card) => {
    const own = ownPhotos(card), groupsOfOwn = new Set(own.map((u) => groups[u]).filter(Boolean));
    return [card, Array.from(new Set([...own, ...(card.extraImages ?? []).filter((u) => !taken.has(u) && (u in answers || groupsOfOwn.has(groups[u])))]))];
  }));
  const grouped = new Map<number, Set<string>>();
  for (const photo of [...Array.from(photosOf.values()).flat(), ...fresh.map((c) => c.imageUrl)]) {
    const group = groups[photo];
    if (group) grouped.set(group, (grouped.get(group) ?? new Set()).add(photo));
  }
  const together = (photo: string) => Array.from(grouped.get(groups[photo]) ?? [photo]);
  const stays = (card: C) => {
    const photos = photosOf.get(card)!, now = together(photos[0]);
    if (now.length === photos.length && photos.every((u) => now.includes(u))) return true;
    // Made before the answers were kept, and in no group: nothing says that its photos part.
    return photos.length > 1 && photos.every((u) => !groups[u] && !(u in answers));
  };

  /** One photo of a product by itself, with its colour as it is on the product now. */
  const alone = (card: C, photo: string): C => {
    const main = photo === card.imageUrl, photos = photosOf.get(card)!, answer = answers[photo] as C | undefined;
    const own = (u: string) => card.variants.find((v) => v.mainImage === u);
    const code = (u: string) => answers[u]?.variants[0]?.colorCode.toLowerCase();
    // (Two photos of one colour have it once.)
    const twin = photos.find((u) => u !== photo && own(u) && code(u) && code(u) === code(photo));
    // (The main photo's colour may have been changed for one that was added by hand, which has no photo yet.)
    const variant = own(photo) ?? (twin && own(twin)) ?? (main ? card.variants.find((v) => !v.mainImage) : answer?.variants[0] ?? card.variants[0]);
    const made = photos.every((u) => u in answers) ? join(photos.map((u) => answers[u])) : null;
    const words = Object.fromEntries(TEXTS.map((key) => {
      const typed = !answer || (main && !!made && unsaid(card[key]) !== unsaid(made[key]));
      return [key, typed ? unsaid(card[key]) : answer[key]];
    }));
    return {
      ...card,
      ...words,
      imageUrl: photo,
      variants: [...(variant ? [{ ...variant, mainImage: photo }] : []), ...(main ? card.variants.filter((v) => !v.mainImage && v !== variant) : [])],
      extraImages: main ? (card.extraImages ?? []).filter((u) => !photos.includes(u)) : [],
      videoUrl: main ? card.videoUrl : undefined,
    };
  };

  const again = cards.filter((card) => !stays(card));
  if (!again.length && !fresh.length) return cards;
  const single = new Map<string, C>();
  for (const card of again) for (const photo of photosOf.get(card)!) if (!single.has(photo)) single.set(photo, alone(card, photo));
  for (const card of fresh) if (!single.has(card.imageUrl)) single.set(card.imageUrl, card);

  /** A product is made at its first photo: the main one of a product that is there already, whose others follow, and then those that join it. */
  const mains = new Set(cards.map((card) => card.imageUrl)), placed = new Set<string>();
  const place = (photo: string): C[] => {
    const photos = together(photo).filter((u) => single.has(u)), first = photos.find((u) => mains.has(u)) ?? photos[0];
    if (first !== photo || placed.has(photo)) return [];
    placed.add(photo);
    const its = Array.from(photosOf.values()).find((all) => all.includes(first)) ?? [first];
    const rank = (u: string) => (u === first ? 0 : its.includes(u) ? 1 : 2);
    return [join(photos.sort((u, v) => rank(u) - rank(v)).map((u) => single.get(u)!))];
  };
  return [
    ...cards.flatMap((card) => (again.includes(card) ? photosOf.get(card)!.flatMap(place) : [card])),
    ...fresh.flatMap((card) => place(card.imageUrl)),
  ];
}

/** The groups, with these sets of photos (that the AI saw are one product) in one group each. */
export function withGroups(groups: PhotoGroups, sets: string[][], nextId: number): { groups: PhotoGroups; nextId: number } {
  let all = { ...groups };
  for (const photos of sets) {
    if (photos.length < 2) continue;
    const had = new Set(photos.map((u) => all[u]).filter(Boolean)), id = had.values().next().value ?? nextId++;
    all = Object.fromEntries(Object.entries(all).map(([u, group]) => [u, had.has(group) ? id : group]));
    for (const u of photos) all[u] = id;
  }
  return { groups: all, nextId };
}
