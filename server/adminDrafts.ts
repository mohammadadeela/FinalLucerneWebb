import type { Express } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";

/**
 * Work in progress an admin must not lose, kept per admin on the server (see
 * client/src/lib/adminDraft.ts): the R2 upload's steps and the AI results already paid for.
 * The copy changed last wins, so a page that wakes up with an old copy never overwrites
 * newer work done on another device.
 */

let tableReady: Promise<void> | null = null;
function ensureDraftTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db.execute(sql`
      CREATE TABLE IF NOT EXISTS admin_drafts (
        user_id integer NOT NULL,
        draft_key text NOT NULL,
        data jsonb NOT NULL,
        modified_at bigint NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, draft_key)
      )
    `).then(() => undefined).catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
}

const KEY = /^[a-z0-9-]{1,40}$/;
const MAX_BYTES = 8 * 1024 * 1024;

export function registerAdminDraftRoutes(app: Express): void {
  const admin = (req: any) => req.isAuthenticated() && req.user?.role === "admin" ? Number(req.user.id) : null;

  app.get("/api/admin/drafts/:key", async (req, res) => {
    const userId = admin(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    if (!KEY.test(req.params.key)) return res.status(400).json({ message: "Invalid draft" });
    try {
      await ensureDraftTable();
      const found = await db.execute(sql`
        SELECT data, modified_at FROM admin_drafts WHERE user_id = ${userId} AND draft_key = ${req.params.key}
      `);
      const row = (found as any).rows?.[0];
      res.setHeader("Cache-Control", "no-store");
      return res.json({ draft: row ? { state: row.data, modifiedAt: Number(row.modified_at) } : null });
    } catch (error) {
      console.error("[admin-drafts] read failed", error);
      return res.status(500).json({ message: "Could not read the saved work" });
    }
  });

  app.put("/api/admin/drafts/:key", async (req, res) => {
    const userId = admin(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    if (!KEY.test(req.params.key)) return res.status(400).json({ message: "Invalid draft" });
    const state = req.body?.state;
    const modifiedAt = Number(req.body?.modifiedAt);
    if (!state || typeof state !== "object" || !Number.isFinite(modifiedAt) || modifiedAt <= 0) {
      return res.status(400).json({ message: "Invalid draft" });
    }
    const json = JSON.stringify(state);
    if (json.length > MAX_BYTES) return res.status(413).json({ message: "The saved work is too big" });
    try {
      await ensureDraftTable();
      // Saved only when it is at least as new as the copy kept; otherwise the newer one is sent back.
      const saved = await db.execute(sql`
        INSERT INTO admin_drafts (user_id, draft_key, data, modified_at, updated_at)
        VALUES (${userId}, ${req.params.key}, ${json}::jsonb, ${modifiedAt}, now())
        ON CONFLICT (user_id, draft_key) DO UPDATE
          SET data = EXCLUDED.data, modified_at = EXCLUDED.modified_at, updated_at = now()
          WHERE admin_drafts.modified_at <= EXCLUDED.modified_at
        RETURNING modified_at
      `);
      if (!(saved as any).rows?.length) {
        const found = await db.execute(sql`
          SELECT data, modified_at FROM admin_drafts WHERE user_id = ${userId} AND draft_key = ${req.params.key}
        `);
        const row = (found as any).rows?.[0];
        return res.status(409).json({ draft: row ? { state: row.data, modifiedAt: Number(row.modified_at) } : null });
      }
      return res.json({ ok: true });
    } catch (error) {
      console.error("[admin-drafts] save failed", error);
      return res.status(500).json({ message: "Could not save the work" });
    }
  });
}
