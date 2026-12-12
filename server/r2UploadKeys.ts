import type { Request } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";

/**
 * Each file the admin sends to R2 carries its own key (X-Upload-Key, made in the browser).
 * The finished link is kept under that key, so when the page was closed or the connection
 * dropped before the answer arrived, the browser asks for the file by its key instead of
 * sending it again, and a file is never stored twice. Files being processed right now
 * (a long video) are known too, so a second send waits for the first instead of repeating it.
 */

export type UploadedByKey = { type: "image" | "video"; url: string; poster: string | null };

const inProgress = new Map<string, number>();
let tableReady: Promise<void> | null = null;
let lastCleanup = 0;

function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db.execute(sql`
      CREATE TABLE IF NOT EXISTS r2_upload_keys (
        upload_key text PRIMARY KEY,
        user_id integer,
        media_type text NOT NULL,
        url text NOT NULL,
        poster text,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `).then(() => undefined).catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
}

/** The key the browser sent with this upload ("" when none or not valid). */
export function uploadKeyOf(req: Request): string {
  const key = String(req.get("x-upload-key") || req.query.key || "").trim();
  return /^[A-Za-z0-9-]{8,80}$/.test(key) ? key : "";
}

export async function findUploadByKey(key: string): Promise<UploadedByKey | null> {
  if (!key) return null;
  await ensureTable();
  const found = await db.execute(sql`SELECT media_type, url, poster FROM r2_upload_keys WHERE upload_key = ${key}`);
  const row = (found as any).rows?.[0];
  return row ? { type: row.media_type, url: row.url, poster: row.poster ?? null } : null;
}

export function isUploadInProgress(key: string): boolean {
  const started = inProgress.get(key);
  // A send that started more than two hours ago is no longer running.
  if (started && Date.now() - started > 2 * 60 * 60 * 1000) inProgress.delete(key);
  return inProgress.has(key);
}

export function markUploadStarted(key: string): void {
  if (key) inProgress.set(key, Date.now());
}

export function markUploadEnded(key: string): void {
  if (key) inProgress.delete(key);
}

export async function rememberUpload(key: string, userId: number | null, item: UploadedByKey): Promise<void> {
  if (!key) return;
  try {
    await ensureTable();
    await db.execute(sql`
      INSERT INTO r2_upload_keys (upload_key, user_id, media_type, url, poster)
      VALUES (${key}, ${userId}, ${item.type}, ${item.url}, ${item.poster})
      ON CONFLICT (upload_key) DO NOTHING
    `);
    // Old keys are of no use after a while (the browser forgets its list long before).
    if (Date.now() - lastCleanup > 24 * 60 * 60 * 1000) {
      lastCleanup = Date.now();
      await db.execute(sql`DELETE FROM r2_upload_keys WHERE created_at < now() - interval '60 days'`);
    }
  } catch (error) {
    console.error("[r2-upload-keys] could not remember an upload", error);
  }
}
