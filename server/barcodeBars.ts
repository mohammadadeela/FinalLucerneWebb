// @ts-expect-error The library has types for a web page only. This is its encoder by itself: the same bars as on the labels.
import code128 from "jsbarcode/bin/barcodes/CODE128/CODE128_AUTO.js";

/* A product's barcode in bars, for the till's printer: the one on the product's own label (CODE 128, printed from the
   products page), so the till's scanner reads it from the paper as it does from the shoe. */

/** The till's printer puts eight dots in a millimetre. A bar is a whole number of them, or it comes out uneven. */
const DOT = 0.125;
/** The widest it can be with clear sides, without which a scanner doesn't see where it starts. */
const WIDEST = 60;
/** What is left off each side of a bar: the heat spreads the black a little, and it must not close the white beside it. */
const SPREAD = 0.08;

/** Null for what can't be read back by a scanner from an 80 mm paper: it stays written in digits alone. */
export function barcodeBars(value: string): string | null {
  if (!/^[\x20-\x7e]+$/.test(value)) return null;
  const bars: string = new code128.default(value, {}).encode().data;
  const thin = [3, 2].find((dots) => bars.length * dots * DOT <= WIDEST);
  if (!thin) return null;
  const path = Array.from(bars.matchAll(/1+/g), (run) => {
    const wide = (run[0].length - 2 * SPREAD).toFixed(2);
    return `M${(run.index + SPREAD).toFixed(2)} 0h${wide}v1h-${wide}z`;
  }).join("");
  return `<svg viewBox="0 0 ${bars.length} 1" preserveAspectRatio="none" shape-rendering="crispEdges" style="width:${bars.length * thin * DOT}mm"><path d="${path}"/></svg>`;
}
