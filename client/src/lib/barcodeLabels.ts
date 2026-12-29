import JsBarcode from "jsbarcode";

/* The labels that go on the shoes, printed from the products page and from the till: the shop, the name, the colour, the
   barcode and the price. One fills its sticker whatever the sticker's size is (60×40, 50×30, 40×30 mm…), so nothing is cut and
   none goes over to the next one. On a sheet or on a receipt roll it is 60×40 mm. */

export type Label = {
  name: string;
  color?: string | null;
  barcode: string;
  /** In shekels, as it is written on the label. */
  price?: string | null;
  /** The regular price of a piece on sale. */
  was?: string | null;
  /** How many of it are printed. */
  count: number;
};

type Sizes = Record<string, number> | null;

type Labelled = {
  name: string;
  barcode?: string | null;
  price?: string | number | null;
  discountPrice?: string | number | null;
  colorVariants?: { name?: string | null; barcode?: string | null; sizeInventory?: Sizes }[] | null;
  sizeInventory?: Sizes;
  stockQuantity?: number | null;
};

const piecesIn = (sizes?: Sizes) => Object.values(sizes ?? {}).reduce((sum, n) => sum + Math.max(0, Math.trunc(Number(n)) || 0), 0);

/** The labels of a product, colour by colour: with the colour's barcode, or the product's when it has none, and one for every
    piece of it in the shop, which is what its sizes add up to. A product that is sold out has one of each colour. */
export function labelsOf(product: Labelled, { withPrice = true } = {}): Label[] {
  const main = product.barcode?.trim();
  if (!main) return [];
  const regular = Number(product.price) || 0, sale = Number(product.discountPrice) || 0;
  const money = withPrice && regular > 0 ? (sale > 0 ? { price: sale.toFixed(0), was: regular.toFixed(0) } : { price: regular.toFixed(0) }) : {};
  const colours = new Map<string, { barcode?: string; count: number }>();
  for (const { name, barcode, sizeInventory } of product.colorVariants ?? []) {
    const color = name?.trim();
    if (color) colours.set(color, { barcode: barcode?.trim(), count: (colours.get(color)?.count ?? 0) + piecesIn(sizeInventory) });
  }
  const label = { name: product.name, barcode: main, ...money };
  const labels = colours.size > 1
    ? Array.from(colours, ([color, own]) => ({ ...label, color, barcode: own.barcode || main, count: own.count }))
    : [{ ...label, count: piecesIn(product.sizeInventory) || Math.max(0, Number(product.stockQuantity) || 0) }];
  return labels.some((l) => l.count) ? labels : labels.map((l) => ({ ...l, count: 1 }));
}

/** How many labels come out in all. */
export const labelsIn = (labels: Label[]) => labels.reduce((sum, label) => sum + label.count, 0);

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A label printer puts eight dots in a millimetre. A bar is a whole number of them, or it comes out uneven. */
const DOT = 0.125;
/** Clear space on each side of the bars, in bars: without it a scanner doesn't see where they start. */
const QUIET = 9;
/** What is left off each side of a bar: the heat spreads the black a little, and it must not close the white beside it. */
const SPREAD = 0.08;

/** The code in bars: how many of the thinnest it takes, and their drawing. Null for what can't be written in bars. */
function barsOf(code: string): { count: number; path: string } | null {
  try {
    const drawn: { encodings?: { data: string }[] } = {};
    JsBarcode(drawn, code, { format: "CODE128" });
    const bars = (drawn.encodings ?? []).map((part) => part.data).join("");
    if (!bars) return null;
    const path = Array.from(bars.matchAll(/1+/g), (run) => {
      const wide = (run[0].length - 2 * SPREAD).toFixed(2);
      return `M${(run.index + SPREAD).toFixed(2)} 0h${wide}v1h-${wide}z`;
    }).join("");
    return { count: bars.length, path };
  } catch {
    return null;
  }
}

