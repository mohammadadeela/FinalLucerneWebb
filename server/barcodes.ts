import { sql } from "drizzle-orm";
import { db } from "./db";
import { newBarcode } from "@shared/newBarcode";

/** New barcodes, each different, that no product and no colour has. */
export async function freeBarcodes(count: number): Promise<string[]> {
  const free = new Set<string>();
  while (free.size < count) {
    const codes = new Set<string>();
    while (codes.size < Math.min(count - free.size, 500)) codes.add(newBarcode());
    const { rows } = await db.execute(sql`
      SELECT code FROM unnest(${`{${Array.from(codes).join(",")}}`}::text[]) AS code
      WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.barcode = code OR p.color_variants::text LIKE '%"' || code || '"%')
    `);
    for (const { code } of rows as { code: string }[]) free.add(code);
  }
  return Array.from(free);
}
