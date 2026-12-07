import { api } from "@shared/routes";
import { queryClient } from "@/lib/queryClient";
import { useLanguage } from "@/i18n";

/**
 * English names for lines that only carry the name an item was sold under (invoice and
 * order lines keep the product's own name). Looked up from the product list the app
 * already holds, by product number first and by the exact name second.
 */
let indexedList: unknown = null;
let enById = new Map<number, string>();
let enByName = new Map<string, string>();

function buildIndex() {
  const list = queryClient.getQueryData<any[]>([api.products.list.path]);
  if (list === indexedList) return;
  indexedList = list;
  enById = new Map();
  enByName = new Map();
  const shared = new Set<string>();
  for (const p of Array.isArray(list) ? list : []) {
    const en = typeof p?.nameEn === "string" ? p.nameEn.trim() : "";
    if (!en) continue;
    enById.set(Number(p.id), en);
    const own = String(p.nameAr || p.name || "").trim();
    if (!own || shared.has(own)) continue;
    // Two products sold under the same name but with different English names: the
    // name alone cannot tell them apart, so it is left as it is.
    if (enByName.has(own) && enByName.get(own) !== en) {
      enByName.delete(own);
      shared.add(own);
    } else {
      enByName.set(own, en);
    }
  }
}

/**
 * The name of a sold or listed line in the language being shown: in English, the
 * product's English name when it has one; otherwise the name the line already has.
 * For display only — what is saved and printed keeps the original name.
 */
export function itemName(name: unknown, productId?: unknown): string {
  const own = typeof name === "string" ? name : name == null ? "" : String(name);
  if (useLanguage.getState().language !== "en") return own;
  buildIndex();
  const id = Number(productId);
  return (Number.isFinite(id) && id > 0 ? enById.get(id) : undefined) || enByName.get(own.trim()) || own;
}

/**
 * Same, for a product object from any list: uses the English name the object carries,
 * and falls back to the lookup when the object came without one.
 */
export function productLabel(p: { id?: unknown; name?: string | null; nameEn?: string | null } | null | undefined): string {
  if (!p) return "";
  const en = typeof p.nameEn === "string" ? p.nameEn.trim() : "";
  if (en && useLanguage.getState().language === "en") return en;
  return itemName(p.name, p.id);
}
