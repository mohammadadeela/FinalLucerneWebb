import { colorFamiliesOf } from "@/lib/colorFamilies";

/* The size filter shows what she can buy: a shoe that comes in 38 but has no 38 left is not in "38", and with a
   colour picked too, it is that colour that must have the size. */

type Stock = Record<string, number> | null | undefined;
type SizedProduct = {
  colorVariants?: { name?: string; colorCode?: string; colorTags?: string[]; sizes?: string[]; sizeInventory?: Stock }[] | null;
  sizes?: unknown;
  sizeInventory?: unknown;
  stockQuantity?: number | null;
};

const left = (sizes: string[] | null | undefined, stock: Stock, any: boolean): string[] =>
  (sizes?.length ? sizes : Object.keys(stock || {})).filter((size) => (stock && stock[size] !== undefined ? Number(stock[size]) > 0 : any));

/** The sizes that are left of a product; of the picked colours only, when some are picked. */
export function sizesLeft(product: SizedProduct, colors: string[] = []): string[] {
  const any = (product.stockQuantity ?? 1) > 0;
  const variants = product.colorVariants || [];
  if (variants.length === 0) return left(product.sizes as string[], product.sizeInventory as Stock, any);
  const picked = colors.length > 0 ? variants.filter((v) => colorFamiliesOf(v as any).some((key) => colors.includes(key))) : variants;
  return Array.from(new Set(picked.flatMap((v) => left(v.sizes, v.sizeInventory, any))));
}

export const productInSizes = (product: SizedProduct, sizes: string[], colors: string[] = []): boolean =>
  sizes.length === 0 || sizesLeft(product, colors).some((size) => sizes.includes(size));

/** Every size somebody could buy from this list: the filter's buttons. */
export const sizesOf = (products: SizedProduct[]): string[] => Array.from(new Set(products.flatMap((p) => sizesLeft(p))));
