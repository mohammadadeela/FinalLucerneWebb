import type { Express, NextFunction, Request, Response } from "express";
import type { Pool } from "pg";
import { NEWS_HEADER, NEWS_PATH, PUBLIC_PARTS, SHOP_PARTS, STAFF_NEWS_PATH, type ShopNews, type ShopPart } from "@shared/shopNews";

/* When each part of the shop last changed, for the pages that are open (client/src/lib/freshPages.ts).

   It is seen where everything is written: in the statements that reach the database. So a sale, an edit, a delete, a
   bulk upload and a job in the background all count without having to say so, and one that changed nothing doesn't. */

/** The part each table belongs to. null: no page is made of it (or, for the till's papers, it has a way of its own). */
const PART: Record<string, ShopPart | null> = {
  products: "products", product_groups: "products",
  categories: "categories", subcategories: "categories",
  site_settings: "settings",
  reviews: "reviews",
  orders: "orders", order_items: "orders",
  pos_orders: "invoices",
  pos_withdrawals: "withdrawals",
  exchange_requests: "exchanges",
  discount_codes: "discounts",
  users: "people",
  notifications: "notices",
  audit_logs: "activity",
  site_visits: "visits",
  session: null, cart_items: null, wishlist: null, product_events: null, pending_payments: null, search_notices: null,
  admin_drafts: null, admin_undo_history: null, order_slips: null, order_slip_tills: null, conversations: null, messages: null,
  ai_studio_media: null, ai_generated_product_media: null,
};
const partOf = (table: string): ShopPart | null => (/^catalog_backup_/.test(table) ? null : table in PART ? PART[table] : "other");

const WRITES = /\b(?:insert\s+into|delete\s+from|truncate(?:\s+table)?|(?<!\bfor\s+(?:no\s+key\s+)?)update)\s+(?:only\s+)?(?:"?public"?\s*\.\s*)?"?([a-z_][a-z0-9_]*)"?/gi;
/** The parts a statement writes to. */
export function partsWritten(statement: string): ShopPart[] {
  const parts = new Set<ShopPart>();
  // ("on conflict do update set …" writes to the table that is named before it.)
  for (const [, table] of statement.matchAll(WRITES)) {
    const part = /^set$/i.test(table) ? null : partOf(table.toLowerCase());
    if (part) parts.add(part);
  }
  return [...parts];
}

/** The server has just started: whatever a page brought before that may have been made differently. */
const started = Date.now();
const changedAt = new Map<ShopPart, number>();
let latest = started;

function changed(parts: Iterable<ShopPart>) {
  latest = Math.max(Date.now(), latest + 1);
  for (const part of parts) changedAt.set(part, latest);
}
const when = (part: ShopPart) => changedAt.get(part) ?? started;
/** When one of these last changed: what the server keeps for a while is made again after it. */
export const lastChange = (...parts: ShopPart[]): number => Math.max(...parts.map(when));

const news = (parts: readonly ShopPart[]): ShopNews => ({ now: Math.max(Date.now(), latest), at: Object.fromEntries(parts.map((part) => [part, when(part)])) });

type Query = (...args: any[]) => any;
/** Listens to what a connection writes. Inside a transaction it is said when the transaction is kept, not before. */
export function listen(client: { query: Query }, say: (parts: Iterable<ShopPart>) => void = changed) {
  const query = client.query.bind(client) as Query;
  let inside: Set<ShopPart> | null = null;

  const done = (statement: string, result: any) => {
    if (/^\s*(?:begin|start\s+transaction)\b/i.test(statement)) inside = new Set();
    else if (/^\s*(?:commit|end)\b/i.test(statement)) {
      if (inside?.size) say(inside);
      inside = null;
    } else if (/^\s*rollback\b(?!.*\bto\b)/i.test(statement)) inside = null;
    else if (!Array.isArray(result) && result?.rowCount === 0 && /^\s*(?:insert|update|delete)\b/i.test(statement)) return;
    else {
      const parts = partsWritten(statement);
      if (inside) for (const part of parts) inside.add(part);
      else if (parts.length) say(parts);
    }
  };

  client.query = (...args: any[]) => {
    const statement = typeof args[0] === "string" ? args[0] : args[0]?.text;
    // What only reads is most of it.
    if (typeof statement !== "string" || /^\s*(?:select|show|set|create|alter|drop)\b/i.test(statement)) return query(...args);
    const answer = args[args.length - 1];
    if (typeof answer === "function") {
      return query(...args.slice(0, -1), (error: unknown, result: unknown) => {
        if (!error) done(statement, result);
        answer(error, result);
      });
    }
    const sent = query(...args);
    return typeof sent?.then === "function" ? sent.then((result: unknown) => (done(statement, result), result)) : sent;
  };
}

/** Every connection of the shop's database is listened to from its first moment. */
export const listenTo = (pool: Pool) => void pool.on("connect", (client) => listen(client as any));

const isStaff = (req: Request) => !!req.isAuthenticated?.() && ["admin", "employee"].includes((req.user as any)?.role);

/** Before the session: what anyone may ask, and the news on every answer that changed something. */
export function openShopNews(app: Express) {
  app.get(NEWS_PATH, (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(news(PUBLIC_PARTS));
  });
  app.use("/api", (req: Request, res: Response, next: NextFunction) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const before = latest, writeHead = res.writeHead;
    res.writeHead = function (this: Response, ...args: any[]) {
      if (latest > before && !res.headersSent) {
        const heard = news(isStaff(req) ? SHOP_PARTS : PUBLIC_PARTS);
        if (Object.values(heard.at).some((at) => at > before)) res.setHeader(NEWS_HEADER, JSON.stringify(heard));
      }
      return (writeHead as Query).apply(res, args);
    } as typeof res.writeHead;
    next();
  });
}

/** After the session: the staff hear about every part. */
export function openStaffNews(app: Express) {
  app.get(STAFF_NEWS_PATH, (req, res) => {
    if (!isStaff(req)) return res.status(401).json({ message: "Unauthorized" });
    res.json(news(SHOP_PARTS));
  });
}
