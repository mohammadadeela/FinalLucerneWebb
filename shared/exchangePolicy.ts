/**
 * The shop's exchange rules, as the admin sets them on the Exchanges page:
 *   exchange_window_days                 how long after receiving the parcel an exchange can be asked for
 *   exchange_excluded_category_ids       categories that can't be exchanged
 *   exchange_excluded_subcategory_ids    single subcategories that can't be exchanged
 *
 * Every text that states these rules (the shipping page, the terms, the chatbot) reads them
 * from here, so none of them can say something different from what the exchange feature
 * really enforces, and a rule the admin changes shows everywhere by itself.
 */
export const DEFAULT_EXCHANGE_WINDOW_DAYS = 3;

/** How many days after receiving the parcel an exchange can be asked for. */
export function exchangeWindowDays(raw: unknown): number {
  const days = parseFloat(String(raw ?? ""));
  return Number.isFinite(days) && days > 0 ? days : DEFAULT_EXCHANGE_WINDOW_DAYS;
}

/** The period in words: "one day", "3 days" / "يوم واحد", "يومين", "3 أيام". */
export function exchangeWindowLabel(days: number, lang: "ar" | "en"): string {
  if (lang === "en") return days === 1 ? "one day" : `${days} days`;
  if (days === 1) return "يوم واحد";
  if (days === 2) return "يومين";
  return Number.isInteger(days) && days >= 3 && days <= 10 ? `${days} أيام` : `${days} يوم`;
}

/** A list of ids the admin saved as JSON text, e.g. "[1,8]". */
export function parseIdList(raw: unknown): number[] {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.map(Number).filter((n) => Number.isFinite(n)) : [];
  } catch {
    return [];
  }
}

type Named = { id: number; name?: string | null; nameAr?: string | null };

/**
 * The names of what can't be exchanged, in the admin's order: whole categories first, then
 * single subcategories. A subcategory of a category that is already excluded is left out
 * (the category covers it); any other is shown with its category, e.g. "Sneakers (Shoes)".
 */
export function excludedFromExchange(
  settings: Record<string, string | undefined> | null | undefined,
  categories: Named[],
  subcategories: (Named & { categoryId?: number | null })[],
  lang: "ar" | "en",
): string[] {
  const label = (item: Named) => String((lang === "ar" ? item.nameAr || item.name : item.name || item.nameAr) || "").trim();
  const categoryIds = parseIdList(settings?.exchange_excluded_category_ids);
  const names: string[] = [];
  for (const id of categoryIds) {
    const category = categories.find((c) => Number(c.id) === id);
    if (category && label(category)) names.push(label(category));
  }
  for (const id of parseIdList(settings?.exchange_excluded_subcategory_ids)) {
    const sub = subcategories.find((s) => Number(s.id) === id);
    if (!sub || !label(sub) || categoryIds.includes(Number(sub.categoryId))) continue;
    const parent = categories.find((c) => Number(c.id) === Number(sub.categoryId));
    names.push(parent && label(parent) ? `${label(sub)} (${label(parent)})` : label(sub));
  }
  return [...new Set(names)];
}
