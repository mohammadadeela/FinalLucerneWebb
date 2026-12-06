/**
 * Keeps the AI's product names in the right language.
 *
 * The store stores TWO names for a product:
 *   - `name`   → the main name, ARABIC (the Arabic shop and the admin tools read it)
 *   - `nameEn` → the English name (the English shop shows it)
 *
 * The AI sometimes mixes them up (English in `name`, Arabic in `nameEn`). These
 * helpers only ever MOVE a text to the field of its own language. They never
 * translate and never copy Arabic into the English field or English into the
 * Arabic field, so the two names can't both end up English (or both Arabic).
 */

const ARABIC_RE = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const LATIN_RE = /[A-Za-z]/;

export function hasArabicText(s: unknown): boolean {
  return typeof s === "string" && ARABIC_RE.test(s);
}

/** English text = has Latin letters and no Arabic letters at all. */
export function isEnglishText(s: unknown): boolean {
  return typeof s === "string" && LATIN_RE.test(s) && !ARABIC_RE.test(s);
}

function clean(s: unknown): string {
  return typeof s === "string" ? s.trim() : "";
}

/**
 * Returns the Arabic text and the English text out of the three candidates the
 * AI gave (main text, its "Ar" twin, and the English one).
 *  - Arabic = the first candidate that really contains Arabic letters.
 *  - English = the English candidate if it is English; otherwise an English-only
 *    main/Ar text that the AI put in the wrong field. Otherwise empty.
 * When there is no Arabic at all, the main text is kept as it was (nothing is
 * invented and nothing is overwritten).
 */
export function splitArabicEnglish(
  main: unknown,
  mainAr: unknown,
  en: unknown,
): { ar: string; arTwin: string; en: string } {
  const m = clean(main);
  const a = clean(mainAr);
  const e = clean(en);

  const ar = hasArabicText(m) ? m : hasArabicText(a) ? a : "";

  let english = "";
  if (isEnglishText(e)) english = e;
  else if (isEnglishText(m)) english = m;
  else if (isEnglishText(a)) english = a;

  if (!ar) {
    // No Arabic anywhere: leave the main fields exactly as they came.
    return { ar: m, arTwin: a, en: english };
  }
  return { ar, arTwin: ar, en: english };
}

/** Fixes name / nameAr / nameEn (and the description trio) of one AI result in place. */
export function normalizeAiNames<T extends Record<string, any>>(data: T): T {
  if (!data || typeof data !== "object") return data;

  const names = splitArabicEnglish(data.name, data.nameAr, data.nameEn);
  (data as any).name = names.ar;
  (data as any).nameAr = names.arTwin;
  (data as any).nameEn = names.en;

  const desc = splitArabicEnglish(data.description, data.descriptionAr, data.descriptionEn);
  (data as any).description = desc.ar;
  (data as any).descriptionAr = desc.arTwin;
  (data as any).descriptionEn = desc.en;

  return data;
}
