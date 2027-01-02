import { Package } from "lucide-react";
import type { ColorVariant, Product } from "@shared/schema";
import { isProductNumber } from "@/lib/productNumber";
import { optimizeCloudinaryUrl, sortSizes } from "@/lib/utils";
import { opens } from "@/lib/opens";

/* What the windows of an invoice need to know about a piece: its colours and sizes, how many there are of
   each, its photo and its price. */

export const variantsOf = (p: Product | null | undefined) => ((p?.colorVariants as ColorVariant[] | undefined) || []);

export function sizesOf(p: Product, color: string): string[] {
  const variants = variantsOf(p);
  if (variants.length > 0) {
    const cv = variants.find((v) => v.name === color);
    if (!cv) return [];
    return sortSizes(Array.from(new Set([...(cv.sizes || []), ...Object.keys(cv.sizeInventory || {})])));
  }
  const inv = (p.sizeInventory as Record<string, number> | null) || {};
  return sortSizes(Array.from(new Set([...((p.sizes as string[] | null) || []), ...Object.keys(inv)])));
}

export function stockOf(p: Product, color: string, size: string): number {
  const variants = variantsOf(p);
  if (variants.length > 0) {
    const cv = variants.find((v) => v.name === color);
    if (!cv) return 0;
    const inv = cv.sizeInventory || {};
    if (size) return Math.max(0, Number(inv[size]) || 0);
    return Object.values(inv).reduce((s: number, q) => s + (Number(q) || 0), 0);
  }
  const inv = (p.sizeInventory as Record<string, number> | null) || {};
  if (size) return Math.max(0, Number(inv[size]) || 0);
  return Math.max(0, Number(p.stockQuantity) || 0);
}

export function colorStock(p: Product, color: string): number {
  const sizes = sizesOf(p, color);
  if (sizes.length === 0) return stockOf(p, color, "");
  return sizes.reduce((s, size) => s + stockOf(p, color, size), 0);
}

export function hasAnyStock(p: Product): boolean {
  const variants = variantsOf(p);
  if (variants.length > 0) return variants.some((cv) => colorStock(p, cv.name) > 0);
  return colorStock(p, "") > 0;
}

export const imageOf = (p: Product | null | undefined, color: string) =>
  variantsOf(p).find((cv) => cv.name === color)?.mainImage || p?.mainImage || "";

export const listPriceOf = (p: Product) => parseFloat((p.discountPrice as string | null) || p.price) || 0;

/** Forgiving text match: case, Arabic letter forms and diacritics don't matter. */
const fold = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();

/** Does this product answer what was typed: its number ("245", "#245"), a colour, a barcode, or words of its name in any order. */
export function answers(p: Product, search: string): boolean {
  const tokens = fold(search).split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || isProductNumber(p, search)) return true;
  const { nameEn, nameAr, barcode } = p as any;
  const haystack = fold([p.name, nameEn, nameAr, barcode, ...variantsOf(p).flatMap((cv) => [cv.name, cv.barcode])].filter(Boolean).join(" "));
  return tokens.every((token) => haystack.includes(token));
}

/** Opens large at a press, with `name` under it. `still`: it doesn't, its row is what is chosen with the press. */
export function Thumb({ src, name, still = false, className }: { src: string; name?: string; still?: boolean; className: string }) {
  return (
    <div className={`overflow-hidden rounded-lg border border-border bg-muted ${className}`}>
      {src ? (
        <img
          {...(still ? {} : opens(src, name))}
          src={optimizeCloudinaryUrl(src, 180) || src}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          onError={(event) => {
            event.currentTarget.src = "/placeholder-product.svg";
          }}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted-foreground/40">
          <Package className="h-5 w-5" />
        </div>
      )}
    </div>
  );
}

// Suggests sizes the product doesn't have configured yet, so the cashier
// can still sell a size a walk-in customer wants even though it was never
// added in the admin panel — e.g. sizes S/M present suggests L, XL, XXL;
// numeric sizes 36-39 present suggests 40, 41, 42. Mirrors the same logic
// used for the "quick add size" hints in the Products admin page.
const POS_LETTER_SIZE_SEQUENCE = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL"];
export function getPosSizeHints(existingSizes: string[]): string[] {
  const existing = new Set(existingSizes.map((s) => s.trim().toUpperCase()));
  const letterMatches = existingSizes
    .map((s) => s.trim().toUpperCase())
    .filter((s) => POS_LETTER_SIZE_SEQUENCE.includes(s));

  if (letterMatches.length > 0) {
    const maxIdx = Math.max(
      ...letterMatches.map((s) => POS_LETTER_SIZE_SEQUENCE.indexOf(s)),
    );
    const suggestions: string[] = [];
    for (
      let i = maxIdx + 1;
      i < POS_LETTER_SIZE_SEQUENCE.length && suggestions.length < 3;
      i++
    ) {
      if (!existing.has(POS_LETTER_SIZE_SEQUENCE[i]))
        suggestions.push(POS_LETTER_SIZE_SEQUENCE[i]);
    }
    return suggestions;
  }

  const numericSizes = existingSizes
    .map((s) => s.trim())
    .filter((s) => /^\d+(\.\d+)?$/.test(s))
    .map(Number)
    .sort((a, b) => a - b);

  if (numericSizes.length > 0) {
    const max = numericSizes[numericSizes.length - 1];
    let step = 1;
    if (numericSizes.length >= 2) {
      const freq: Record<number, number> = {};
      for (let i = 1; i < numericSizes.length; i++) {
        const d = numericSizes[i] - numericSizes[i - 1];
        if (d > 0) freq[d] = (freq[d] || 0) + 1;
      }
      const entries = Object.entries(freq).sort((a, b) => b[1] - a[1]);
      if (entries.length > 0) step = Number(entries[0][0]);
    }
    const suggestions: string[] = [];
    let next = max + step;
    while (suggestions.length < 3 && next < 100) {
      const label = String(Number.isInteger(next) ? next : next.toFixed(1));
      if (!existing.has(label.toUpperCase())) suggestions.push(label);
      next += step;
    }
    return suggestions;
  }

  return [];
}
