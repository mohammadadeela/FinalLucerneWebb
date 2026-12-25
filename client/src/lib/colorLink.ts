import { normalizeArabic, translateColorName } from "./colorFamilies";

/* Every colour of a product has a link of its own: /product/33?color=light-brown.

   A colour is called in the link by its English name, so a copied link stays short and readable
   (Arabic letters turn into a row of %D8%A8…). A name the shop has no English for is put
   together from the words that are known, and the rest is written in Latin letters.
   The link goes by the name and never by the place in the list: moving the colours round in the
   admin does not send an old link to another colour. Used by the shop and by the server (link
   previews, Lucy), so all of them speak of the same colour. */

interface NamedColor { name?: string | null }
interface LinkedProduct { id: number; colorVariants?: unknown }

const plain = (value: unknown): string =>
  normalizeArabic(String(value ?? "").toLowerCase())
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/^-+|-+$/g, "");

const ARABIC = /[\u0600-\u06ff]/;
/** Words that go with a colour, as they read after normalizeArabic; they come first in English: "light brown". */
const SHADES: Record<string, string> = {
  فاتح: "light", فاتحه: "light", غامق: "dark", غامقه: "dark", داكن: "dark", داكنه: "dark",
  مطفي: "matte", لامع: "shiny", لامعه: "shiny", لميع: "shiny", معدني: "metallic", مخطط: "striped", منقط: "dotted", سادة: "plain", ساده: "plain",
};
const LETTERS: Record<string, string> = {
  ا: "a", ب: "b", ت: "t", ث: "th", ج: "j", ح: "h", خ: "kh", د: "d", ذ: "th", ر: "r", ز: "z", س: "s", ش: "sh", ص: "s", ض: "d", ط: "t",
  ظ: "z", ع: "a", غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", و: "w", ي: "y", ؤ: "w", ئ: "y", ء: "",
};
const spell = (word: string) => Array.from(word, (letter) => (ARABIC.test(letter) ? LETTERS[letter] ?? "" : letter)).join("");

/** An Arabic colour name in Latin letters: "بني فاتح" → light-brown, "نهدي" → nhdy.
 *  `spelled`: letter by letter even where the English word is known. */
function inLatin(name: string, spelled = false): string {
  const shades: string[] = [], words: string[] = [];
  for (const word of normalizeArabic(name.toLowerCase()).split(/[^a-z0-9\u0600-\u06ff]+/).filter(Boolean)) {
    if (SHADES[word]) { shades.push(SHADES[word]); continue; }
    // "أسود وأبيض": the "and" is written with the word after it
    const known = spelled ? undefined : [word, word.replace(/^و/, "")].map((w) => translateColorName(w, "en")).find((en) => !ARABIC.test(en));
    words.push(known ?? spell(word));
  }
  return plain([...shades, ...words].join("-"));
}

/** What a colour is called in a link. */
export function colorKey(name: unknown): string {
  const text = String(name ?? "");
  const english = translateColorName(text, "en");
  return ARABIC.test(english) ? inLatin(text) : plain(english);
}

/** The same for all the colours of a product. Two with one name are told apart: black, black-2. */
export function colorKeys(colors: readonly NamedColor[]): string[] {
  const taken = new Set<string>();
  return colors.map((color, i) => {
    const key = colorKey(color?.name) || String(i + 1);
    let own = key;
    for (let n = 2; taken.has(own); n++) own = `${key}-${n}`;
    taken.add(own);
    return own;
  });
}

/** Which colour a link asks for: its place in the list, or -1 when it names none of them.
 *  A colour's own name in Arabic or English works as well (links from before, typed links). */
export function colorIndex(colors: readonly NamedColor[], wanted: unknown): number {
  const asked = plain(wanted);
  if (!asked) return -1;
  const byKey = colorKeys(colors).indexOf(asked);
  if (byKey >= 0) return byKey;
  return colors.findIndex(({ name }) => {
    const text = String(name ?? "");
    // (inLatin: a link made before the shop had an English name for the colour, or for a word in it.)
    return [text, translateColorName(text, "ar"), translateColorName(text, "en"), inLatin(text), inLatin(text, true)].some((n) => plain(n) === asked);
  });
}

export const productColors = (product: LinkedProduct | null | undefined): NamedColor[] =>
  Array.isArray(product?.colorVariants) ? (product.colorVariants as NamedColor[]) : [];

/** A product's link, on one of its colours (its place, or its name). A product in one colour has one link. */
export function productHref(product: LinkedProduct, color?: number | string | null): string {
  const colors = productColors(product);
  const at = typeof color === "number" ? color : colorIndex(colors, color);
  const base = `/product/${product.id}`;
  return colors.length > 1 && at >= 0 && at < colors.length ? `${base}?color=${encodeURIComponent(colorKeys(colors)[at])}` : base;
}

/** The same when only the product's number and the colour's name are known (an old order, a cart line). */
export function productHrefById(id: number, colorName?: string | null): string {
  const key = colorKey(colorName);
  return `/product/${id}${key && key !== "default" ? `?color=${encodeURIComponent(key)}` : ""}`;
}
