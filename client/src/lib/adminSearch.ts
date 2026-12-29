import { normalizeText } from "@/lib/smartSearch";
import { isPhoneWriting, phoneMatchesSearch, withoutUnseen } from "@shared/phone";

/**
 * The admin's search boxes (invoices, orders, customers, products, codes, activity).
 *
 * It reads what people actually type:
 *  - a number is first an exact record number ("30" or "#30" finds invoice 30 before 300–309;
 *    with "#" only the exact one is shown when it exists), then numbers that start with it,
 *    then phones, barcodes and other numbers that contain it;
 *  - a phone number typed any way (with or without +970/+972 or the leading 0);
 *  - words in any order, each one anywhere in the record ("ريم رام الله" finds Reem from Ramallah);
 *  - Arabic spelling variants (أ/إ/آ/ا، ة/ه، ى/ي), the article and small prefixes (الكعب، بالكعب),
 *    vowel marks, Arabic-Indic digits, upper/lower case;
 *  - words still being typed (the start of a word) and small typos (one wrong letter, two in long words).
 *
 * Results come best first. When nothing matches every word, the records that match the most
 * words are shown instead (so a typo in one word never leaves the screen empty).
 */

export type SearchValue = string | number | null | undefined | false;

export interface SearchFields {
  /** Record numbers: invoice, order, product number… (matched exactly, then by their start). */
  ids?: SearchValue[];
  /** Phone numbers, matched however they were typed. */
  phones?: SearchValue[];
  /** Everything else worth finding: names, cities, products, codes, notes… */
  text?: SearchValue[];
}

type Prepared = { ids: string[]; phones: string[]; words: string[]; joined: string; digits: string };

const ARABIC = /[\u0621-\u064A]/;

/** The word without "ال" and the small letters glued before it (و، ف، ب، ك، ل). */
function bare(word: string): string {
  if (!ARABIC.test(word)) return word;
  const m = /^(?:[وف]?(?:[بكل]?ال|لل))(.{2,})$/.exec(word);
  return m ? m[1] : word;
}

/** Edit distance with an early stop (we only care about 0, 1 or 2). */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
      if (prev[j] < rowMin) rowMin = prev[j];
    }
    if (rowMin > max) return false;
  }
  return prev[b.length] <= max;
}

function prepare(f: SearchFields): Prepared {
  const clean = (v: SearchValue) => (v === null || v === undefined || v === false ? "" : String(v));
  const ids = (f.ids || []).map((v) => normalizeText(clean(v)).replace(/\s+/g, "")).filter(Boolean);
  const phones = (f.phones || []).map(clean).filter(Boolean);
  const texts = (f.text || []).map((v) => normalizeText(clean(v))).filter(Boolean);
  const words = new Set<string>();
  for (const t of texts) for (const w of t.split(" ")) if (w) { words.add(w); words.add(bare(w)); }
  const joined = texts.join(" ");
  return { ids, phones, words: Array.from(words), joined, digits: joined.replace(/\D+/g, " ") };
}

/** How well one typed word fits the record (0 = not at all). */
function wordScore(token: string, p: Prepared): number {
  const t = bare(token);
  let best = 0;
  for (const w of p.words) {
    if (w === token || w === t) return 100;
    if (w.startsWith(t) || w.startsWith(token)) best = Math.max(best, 75);
    else if (t.length >= 2 && w.includes(t)) best = Math.max(best, 45);
    else if (best < 25 && t.length >= 4 && !/^\d+$/.test(t)) {
      const max = t.length >= 7 ? 2 : 1;
      // a typo, or a word still being typed with a typo in it
      if (within(t, w, max) || (w.length > t.length && within(t, w.slice(0, t.length), max))) best = 25;
    }
  }
  if (!best && t.length >= 2 && p.joined.includes(t)) best = 35; // across words ("رام الله" typed as "رامالله" is handled by ids/joined)
  return best;
}

export function scoreRecord(query: string, fields: SearchFields): number {
  const raw = withoutUnseen(query).trim();
  if (!raw) return 1;
  const hash = raw.startsWith("#");
  const plain = raw.replace(/^#+/, "").trim();
  const p = prepare(fields);
  const digitsOnly = normalizeText(plain).replace(/\s+/g, "");
  const isNumber = /^\d+$/.test(digitsOnly);

  if (isNumber) {
    const n = digitsOnly.replace(/^0+(?=\d)/, "");
    let s = 0;
    for (const id of p.ids) {
      const idn = id.replace(/^0+(?=\d)/, "");
      if (idn === n) s = Math.max(s, 1000);
      else if (!hash && idn.startsWith(n)) s = Math.max(s, 600 - Math.min(100, idn.length - n.length));
      else if (!hash && n.length >= 3 && idn.includes(n)) s = Math.max(s, 300);
    }
    if (!hash && n.length >= 4 && isPhoneWriting(plain) && p.phones.some((ph) => phoneMatchesSearch(plain, ph))) s = Math.max(s, 800);
    if (!hash && s === 0 && n.length >= 2 && p.digits.split(" ").some((d) => d === n)) s = 250;
    if (!hash && s === 0 && n.length >= 3 && p.digits.includes(n)) s = 150;
    return s;
  }

  // A phone typed with spaces or a +.
  const phoneish = isPhoneWriting(plain) && plain.replace(/\D/g, "").length >= 4;
  if (phoneish && p.phones.some((ph) => phoneMatchesSearch(plain, ph))) return 800;

  const tokens = normalizeText(plain).split(" ").filter(Boolean);
  if (tokens.length === 0) return 0;
  let total = 0;
  let matched = 0;
  for (const tok of tokens) {
    const s = wordScore(tok, p);
    if (s > 0) matched++;
    total += s;
  }
  if (matched === tokens.length) return 100 + total;
  // Not every word fits: a weaker match, kept only when no record fits every word.
  return matched > 0 ? -(tokens.length - matched) * 1000 + total : 0;
}

/**
 * Filters and orders records for a search box. `fieldsOf` says what of each record can be found.
 * An empty query returns the records as they are.
 */
export function smartSearch<T>(rows: readonly T[] | null | undefined, query: string, fieldsOf: (row: T) => SearchFields): T[] {
  const list = Array.isArray(rows) ? (rows as T[]) : [];
  if (!String(query ?? "").trim()) return list.slice();
  const scored = list.map((row, i) => ({ row, i, s: scoreRecord(query, fieldsOf(row)) }));
  const full = scored.filter((x) => x.s > 0);
  const raw = String(query).trim();
  // "#30": only the exact record when there is one.
  if (raw.startsWith("#")) {
    const exact = full.filter((x) => x.s >= 1000);
    if (exact.length) return exact.sort((a, b) => a.i - b.i).map((x) => x.row);
  }
  const chosen = full.length ? full : scored.filter((x) => x.s < 0);
  return chosen.sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.row);
}

/** Does this record answer the query at all (for code that only filters)? */
export function matchesSmart(query: string, fields: SearchFields): boolean {
  return scoreRecord(query, fields) > 0;
}
