/**
 * The product number is the product's id — the number shown (and copied) on every
 * product page and on the admin product list (there padded, as #0245).
 *
 * These helpers let any product search box find a piece by its number, however it is
 * typed: "245", "#245", "#0245", "٢٤٥", "رقم 245", "رقم المنتج 245", "منتج 245",
 * "product 245", "no. 245".
 */

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

const PRODUCT_NUMBER =
  /^(?:(?:رقم|كود)(?:\s*(?:ال)?(?:منتج|قطعه|موديل|صنف))?|(?:ال)?(?:منتج|قطعه|موديل)(?:\s*(?:رقم|كود))?|(?:product|item|model)(?:\s*(?:no\.?|number|num|id|code))?|id|no\.?|number|code)?\s*[:#]?\s*#?\s*0*(\d{1,7})$/;

/** The product number typed in a search box, or null when the text is not one. */
export function typedProductNumber(query: unknown): number | null {
  const text = String(query ?? "")
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/ة/g, "ه")
    .replace(/[أإآ]/g, "ا")
    .toLowerCase()
    .trim();
  const match = PRODUCT_NUMBER.exec(text);
  if (!match) return null;
  const id = parseInt(match[1], 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** True when the search text is this product's number. */
export function isProductNumber(product: { id?: unknown } | null | undefined, query: unknown): boolean {
  const id = typedProductNumber(query);
  return id !== null && Number(product?.id) === id;
}

/** The product whose number was typed goes first; everything else keeps its order. */
export function productNumberFirst<T extends { id?: unknown }>(list: T[], query: unknown): T[] {
  const id = typedProductNumber(query);
  if (id === null) return list;
  const at = list.findIndex((p) => Number(p?.id) === id);
  if (at <= 0) return list;
  return [list[at], ...list.slice(0, at), ...list.slice(at + 1)];
}
