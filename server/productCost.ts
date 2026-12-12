import type { Express, Request } from "express";
import { createHash, timingSafeEqual } from "crypto";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { products } from "@shared/schema";
import { estimatedCostIls, fullCostIls, parseCostUsd } from "@shared/pricing";

/**
 * What the shop pays for its goods is private.
 *
 * 1. No ordinary answer of the API carries a product's cost. `hideCost` blanks it in every
 *    JSON response: the shop, the POS, the admin lists, the activity log. (Before this, the
 *    public product list sent the cost to every visitor.)
 * 2. An admin reads one product's cost by typing the cost password:
 *    POST /api/admin/products/:id/cost. A product with no cost typed in gets the cost
 *    worked back from its selling price (shared/pricing.ts). Nothing is written.
 * 3. The cost of a saved product is changed only together with that password (see
 *    `mayChangeCost`), so a page that no longer holds the cost can't wipe it by saving.
 * 4. The backup and Excel files an admin downloads still hold the cost, so that restoring
 *    a backup loses nothing. They are sent without `hideCost`.
 *
 * The password is COST_PASSWORD in the server's .env, and only there: the code holds none,
 * since it is public on GitHub. While COST_PASSWORD is not set, costs stay locked.
 */
const costPassword = () => (process.env.COST_PASSWORD || "").trim();

if (!costPassword()) {
  console.warn("[security] COST_PASSWORD is not set in the server .env: product costs stay locked until it is set.");
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/** JSON replacer for every `res.json`: the cost never leaves in an ordinary answer. */
export function hideCost(key: string, value: unknown) {
  return key === "costPrice" || key === "cost_price" ? null : value;
}

/* A short password must not be guessable by trying them all: after 5 wrong tries the
   account waits 5 minutes. Kept in memory; a restart only clears the wait. */
const MAX_WRONG = 5;
const WAIT_MS = 5 * 60 * 1000;
const wrongTries = new Map<number, { count: number; until: number }>();

function waitSeconds(userId: number, now = Date.now()): number {
  const entry = wrongTries.get(userId);
  if (!entry || entry.count < MAX_WRONG) return 0;
  if (entry.until <= now) {
    wrongTries.delete(userId);
    return 0;
  }
  return Math.ceil((entry.until - now) / 1000);
}

function checkPassword(userId: number, given: unknown): "ok" | "wrong" | "wait" | "unset" {
  const expected = costPassword();
  if (!expected) return "unset";
  if (waitSeconds(userId) > 0) return "wait";
  if (typeof given === "string" && timingSafeEqual(digest(given.trim()), digest(expected))) {
    wrongTries.delete(userId);
    return "ok";
  }
  const entry = wrongTries.get(userId) || { count: 0, until: 0 };
  entry.count += 1;
  entry.until = Date.now() + WAIT_MS;
  wrongTries.set(userId, entry);
  return "wrong";
}

const isAdmin = (req: Request) => req.isAuthenticated() && (req.user as any)?.role === "admin";

/** May this product update change the cost? Only an admin who sent the cost password with it. */
export function mayChangeCost(req: Request): boolean {
  const given = req.body?.costPassword;
  if (!isAdmin(req) || given == null || given === "") return false;
  return checkPassword(Number((req.user as any).id), given) === "ok";
}

/** A product's cost in dollars as it is saved (null when none), for copying it to a duplicate. */
export async function savedCostUsd(productId: number): Promise<string | null> {
  if (!Number.isInteger(productId) || productId <= 0) return null;
  const [row] = await db.select({ cost: products.costPrice }).from(products).where(eq(products.id, productId));
  return parseCostUsd(row?.cost) !== null ? String(row!.cost) : null;
}

export function registerProductCostRoutes(app: Express) {
  app.post("/api/admin/products/:id/cost", async (req, res) => {
    if (!isAdmin(req)) return res.status(401).json({ success: false, message: "Unauthorized" });
    res.setHeader("Cache-Control", "no-store");
    const userId = Number((req.user as any).id);
    const check = checkPassword(userId, req.body?.password);
    if (check === "unset") {
      return res.status(503).json({ success: false, message: "cost_password_not_set" });
    }
    if (check === "wait") {
      return res.status(429).json({ success: false, message: "Too many wrong tries", retryInSeconds: waitSeconds(userId) });
    }
    if (check === "wrong") {
      return res.status(403).json({ success: false, message: "Wrong password", retryInSeconds: waitSeconds(userId) });
    }
    try {
      const productId = Number(req.params.id);
      if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ success: false, message: "Invalid product ID" });
      }
      const [row] = await db
        .select({ price: products.price, cost: products.costPrice })
        .from(products)
        .where(eq(products.id, productId));
      if (!row) return res.status(404).json({ success: false, message: "Product not found" });
      const usd = parseCostUsd(row.cost);
      return res.json({
        success: true,
        data: {
          /** What one piece was bought for, in dollars; null when no cost was typed in. */
          usd,
          /** The full cost in shekels: from the saved cost, or worked back from the selling price. */
          ils: usd !== null ? fullCostIls(usd) : estimatedCostIls(Number(row.price) || 0),
          estimated: usd === null,
        },
      });
    } catch (err: any) {
      console.error("[product-cost] failed to read cost:", err?.message);
      return res.status(500).json({ success: false, message: "internal_server_error" });
    }
  });
}
