import type { Product } from "@shared/schema";

type Coded = { name: string; barcode?: string | null };
const plain = (code: unknown) => String(code ?? "").trim().toLowerCase();

/**
 * The product a scanned code belongs to, and the colour when the code is that colour's own.
 *
 * A 12-digit code is also a 13-digit one that starts with a zero: a scanner gives one and a camera the
 * other. A product with no barcode has its number on the label printed for it, so that is looked for last.
 */
export function findByBarcode<P extends Pick<Product, "id">>(products: readonly P[], raw: string): { product: P; color?: string } | null {
  const code = plain(raw);
  if (!code) return null;
  const spellings = [code, ...(/^0\d{12}$/.test(code) ? [code.slice(1)] : /^\d{12}$/.test(code) ? [`0${code}`] : [])];
  const variants = (p: P) => (((p as any).colorVariants as Coded[] | null | undefined) || []);
  for (const one of spellings) {
    for (const product of products) {
      if (plain((product as any).barcode) === one) return { product };
      const color = variants(product).find((c) => plain(c.barcode) === one);
      if (color) return { product, color: color.name };
    }
  }
  const byNumber = products.find((p) => String(p.id) === code && !plain((p as any).barcode));
  return byNumber ? { product: byNumber } : null;
}
