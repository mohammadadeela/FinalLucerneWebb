/**
 * A product has one main category and any number of subcategories, and every
 * subcategory lives inside one category. The shop's category pages list products by
 * their main category, so a product that is given subcategories without a main
 * category (or with a main category none of them belongs to) would never be seen
 * there. These helpers take the main category from the subcategories in that case.
 */

export type SubcategoryRef = { id: number; categoryId: number | null };

export type ResolvedCategory = {
  categoryId: number | null;
  subcategoryIds: number[];
  subcategoryId: number | null;
};

function positiveIds(values: unknown[]): number[] {
  return Array.from(new Set(values.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
}

/**
 * The main category a product should have for the given subcategories.
 *
 * - The current main category is kept when one of the subcategories belongs to it.
 * - Otherwise it becomes the category of the first `preferredIds` subcategory (the ones
 *   the admin has just chosen), or else of the first subcategory.
 * - Subcategories of the main category are put first, so the product's main
 *   subcategory always belongs to its main category.
 */
export function resolveProductCategory(
  currentCategoryId: number | null | undefined,
  subcategoryIds: unknown[],
  preferredIds: unknown[],
  subById: Map<number, SubcategoryRef>,
): ResolvedCategory {
  const ids = positiveIds(subcategoryIds);
  const current = Number.isInteger(Number(currentCategoryId)) && Number(currentCategoryId) > 0
    ? Number(currentCategoryId)
    : null;
  if (!ids.length) return { categoryId: current, subcategoryIds: [], subcategoryId: null };

  const parentOf = (id: number): number | null => {
    const parent = Number(subById.get(id)?.categoryId);
    return Number.isInteger(parent) && parent > 0 ? parent : null;
  };

  let categoryId = current;
  if (categoryId === null || !ids.some((id) => parentOf(id) === categoryId)) {
    const preferred = positiveIds(preferredIds).find((id) => ids.includes(id) && parentOf(id) !== null);
    const first = ids.find((id) => parentOf(id) !== null);
    const pick = preferred ?? first;
    if (pick !== undefined) categoryId = parentOf(pick);
  }

  const ordered = categoryId === null
    ? ids
    : [...ids.filter((id) => parentOf(id) === categoryId), ...ids.filter((id) => parentOf(id) !== categoryId)];
  return { categoryId, subcategoryIds: ordered, subcategoryId: ordered[0] ?? null };
}

export function subcategoryMap(rows: Array<{ id: number; categoryId: number | null }>): Map<number, SubcategoryRef> {
  return new Map(rows.map((row) => [Number(row.id), { id: Number(row.id), categoryId: row.categoryId == null ? null : Number(row.categoryId) }]));
}