function labelHtml(label: Label, shop: string, counts: Set<number>): string {
  const bars = barsOf(label.barcode);
  if (bars) counts.add(bars.count);
  return `<div class="label"><div class="in">
<div class="name">${esc(label.name)}</div>
${label.color ? `<div class="color">${esc(label.color)}</div>` : ""}
<div class="shop">${esc(shop)}</div>
${bars ? `<svg class="bars b${bars.count}" viewBox="0 0 ${bars.count} 1" preserveAspectRatio="none" shape-rendering="crispEdges"><path d="${bars.path}"/></svg>` : ""}
<div class="code${bars ? "" : " alone"}">${esc(label.barcode)}</div>
${label.price ? `<div class="price">${label.was ? `<s>₪${esc(label.was)}</s> ` : ""}<b>₪${esc(label.price)}</b></div>` : ""}
</div></div>`;
}

/** As thick as the label has room for: a bar is two, three or four of the printer's dots. Thinner is not read. */
const barRules = (counts: Set<number>) =>
  Array.from(counts)
    .flatMap((count) => [2, 3, 4].map((dots) => `@container (min-width:${((count + 2 * QUIET) * dots * DOT).toFixed(2)}mm){.b${count}{width:${count * dots * DOT}mm}}`))
    .join("\n");

/** The whole page, ready to print. */
export function labelsPage(labels: Label[], shop: string): string {
  const counts = new Set<number>();
  const drawn = labels.map((label) => labelHtml(label, shop, counts)).join("\n");
  return `<!DOCTYPE html><html dir="ltr"><head><meta charset="UTF-8"><title>Barcodes</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff;color:#000}
body{display:flex;flex-wrap:wrap;align-content:flex-start;font-family:"Segoe UI",Tahoma,Arial,sans-serif;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.label{width:60mm;height:40mm;overflow:hidden;border:.2mm dashed #999;break-inside:avoid;container-type:size}
/* Everything on it is measured by the label itself: --u is a hundredth of its height (or what goes with its width). */
.in{--u:min(1cqh,.66cqw);width:100cqw;height:100cqh;padding:calc(3*var(--u)) 2cqw;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;line-height:1.15}
.in>*{flex-shrink:0}
.name{max-width:100%;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;direction:rtl;font-size:calc(7.4*var(--u));line-height:1.3}
.color{max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:calc(6.6*var(--u));line-height:1.4}
.shop{white-space:nowrap;font:700 calc(6.4*var(--u))/1.3 Georgia,"Times New Roman",serif;letter-spacing:.14em}
.bars{display:block;width:92cqw;flex:1 1 0;min-height:calc(20*var(--u));max-height:calc(38*var(--u));margin:calc(1*var(--u)) 0 calc(1.2*var(--u))}
.code{direction:ltr;font-size:calc(7.2*var(--u));letter-spacing:.06em}
.code.alone{font-size:calc(11*var(--u))}
.price{direction:ltr;white-space:nowrap;font-size:calc(10.5*var(--u));line-height:1.2}
.price b{font-weight:800}
.price s{font-size:.68em}
${barRules(counts)}
@page{margin:5mm}
/* A sticker: the page is the label. (A sheet has room for several, and a roll is much longer than it is wide.) */
@media print and (max-width:115mm) and (max-height:115mm){
  @page{margin:0}
  body{display:block}
  .label{width:100vw;height:calc(100vh - .1mm);border:0}
  .label+.label{break-before:page}
}
/* A receipt roll: one under the other, in its middle. */
@media print and (max-width:115mm) and (min-height:115.1mm){
  @page{margin:0}
  body{flex-direction:column;align-items:center;flex-wrap:nowrap}
}
</style></head><body>
${drawn}
</body></html>`;
}

/** Opens them in a window of their own, with the print window over it. */
export function printLabels(kinds: Label[], shop: string): void {
  const labels = kinds.flatMap((label) => Array<Label>(label.count).fill(label));
  if (!labels.length) return;
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) return;
  win.document.write(labelsPage(labels, shop));
  win.document.close();
  // Everything is in the page already: a moment to draw it.
  setTimeout(() => {
    win.focus();
    win.print();
  }, 250);
}
