/* What a discount code covers. It can be limited to some categories and subcategories, and can leave some out:
   with a list, a piece in any of them counts, and one that is left out never does. */

type Scope = { categoryIds?: unknown; subcategoryIds?: unknown; categoryExcludeIds?: unknown; subcategoryExcludeIds?: unknown } | null | undefined;
type Filed = { categoryId?: number | null; subcategoryId?: number | null; subcategoryIds?: unknown } | null | undefined;

const ids = (value: unknown): number[] => (Array.isArray(value) ? value.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);

/** Whether the code is limited to, or leaves out, anything. */
export const discountIsLimited = (code: Scope): boolean =>
  [code?.categoryIds, code?.subcategoryIds, code?.categoryExcludeIds, code?.subcategoryExcludeIds].some((list) => ids(list).length > 0);

/** Whether the code's discount applies to the product. */
export function discountCoversProduct(code: Scope, product: Filed): boolean {
  const inside = new Set([...ids(product?.subcategoryIds), ...ids([product?.subcategoryId])]);
  const within = (categories: unknown, subcategories: unknown) =>
    ids(categories).includes(Number(product?.categoryId)) || ids(subcategories).some((id) => inside.has(id));
  const limited = ids(code?.categoryIds).length + ids(code?.subcategoryIds).length > 0;
  return (!limited || within(code?.categoryIds, code?.subcategoryIds)) && !within(code?.categoryExcludeIds, code?.subcategoryExcludeIds);
}
