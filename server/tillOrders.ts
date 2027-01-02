import type { Express, Request } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { TILL_ORDERS_PATH, type ArrivedOrder, type TillNews } from "@shared/tillOrders";
import { db } from "./db";
import { orderPaper } from "./orderPaper";
import { isStaffRole } from "./publicSettings";
import { isTillRequest, paperFor } from "./tillApp";

/* Website orders at the till. Every few seconds the till asks here what is new: an order that has just come rings
   there, and its paper prints by itself.

   One paper for each order, however many tills are open in the shop: they reach the site through one address, so what
   one of them prints is printed for all of them. A till opened somewhere else (at home, to try something) has papers
   of its own and never takes the shop's. */

/** Made at start (server/index.ts). `since`: what came before it, the till leaves alone (see nextToPrint). */
export async function ensureTillOrderTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS order_slip_tills (
      till text PRIMARY KEY,
      place text NOT NULL,
      since timestamp NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS order_slips (
      order_id integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      till text NOT NULL,
      taken_at timestamp NOT NULL DEFAULT now(),
      printed_at timestamp,
      PRIMARY KEY (order_id, till)
    )
  `);
}

/** The address the till reaches the site from. (With IPv6 every computer has its own: the shop's is the first half.) */
function placeOf(req: Request): string {
  // Cloudflare stands in front of the site, and says whose call it passes on.
  const ip = (req.get("cf-connecting-ip") || req.ip || "").replace(/^::ffff:/, "");
  return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
}

/** The orders placed after the last one the till heard of. The first time, there is nothing to tell. */
async function newsSince(heard: number | null): Promise<Pick<TillNews, "heard" | "arrived">> {
  const newest = Number((await db.execute(sql`SELECT coalesce(max(id), 0) AS id FROM orders`)).rows[0].id);
  if (heard === null || newest <= heard) return { heard: newest, arrived: [] };
  const { rows } = await db.execute(sql`
    SELECT o.id, o.full_name AS name, CASE WHEN o.delivery_method = 'pickup' THEN NULL ELSE o.city END AS city, o.total_amount AS total,
      (SELECT coalesce(sum(i.quantity), 0)::int FROM order_items i WHERE i.order_id = o.id) AS pieces
    FROM orders o WHERE o.id > ${heard} AND o.status = 'Pending' ORDER BY o.id DESC LIMIT 20
  `);
  return { heard: newest, arrived: rows as ArrivedOrder[] };
}

/** Writes down what this till printed and gives it the oldest order still waiting for its paper, if it can print one. */
async function nextToPrint(till: string, place: string, printed: number[], ready: boolean): Promise<number | null> {
  return db.transaction(async (tx) => {
    // One till at a time, so two of them are never given the same order.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('order_slips'))`);
    // A new till (or one that forgot its name) has the orders of the last week that nobody here has printed, and what comes after.
    await tx.execute(sql`
      INSERT INTO order_slip_tills (till, place, since) VALUES (${till}, ${place}, now() - interval '7 days')
      ON CONFLICT (till) DO UPDATE SET place = EXCLUDED.place WHERE order_slip_tills.place <> EXCLUDED.place
    `);
    if (printed.length) {
      await tx.execute(sql`
        INSERT INTO order_slips (order_id, till, printed_at)
        SELECT o.id, t.till, now() FROM orders o CROSS JOIN order_slip_tills t WHERE o.id IN ${printed} AND t.place = ${place}
        ON CONFLICT (order_id, till) DO UPDATE SET printed_at = now()
      `);
    }
    if (!ready) return null;
    // An order given to a till waits a minute and a half for its paper. When the printer was off, or the till was closed
    // in the middle, it is given again. One that came while the shop was shut or had no internet waits here until the till is
    // back, however long that takes. One the shop has already sent, or cancelled, needs no paper.
    const { rows } = await tx.execute(sql`
      SELECT o.id FROM orders o
      WHERE o.status = 'Pending'
        AND o.created_at > (SELECT since FROM order_slip_tills WHERE till = ${till})
        AND NOT EXISTS (
          SELECT 1 FROM order_slips s JOIN order_slip_tills t ON t.till = s.till
          WHERE s.order_id = o.id AND t.place = ${place} AND (s.printed_at IS NOT NULL OR s.taken_at > now()::timestamp - interval '90 seconds')
        )
      ORDER BY o.id LIMIT 1
    `);
    if (!rows.length) return null;
    const id = Number(rows[0].id);
    await tx.execute(sql`
      INSERT INTO order_slips (order_id, till) VALUES (${id}, ${till}) ON CONFLICT (order_id, till) DO UPDATE SET taken_at = now()
    `);
    return id;
  });
}

const asked = z.object({
  /** The till's own name for itself. */
  till: z.string().min(8).max(64),
  heard: z.number().int().nonnegative().nullable(),
  /** The orders it has printed since it last asked. */
  printed: z.array(z.number().int().positive()).max(200),
  /** It has a printer, and no one is typing. */
  ready: z.boolean(),
});

export function registerTillOrdersRoute(app: Express) {
  app.post(TILL_ORDERS_PATH, async (req, res) => {
    if (!req.isAuthenticated() || !isStaffRole((req.user as any).role) || !isTillRequest(req)) return res.status(401).json({ message: "Unauthorized" });
    const body = asked.safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Validation error" });
    const { till, heard, printed, ready } = body.data;
    try {
      const news = await newsSince(heard);
      const id = await nextToPrint(till, placeOf(req), printed, ready);
      if (!id && news.heard === heard) return res.status(204).end();
      const paper = id && (await orderPaper(id));
      res.json({ ...news, slip: id && paper ? { id, paper: paperFor(req, paper) } : null } satisfies TillNews);
    } catch (err) {
      console.error("[till orders] error:", err);
      res.status(500).json({ message: "till_orders_failed" });
    }
  });
}
