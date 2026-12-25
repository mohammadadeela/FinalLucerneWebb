import { stockFields, stockSheet } from "./posReturn";

/* Saving a product's page while the shop goes on selling. The page holds the stock as it was when it was opened;
   a pair sold at the till a minute later must stay sold when the page is saved. So the page also sends what it was
   opened with (`seen`), and only the difference the admin made is put on top of the stock there is now: opened
   with 5, set to 10, one sold meanwhile: 9. Checked by script/test-stock-edit.ts. */

type Sizes = Record<string, number>;
/** What the page showed of one colour when it was opened, under the name it had then (null: a product without
 *  colours). No entry: a colour made on the page. */
export type SeenStock = { name: string | null; sizeInventory: Sizes } | null | undefined;
type Colour = { name: string; sizes?: string[]; sizeInventory?: Sizes; [more: string]: unknown };

const whole = (n: unknown) => Math.max(0, Math.floor(Number(n) || 0));

export function editedSizes(now: Sizes, sent: Sizes, seen: Sizes): Sizes {
  const out: Sizes = {};
  for (const size of Object.keys(sent)) out[size] = Math.max(0, whole(now[size]) + whole(sent[size]) - whole(seen[size]));
  // A size that came back into the shop meanwhile: the page never showed it, so it did not take it off.
  for (const size of Object.keys(now)) if (!(size in sent) && !(size in seen)) out[size] = whole(now[size]);
  return out;
}

/** The colours to save for a page that sent `colours`, with their stock brought up to date, and the product's own
 *  stock fields that go with them. */
export function editedStock(product: { colorVariants?: unknown; sizeInventory?: unknown; sizes?: unknown; stockQuantity?: unknown }, colours: Colour[], seen: SeenStock[]) {
  const now = stockSheet(product);
  const colorVariants = colours.map((colour, i) => {
    const was = seen[i];
    if (!was) return colour;
    const there = now.colorVariants.find((v) => v?.name === was.name) ?? (now.colorVariants.length === 0 ? now : null);
    if (!there) return colour;
    const sizeInventory = editedSizes(there.sizeInventory, colour.sizeInventory || {}, was.sizeInventory || {});
    const sizes = colour.sizes?.length ? [...colour.sizes] : [];
    for (const size of Object.keys(sizeInventory)) if (!sizes.includes(size)) sizes.push(size);
    return { ...colour, sizes, sizeInventory };
  });
  return { ...stockFields(stockSheet({ colorVariants, sizes: Array.from(new Set(colorVariants.flatMap((v) => v.sizes || []))) })), colorVariants };
}
