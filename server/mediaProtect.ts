// ── Protected media ──────────────────────────────────────────────────────────
// Shoppers never receive the shop's real photo or video files.
//
// How it works:
//   1. Every response the server sends to a shopper (JSON, HTML, XML) is scanned. Each
//      address of a stored photo or video is swapped for a protected address:
//          /pm/<token>/800.webp
//      The token is the real address, encrypted with a key only the server has. Nobody
//      can turn a protected address back into the real one.
//   2. /api/m/<token>/<file> answers with the photo or video with the Lucerne watermark
//      burned into the pixels. The result is kept on disk, so each file is made once.
//
// So whatever a shopper does — "Save page as", right-click, the developer tools, a
// download program — the file that reaches their computer already carries the watermark.
//
// Staff working inside /admin keep getting the real addresses (they need the clean
// photos for editing, AI generation and downloads). Addresses that come back from a
// browser in a request body are turned back into the real ones before any route runs,
// so nothing protected is ever saved into the database.

import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { Readable } from "stream";
import type { Express, NextFunction, Request, Response } from "express";
import sharp from "sharp";
import { buildWatermarkSvg } from "./watermark";

const execFileAsync = promisify(execFile);

export const PROTECTED_PREFIX = "/pm/";
/** The address used by the first version; still answered so pages already open keep working. */
const OLD_PROTECTED_PREFIX = "/api/m/";

/** Emergency switch: MEDIA_PROTECT=off in .env sends the plain addresses again (as before this feature). */
const ENABLED = !/^(off|0|false|no)$/i.test(String(process.env.MEDIA_PROTECT || "").trim());
/** Header sent by the admin pages; with a staff session it means "send real addresses". */
export const AREA_HEADER = "x-lucerne-area";

const DEFAULT_R2_BASE = "https://media.lucerne-boutique.com";
const CACHE_DIR = path.resolve(process.env.MEDIA_PROTECT_CACHE_DIR || path.join(process.cwd(), ".media-cache"));
const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");

/** Share of the photo's width taken by the watermark (same look as the old on-screen mark). */
const IMAGE_MARK_SHARE = 0.2;
/** Videos (and their poster frames) carry the mark at the same size as photos. */
const VIDEO_MARK_SHARE = IMAGE_MARK_SHARE;
/**
 * Watermarked videos and poster frames made with an older mark size sit in the cache under
 * their plain names. Copies made with the current size carry this tag, so every video is
 * remade once with the new mark; until its new copy is ready, the old watermarked copy keeps
 * playing (never the clean video).
 */
const VIDEO_MARK_TAG = "m20";
const VIDEO_MARK_FILES = new Set(["video.mp4", "video.jpg", "poster.webp"]);
function cacheName(file: string): string {
  return VIDEO_MARK_FILES.has(file) ? `${VIDEO_MARK_TAG}-${file}` : file;
}

const IMAGE_WIDTHS: Record<string, number> = { "main.webp": 1600, "1200.webp": 1200, "800.webp": 800, "400.webp": 400 };
const IMAGE_FILES = new Set([...Object.keys(IMAGE_WIDTHS), "blur.webp"]);
const VIDEO_FILES = new Set(["video.mp4", "raw.mp4", "video.jpg", "poster.webp"]);
/** The picture a product's link shows on WhatsApp, Facebook and Instagram: the whole photo in a square JPEG
 *  (not every app reads WebP there), over a soft copy of itself, with the watermark. */
const SHARE_FILE = "share.jpg";
export const SHARE_SIZE = 1200;
/**
 * A video has two addresses, and which one a shopper is given is decided when the page
 * data is sent:
 *   video.mp4 — the watermarked copy (given once that copy exists; cached for good)
 *   raw.mp4   — the video as stored, relayed through the server (given while the
 *               watermarked copy is still being prepared; never cached)
 * One address never changes what it plays halfway through: a browser fetches a video in
 * pieces, and pieces of two different files would break the playback.
 */
const RAW_VIDEO = "raw.mp4";
/** Long after the watermarked copy exists, a kept raw address plays that copy too. */
const RAW_GRACE_MS = 30 * 60 * 1000;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|avi|mkv)(?:$|[?#])/i;
const IMAGE_EXT = /\.(webp|jpe?g|png|gif|avif|heic|heif)(?:$|[?#])/i;

function r2Base(): string {
  return String(process.env.R2_PUBLIC_BASE_URL || DEFAULT_R2_BASE).replace(/\/+$/, "");
}

/* ───────────────────────────── Tokens ───────────────────────────── */

let cachedKey: Buffer | null = null;
function key(): Buffer {
  if (!cachedKey) {
    const secret =
      process.env.MEDIA_PROTECT_SECRET ||
      process.env.SESSION_SECRET ||
      process.env.R2_SECRET_ACCESS_KEY ||
      process.env.DATABASE_URL ||
      "lucerne-dev-only";
    cachedKey = crypto.createHash("sha256").update(`lucerne-protected-media:v1:${secret}`).digest();
  }
  return cachedKey;
}

const tokenCache = new Map<string, string>();
const TOKEN_CACHE_MAX = 20000;

/**
 * Encrypts a source ("i:<id>", "v:<id>", "r:<path>", "c:<path>", "u:<path>").
 * The same source always gives the same token, so browsers can cache the address.
 */
function sealSource(source: string): string {
  const hit = tokenCache.get(source);
  if (hit) return hit;
  const iv = crypto.createHmac("sha256", key()).update(source).digest().subarray(0, 16);
  const cipher = crypto.createCipheriv("aes-256-cbc", key(), iv);
  const token = Buffer.concat([iv, cipher.update(source, "utf8"), cipher.final()]).toString("base64url");
  if (tokenCache.size >= TOKEN_CACHE_MAX) tokenCache.clear();
  tokenCache.set(source, token);
  return token;
}

function openToken(token: string): string | null {
  try {
    if (!/^[A-Za-z0-9_-]{40,1200}$/.test(token)) return null;
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 32 || (raw.length - 16) % 16 !== 0) return null;
    const iv = raw.subarray(0, 16);
    const decipher = crypto.createDecipheriv("aes-256-cbc", key(), iv);
    const source = Buffer.concat([decipher.update(raw.subarray(16)), decipher.final()]).toString("utf8");
    // The first bytes are a signature of the content: a token that was edited or made up fails here.
    const expected = crypto.createHmac("sha256", key()).update(source).digest().subarray(0, 16);
    if (!crypto.timingSafeEqual(iv, expected)) return null;
    return /^[ivrcu]:.+/.test(source) ? source : null;
  } catch {
    return null;
  }
}

/* ───────────────────── Real address  ⇄  protected address ───────────────────── */

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const URL_TAIL = "[^\\s\"'<>\\\\)]*";

function buildPatterns() {
  const base = escapeRegExp(r2Base());
  return {
    quick: [r2Base().replace(/^https?:\/\//, ""), "res.cloudinary.com", "/uploads/"],
    // media.lucerne-boutique.com/media/images/<id>/<file>   and   …/media/videos/<id>/<file>
    r2Known: new RegExp(`${base}/media/(images|videos)/([A-Za-z0-9_-]+)/([A-Za-z0-9._-]+)(?:\\?${URL_TAIL})?`, "g"),
    // any other file kept in the same bucket
    r2Other: new RegExp(`${base}/(?!media/(?:images|videos)/[A-Za-z0-9_-]+/)(${URL_TAIL})`, "g"),
    cloudinary: new RegExp(`https?://res\\.cloudinary\\.com/(${URL_TAIL})`, "g"),
    // "/uploads/photo.webp" inside JSON or an HTML attribute (the quote in front is kept)
    uploads: /(["'(=])(?:https?:\/\/(?:www\.)?lucerne-boutique\.com)?\/uploads\/([A-Za-z0-9._%\/-]+\.(?:webp|jpe?g|png|gif|avif|mp4|webm|mov))/gi,
  };
}
let patterns: ReturnType<typeof buildPatterns> | null = null;

function fileFor(kind: "image" | "video", source?: string): string {
  if (kind === "image") return "main.webp";
  return source ? videoFileFor(source) : "video.mp4";
}

function kindOfPath(value: string): "image" | "video" | null {
  if (VIDEO_EXT.test(value) || /\/video\/upload\//.test(value)) return "video";
  if (IMAGE_EXT.test(value) || /\/image\/upload\//.test(value)) return "image";
  return null;
}

/**
 * Swaps every stored photo/video address inside a text for its protected address.
 * `origin` is put in front ("" gives addresses relative to the site).
 */
export function protectText(text: string, origin = ""): string {
  if (!text) return text;
  if (!patterns) patterns = buildPatterns();
  const p = patterns;
  if (!p.quick.some((needle) => text.includes(needle))) return text;

  let out = text.replace(p.r2Known, (all, folder: string, id: string, file: string) => {
    const known = folder === "images" ? IMAGE_FILES.has(file) : VIDEO_FILES.has(file);
    if (!known) {
      // e.g. the untouched upload kept beside the web sizes (original.jpg / original.mov):
      // sealed with its full path so it turns back into exactly the same address.
      const kind = kindOfPath(file) || (folder === "images" ? "image" : "video");
      const source = `r:media/${folder}/${id}/${file}`;
      if (kind === "image") noteImage(source);
      return `${origin}${PROTECTED_PREFIX}${sealSource(source)}/${fileFor(kind, source)}`;
    }
    if (folder === "images") {
      noteImage(`i:${id}`);
      return `${origin}${PROTECTED_PREFIX}${sealSource(`i:${id}`)}/${file}`;
    }
    const name = file === "video.mp4" ? videoFileFor(`v:${id}`) : file;
    return `${origin}${PROTECTED_PREFIX}${sealSource(`v:${id}`)}/${name}`;
  });

  out = out.replace(p.r2Other, (all, rest: string) => {
    const kind = kindOfPath(rest);
    if (!kind) return all;
    const source = `r:${rest}`;
    if (kind === "image") noteImage(source);
    return `${origin}${PROTECTED_PREFIX}${sealSource(source)}/${fileFor(kind, source)}`;
  });

  out = out.replace(p.cloudinary, (all, rest: string) => {
    const kind = kindOfPath(rest);
    if (!kind) return all;
    const source = `c:${rest}`;
    if (kind === "image") noteImage(source);
    return `${origin}${PROTECTED_PREFIX}${sealSource(source)}/${fileFor(kind, source)}`;
  });

  out = out.replace(p.uploads, (all, lead: string, rest: string) => {
    const kind = kindOfPath(rest);
    if (!kind || rest.includes("..")) return all;
    const source = `u:${rest}`;
    if (kind === "image") noteImage(source);
    return `${lead}${origin}${PROTECTED_PREFIX}${sealSource(source)}/${fileFor(kind, source)}`;
  });

  return out;
}

/**
 * For answers that are not sent with res.send (a stream written piece by piece): the same
 * swap the response hook below does, so a shopper never receives a plain photo address.
 */
export function protectForShopper(text: string): string {
  return ENABLED ? protectText(text) : text;
}

/** The address of a product photo's share picture (see SHARE_FILE); anything that isn't one of our photos stays as it is. */
export function shareImageUrl(url: string | null | undefined, site: string): string | undefined {
  if (!url) return undefined;
  const token = /^"\/pm\/([A-Za-z0-9_-]+)\/[^"]+\.webp"$/.exec(protectText(`"${url}"`))?.[1];
  return token ? `${site}${PROTECTED_PREFIX}${token}/${SHARE_FILE}` : url;
}

/** The real address behind a protected one (as it is stored in the database). */
function realUrl(source: string, file: string): string | null {
  const kind = source[0];
  const rest = source.slice(2);
  if (kind === "i") return `${r2Base()}/media/images/${rest}/${IMAGE_FILES.has(file) ? file : "main.webp"}`;
  if (kind === "v") return `${r2Base()}/media/videos/${rest}/${VIDEO_FILES.has(file) && file !== RAW_VIDEO ? file : "video.mp4"}`;
  if (kind === "r") return `${r2Base()}/${rest}`;
  if (kind === "c") return `https://res.cloudinary.com/${rest}`;
  if (kind === "u") return `/uploads/${rest}`;
  return null;
}

const PROTECTED_IN_TEXT = /(?:https?:\/\/[^\/\s"'<>]+)?\/(?:pm|api\/m)\/([A-Za-z0-9_-]{40,1200})\/([A-Za-z0-9._-]+)/g;

/** Turns protected addresses inside a text back into the real ones. */
export function unprotectText(text: string): string {
  if (!text || !(text.includes(PROTECTED_PREFIX) || text.includes(OLD_PROTECTED_PREFIX))) return text;
  return text.replace(PROTECTED_IN_TEXT, (all, token: string, file: string) => {
    const source = openToken(token);
    if (!source) return all;
    return realUrl(source, file) || all;
  });
}

function unprotectDeep(value: any, depth = 0): any {
  if (typeof value === "string") return unprotectText(value);
  if (!value || typeof value !== "object" || depth > 12) return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = unprotectDeep(value[i], depth + 1);
    return value;
  }
  for (const k of Object.keys(value)) value[k] = unprotectDeep(value[k], depth + 1);
  return value;
}

/* ───────────────────────────── Who gets what ───────────────────────────── */

/**
 * Staff working inside the admin area receive the real addresses. Everyone else never does.
 * The admin pages say so on each request they make (see the fetch wrapper in client/src/main.tsx);
 * the header alone is worth nothing without a staff login.
 */
function wantsRealMedia(req: Request): boolean {
  const user = (req as any).user;
  if (!user || !user.role || user.role === "customer") return false;
  if (String(req.headers[AREA_HEADER] || "").toLowerCase() === "admin") return true;
  // Admin-only routes are never called by the shop (covers uploads sent without the header).
  return req.path.startsWith("/api/admin/");
}

function siteOrigin(req: Request): string {
  const host = req.get("host");
  return host ? `${req.protocol}://${host}` : "";
}

/**
 * The shop's own decoration — banners, sliders, category and subcategory pictures, the
 * pictures on buttons and tiles — is not product photography: it is sent as it is, with
 * no watermark and straight from storage. Only what comes with products is protected.
 */
const DECORATION_ROUTES = /^\/api\/(?:site-settings|categories|subcategories)(?:\/|$)/;

/* ───────────────────────────── Disk cache ───────────────────────────── */

function cacheFile(source: string, file: string): string {
  const folder = crypto.createHash("sha256").update(source).digest("hex").slice(0, 40);
  return path.join(CACHE_DIR, folder.slice(0, 2), folder, file);
}

async function exists(file: string): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(file);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

async function writeAtomic(file: string, data: Buffer): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  await fs.promises.writeFile(temp, data);
  await fs.promises.rename(temp, file);
}

/* ───────────────────────────── Reading the real file ───────────────────────────── */

const FETCH_LIMIT = 300 * 1024 * 1024;

async function fetchOnce(url: string): Promise<Buffer | null | "retry"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { "user-agent": "LucerneMediaProtect/1.0" } });
    if (response.status === 404 || response.status === 403) return null;
    if (!response.ok) return "retry";
    const length = Number(response.headers.get("content-length") || 0);
    if (length > FETCH_LIMIT) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return "retry";
  } finally {
    clearTimeout(timer);
  }
}

/** Reads a stored file. A network hiccup is tried a second time; a missing file is not. */
async function fetchBuffer(url: string): Promise<Buffer | null> {
  const first = await fetchOnce(url);
  if (first !== "retry") return first;
  await new Promise((resolve) => setTimeout(resolve, 400));
  const second = await fetchOnce(url);
  return second === "retry" ? null : second;
}

function uploadsPath(rest: string): string | null {
  let decoded = rest;
  try { decoded = decodeURIComponent(rest); } catch { return null; }
  const full = path.resolve(UPLOADS_DIR, decoded);
  return full.startsWith(UPLOADS_DIR + path.sep) ? full : null;
}

/** The clean photo for an image request, plus whether it still has to be resized. */
async function loadCleanImage(source: string, file: string): Promise<{ data: Buffer; resize: boolean } | null> {
  const kind = source[0];
  const rest = source.slice(2);
  if (kind === "i") {
    const direct = await fetchBuffer(`${r2Base()}/media/images/${rest}/${file}`);
    if (direct) return { data: direct, resize: false };
    const main = await fetchBuffer(`${r2Base()}/media/images/${rest}/main.webp`);
    return main ? { data: main, resize: true } : null;
  }
  if (kind === "r") {
    const data = await fetchBuffer(`${r2Base()}/${rest}`);
    return data ? { data, resize: true } : null;
  }
  if (kind === "c") {
    const data = await fetchBuffer(`https://res.cloudinary.com/${rest}`);
    return data ? { data, resize: true } : null;
  }
  if (kind === "u") {
    const full = uploadsPath(rest);
    if (!full) return null;
    try { return { data: await fs.promises.readFile(full), resize: true }; } catch { return null; }
  }
  return null;
}

/** Where the clean video can be read from: a web address or a local file. */
function cleanVideoLocation(source: string): { url?: string; file?: string } | null {
  const kind = source[0];
  const rest = source.slice(2);
  if (kind === "v") return { url: `${r2Base()}/media/videos/${rest}/video.mp4` };
  if (kind === "r") return { url: `${r2Base()}/${rest}` };
  if (kind === "c") return { url: `https://res.cloudinary.com/${rest}` };
  if (kind === "u") {
    const full = uploadsPath(rest);
    return full ? { file: full } : null;
  }
  return null;
}

/* ───────────────────────────── Watermarking photos ───────────────────────────── */

const markCache = new Map<number, Promise<Buffer>>();
function markPng(width: number): Promise<Buffer> {
  let hit = markCache.get(width);
  if (!hit) {
    hit = sharp(buildWatermarkSvg(width)).png().toBuffer();
    if (markCache.size > 60) markCache.clear();
    markCache.set(width, hit);
    hit.catch(() => markCache.delete(width));
  }
  return hit;
}

type ImageFormat = "webp" | "jpeg";

/**
 * Burns the watermark into the middle of a photo. An animated photo gets the mark on
 * every frame. `targetWidth` shrinks the photo first (never enlarges it).
 */
export async function burnWatermark(
  input: Buffer,
  options: { targetWidth?: number; share?: number; format?: ImageFormat; quality?: number } = {},
): Promise<Buffer> {
  const share = options.share ?? IMAGE_MARK_SHARE;
  const format = options.format ?? "webp";
  const quality = options.quality ?? 86;

  const probe = await sharp(input, { failOn: "none", animated: true }).metadata();
  const animated = (probe.pages || 1) > 1 && format === "webp";

  let base = sharp(input, { failOn: "none", animated }).rotate();
  if (options.targetWidth) {
    base = base.resize({
      width: options.targetWidth,
      height: Math.round(options.targetWidth * 1.45),
      fit: "inside",
      withoutEnlargement: true,
    });
  }
  // Resize first, then measure: the mark must be sized for the photo that is actually sent.
  const resized = await base.toBuffer({ resolveWithObject: true });
  const width = resized.info.width;
  const pageHeight = animated
    ? (resized.info as any).pageHeight || Math.round(resized.info.height / (probe.pages || 1))
    : resized.info.height;

  const markWidth = Math.max(8, Math.min(Math.max(44, Math.round(width * share)), width, Math.floor((pageHeight * 393) / 360)));
  const mark = await markPng(markWidth);

  let pipeline = sharp(resized.data, { failOn: "none", animated });
  if (animated) {
    // One transparent sheet the size of a frame with the mark in its middle, repeated down the strip.
    const sheet = await sharp({ create: { width, height: pageHeight, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: mark, gravity: "center" }])
      .png()
      .toBuffer();
    pipeline = pipeline.composite([{ input: sheet, tile: true, gravity: "northwest" }]);
  } else {
    pipeline = pipeline.composite([{ input: mark, gravity: "center" }]);
  }

  return format === "jpeg"
    ? pipeline.flatten({ background: "#ffffff" }).jpeg({ quality, mozjpeg: true }).toBuffer()
    : pipeline.webp({ quality, effort: 2, smartSubsample: true }).toBuffer();
}

/* Only a few photos are worked on at once, so a page full of new photos cannot swamp the
   server. A shopper waiting for a photo always goes before the background warm-up. */
const MAX_IMAGE_JOBS = Math.max(2, Math.min(6, os.cpus().length));
let imageJobs = 0;
const imageWaiters: (() => void)[] = [];
async function withImageSlot<T>(task: () => Promise<T>): Promise<T> {
  if (imageJobs >= MAX_IMAGE_JOBS) await new Promise<void>((resolve) => imageWaiters.push(resolve));
  imageJobs++;
  try {
    return await task();
  } finally {
    imageJobs--;
    imageWaiters.shift()?.();
  }
}

/* ───────────────────────────── Background warm-up ─────────────────────────────
   Every photo whose address is sent to a shopper is prepared ahead of time, quietly:
   one at a time, and only while no shopper is waiting for a photo. The sizes the shop
   pages show first (cards) are done for the whole catalogue before the large ones. */
const WARM_FIRST = ["blur.webp", "400.webp", "800.webp"];
const WARM_LATER = ["1200.webp"];
const notedImages = new Set<string>();
const warmFirst: string[] = [];
const warmLater: string[] = [];
let warming = false;

function noteImage(source: string): void {
  if (notedImages.has(source) || notedImages.size > 60000) return;
  notedImages.add(source);
  warmFirst.push(source);
  warmLater.push(source);
  if (!warming) void runWarmQueue();
}

async function runWarmQueue(): Promise<void> {
  if (warming) return;
  warming = true;
  const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  try {
    await pause(3000);
    let done = 0;
    while (warmFirst.length || warmLater.length) {
      const first = warmFirst.length > 0;
      const source = first ? warmFirst.shift()! : warmLater.shift()!;
      for (const file of first ? WARM_FIRST : WARM_LATER) {
        // Shoppers first: wait while any of their photos is being prepared.
        while (imageJobs > 0 || imageWaiters.length > 0) await pause(250);
        const target = cacheFile(source, cacheName(file));
        if (await exists(target)) continue;
        await protectedImage(source, file);
        done++;
        if (done % 200 === 0) console.log(`[media-protect] warm-up: ${done} photos prepared, ${warmFirst.length + warmLater.length} to go`);
        await pause(30);
      }
    }
    if (done > 0) console.log(`[media-protect] warm-up finished: ${done} photos prepared`);
  } catch (err: any) {
    console.error("[media-protect] warm-up stopped:", err?.message || err);
  } finally {
    warming = false;
  }
}

const imageInFlight = new Map<string, Promise<string | null>>();

/** Makes (once) and returns the path of the watermarked photo. */
function protectedImage(source: string, file: string): Promise<string | null> {
  const target = cacheFile(source, cacheName(file));
  const running = imageInFlight.get(target);
  if (running) return running;

  const job = (async () => {
    if (await exists(target)) return target;
    // The tiny placeholder is no work at all: it never waits behind real photos.
    const run = file === "blur.webp" ? <T,>(task: () => Promise<T>) => task() : withImageSlot;
    return run(async () => {
      if (await exists(target)) return target;

      // Poster of a video
      if (file === "video.jpg" || file === "poster.webp") {
        const poster = await loadVideoPoster(source, file);
        if (!poster) return null;
        const out = await burnWatermark(poster, {
          share: VIDEO_MARK_SHARE,
          format: file === "video.jpg" ? "jpeg" : "webp",
          quality: file === "video.jpg" ? 84 : 84,
        });
        await writeAtomic(target, out);
        return target;
      }

      const clean = await loadCleanImage(source, file === SHARE_FILE ? "main.webp" : file);
      if (!clean) return null;

      if (file === SHARE_FILE) {
        const marked = await burnWatermark(clean.data, { targetWidth: SHARE_SIZE, format: "jpeg", quality: 92 });
        const square = { width: SHARE_SIZE, height: SHARE_SIZE };
        const soft = await sharp(marked).resize({ ...square, fit: "cover" }).blur(40).toBuffer();
        const whole = await sharp(marked).resize({ ...square, fit: "inside" }).toBuffer();
        const picture = await sharp(soft).composite([{ input: whole, gravity: "center" }]).png({ compressionLevel: 1 }).toBuffer();
        // WhatsApp leaves out a picture that is heavy to download: stay under 300 KB.
        let out: Buffer = Buffer.alloc(0);
        for (const quality of [82, 72, 60, 45]) {
          out = await sharp(picture).jpeg({ quality, mozjpeg: true }).toBuffer();
          if (out.length <= 300 * 1024) break;
        }
        await writeAtomic(target, out);
        return target;
      }

      if (file === "blur.webp") {
        // The tiny blurred placeholder shown while a photo loads: 40px wide, nothing to protect.
        const meta = await sharp(clean.data, { failOn: "none" }).metadata().catch(() => null);
        const alreadyTiny = !clean.resize && !!meta?.width && meta.width <= 64;
        const out = alreadyTiny
          ? clean.data
          : await sharp(clean.data, { failOn: "none" }).rotate().resize({ width: 40, withoutEnlargement: true }).blur(3).webp({ quality: 30 }).toBuffer();
        await writeAtomic(target, out);
        return target;
      }

      const width = IMAGE_WIDTHS[file] || 1600;
      const out = await burnWatermark(clean.data, {
        targetWidth: clean.resize ? width : undefined,
        quality: width >= 1200 ? 86 : 84,
      });
      await writeAtomic(target, out);
      return target;
    });
  })()
    .catch((err) => {
      console.error("[media-protect] photo failed:", err?.message || err);
      return null;
    })
    .finally(() => imageInFlight.delete(target));

  imageInFlight.set(target, job);
  return job;
}

async function loadVideoPoster(source: string, file: string): Promise<Buffer | null> {
  const kind = source[0];
  const rest = source.slice(2);
  if (kind === "v") {
    const stored =
      (await fetchBuffer(`${r2Base()}/media/videos/${rest}/${file}`)) ||
      (await fetchBuffer(`${r2Base()}/media/videos/${rest}/video.jpg`)) ||
      (await fetchBuffer(`${r2Base()}/media/videos/${rest}/poster.webp`));
    if (stored) return stored;
  }
  if (kind === "c") {
    // Cloudinary can cut the first frame itself.
    const poster = `https://res.cloudinary.com/${rest}`
      .replace(/\/upload\/(?:[a-z]+_[^/]+\/)?/, "/upload/so_0,f_jpg,q_auto,w_720/")
      .replace(/\.[^./?]+(\?.*)?$/, ".jpg");
    const data = await fetchBuffer(poster);
    if (data) return data;
  }
  // Anything else: take a frame from the video itself.
  const location = cleanVideoLocation(source);
  if (!location) return null;
  const temp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lucerne-poster-"));
  try {
    let input = location.file;
    if (!input && location.url) {
      const data = await fetchBuffer(location.url);
      if (!data) return null;
      input = path.join(temp, "in.mp4");
      await fs.promises.writeFile(input, data);
    }
    if (!input) return null;
    const out = path.join(temp, "frame.jpg");
    await execFileAsync("ffmpeg", ["-i", input, "-ss", "0.5", "-frames:v", "1", "-vf", "scale='min(720,iw)':-2", "-y", out]);
    return await fs.promises.readFile(out);
  } catch {
    return null;
  } finally {
    await fs.promises.rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}

/* ───────────────────────────── Watermarking videos ───────────────────────────── */

// A video takes a while to encode, so it is prepared in the background, one at a time.
// It is queued the first time its address is sent to a shopper. Until its watermarked
// copy is ready the video is relayed through the server: the real address stays hidden.
const videoQueue: string[] = [];
const videoState = new Map<string, "queued" | "ready" | "failed">();
const videoRetryAt = new Map<string, number>();
let videoWorking = false;

/** When the watermarked copy of a video became available (0 = not yet known to exist). */
const videoReadyAt = new Map<string, number>();
const videoCheckedAt = new Map<string, number>();

function markVideoReady(source: string, at = Date.now()): void {
  videoState.set(source, "ready");
  if (!videoReadyAt.has(source)) videoReadyAt.set(source, at);
}

/** Does the watermarked copy exist? Asked while page data is being sent, so it must be quick. */
function videoIsReady(source: string): boolean {
  if (videoReadyAt.has(source)) return true;
  const now = Date.now();
  if (now - (videoCheckedAt.get(source) || 0) < 20_000) return false;
  if (videoCheckedAt.size > 20000) videoCheckedAt.clear();
  videoCheckedAt.set(source, now);
  try {
    const stat = fs.statSync(cacheFile(source, cacheName("video.mp4")));
    if (stat.isFile() && stat.size > 0) {
      markVideoReady(source, stat.mtimeMs);
      return true;
    }
  } catch { /* not prepared yet */ }
  return false;
}

function videoFileFor(source: string): string {
  return videoIsReady(source) ? "video.mp4" : RAW_VIDEO;
}

function warmVideo(source: string): void {
  const state = videoState.get(source);
  if (state === "queued" || state === "ready") return;
  if (state === "failed" && Date.now() < (videoRetryAt.get(source) || 0)) return;
  videoState.set(source, "queued");
  videoQueue.push(source);
  if (!videoWorking) void runVideoQueue();
}

async function runVideoQueue(): Promise<void> {
  if (videoWorking) return;
  videoWorking = true;
  try {
    while (videoQueue.length) {
      const source = videoQueue.shift()!;
      try {
        const target = cacheFile(source, cacheName("video.mp4"));
        if (!(await exists(target))) await encodeProtectedVideo(source, target);
        markVideoReady(source);
      } catch (err: any) {
        console.error("[media-protect] video failed:", err?.message || err);
        videoState.set(source, "failed");
        videoRetryAt.set(source, Date.now() + 10 * 60 * 1000);
      }
    }
  } finally {
    videoWorking = false;
  }
}

async function videoWidth(file: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width", "-of", "csv=p=0", file,
    ]);
    const width = Number(String(stdout).trim().split(/[\s,]+/)[0]);
    return Number.isFinite(width) && width > 0 ? width : 720;
  } catch {
    return 720;
  }
}

async function encodeProtectedVideo(source: string, target: string): Promise<void> {
  const location = cleanVideoLocation(source);
  if (!location) throw new Error("unknown video source");
  const temp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lucerne-protect-"));
  try {
    let input = location.file;
    if (!input && location.url) {
      const response = await fetch(location.url);
      if (!response.ok || !response.body) throw new Error(`video fetch ${response.status}`);
      input = path.join(temp, "in.mp4");
      await new Promise<void>((resolve, reject) => {
        const write = fs.createWriteStream(input!);
        Readable.fromWeb(response.body as any).on("error", reject).pipe(write).on("error", reject).on("finish", () => resolve());
      });
    }
    if (!input) throw new Error("video not found");

    const width = await videoWidth(input);
    const markFile = path.join(temp, "mark.png");
    await fs.promises.writeFile(markFile, await markPng(Math.max(80, Math.round(width * VIDEO_MARK_SHARE))));

    const out = path.join(temp, "out.mp4");
    // Lowest priority and a single thread: preparing a video must never slow the shop down.
    await execFileAsync(
      "nice",
      [
        "-n", "19",
        "ffmpeg",
        "-i", input,
        "-i", markFile,
        "-filter_complex", "[0:v][1:v]overlay=(W-w)/2:(H-h)/2:format=auto,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p[v]",
        "-map", "[v]",
        // Shoppers never get sound: the shop's videos always play silent (a video's own
        // sound is kept apart, only for posting it on social media).
        "-an",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "23",
        "-profile:v", "main",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-threads", "1",
        "-y", out,
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    );
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    const staged = `${target}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    await fs.promises.copyFile(out, staged);
    await fs.promises.rename(staged, target);
  } finally {
    await fs.promises.rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}

/* ───────────────────────────── Sending ───────────────────────────── */

const TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".mp4": "video/mp4",
};

function sendCached(res: Response, file: string, name: string) {
  res.sendFile(
    file,
    {
      headers: {
        "Content-Type": TYPES[path.extname(name)] || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        // Other websites cannot embed these files in their own pages.
        "Cross-Origin-Resource-Policy": "same-site",
        "Content-Disposition": "inline",
        "X-Robots-Tag": "noarchive",
      },
      dotfiles: "allow",
      lastModified: true,
      etag: true,
    },
    (err) => {
      if (err && !res.headersSent) res.status(404).set("Cache-Control", "no-store").end();
    },
  );
}

/** The watermarked video under an address that must not be remembered (see RAW_VIDEO). */
function sendUncached(res: Response, file: string) {
  res.sendFile(
    file,
    { headers: { "Content-Type": "video/mp4", "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-site" }, dotfiles: "allow" },
    (err) => {
      if (err && !res.headersSent) res.status(404).set("Cache-Control", "no-store").end();
    },
  );
}

/** Relays the clean video while its watermarked copy is still being prepared. The address stays hidden. */
async function relayVideo(req: Request, res: Response, source: string): Promise<void> {
  const location = cleanVideoLocation(source);
  if (!location) { res.status(404).end(); return; }
  if (location.file) {
    res.sendFile(location.file, { headers: { "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-site" } }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
    return;
  }
  const headers: Record<string, string> = {};
  if (req.headers.range) headers.range = String(req.headers.range);
  const upstream = await fetch(location.url!, { headers });
  if (!upstream.ok && upstream.status !== 206) { res.status(upstream.status === 416 ? 416 : 404).end(); return; }
  res.status(upstream.status);
  for (const name of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  if (!upstream.headers.get("accept-ranges")) res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  if (req.method === "HEAD" || !upstream.body) { res.end(); return; }
  const stream = Readable.fromWeb(upstream.body as any);
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

/* ───────────────────────────── Express wiring ───────────────────────────── */

/**
 * Call once, after the body parsers and before the routes.
 *  - GET /pm/<token>/<file>  → the watermarked photo or video
 *  - request bodies: protected addresses are turned back into the real ones
 *  - responses to shoppers: real addresses are swapped for protected ones
 */
export function installMediaProtection(app: Express): void {
  fs.promises.mkdir(CACHE_DIR, { recursive: true }).catch(() => {});

  // A photo that could not be prepared this time must not be remembered as missing by a
  // browser or a CDN: the next request tries again.
  const notFound = (res: Response) => res.status(404).set("Cache-Control", "no-store").end();

  const serve = async (req: Request, res: Response) => {
    try {
      const file = String(req.params.file || "");
      const source = openToken(String(req.params.token || ""));
      if (!source || !(IMAGE_FILES.has(file) || VIDEO_FILES.has(file) || file === SHARE_FILE)) return notFound(res);

      if (file === "video.mp4" || file === RAW_VIDEO) {
        const target = cacheFile(source, cacheName("video.mp4"));
        const ready = videoIsReady(source) || (await exists(target) && (markVideoReady(source), true));
        // A copy made with the earlier mark size keeps playing until the new one is ready,
        // so a video is never shown without a watermark while it is being remade.
        const olderCopy = cacheFile(source, "video.mp4");
        if (file === RAW_VIDEO) {
          // The raw address keeps playing the stored video while its watermarked copy is being
          // prepared and for a while after (a shopper may be in the middle of watching it).
          const readySince = videoReadyAt.get(source) || 0;
          if (ready && Date.now() - readySince > RAW_GRACE_MS) return sendUncached(res, target);
          if (!ready) warmVideo(source);
          if (await exists(olderCopy)) return sendUncached(res, olderCopy);
          return await relayVideo(req, res, source);
        }
        if (ready) return sendCached(res, target, file);
        warmVideo(source);
        if (await exists(olderCopy)) return sendUncached(res, olderCopy);
        return await relayVideo(req, res, source);
      }

      const ready = await protectedImage(source, file);
      if (!ready) return notFound(res);
      return sendCached(res, ready, file);
    } catch (err: any) {
      console.error("[media-protect] request failed:", err?.message || err);
      if (!res.headersSent) res.status(500).set("Cache-Control", "no-store").end();
    }
  };
  app.get(`${PROTECTED_PREFIX}:token/:file`, serve);
  app.get(`${OLD_PROTECTED_PREFIX}:token/:file`, serve);

  if (!ENABLED) {
    console.warn("[media-protect] switched OFF (MEDIA_PROTECT=off): shoppers receive the plain photo addresses");
  } else {
    // Shortly after start, look at the catalogue the way a shopper would, so the background
    // warm-up begins on its own instead of waiting for the first visitor.
    const port = parseInt(process.env.PORT || "5000", 10);
    setTimeout(() => {
      fetch(`http://127.0.0.1:${port}/api/products`).then((r) => r.arrayBuffer()).catch(() => {});
    }, 20_000).unref?.();
  }

  app.use((req: Request, res: Response, next: NextFunction) => {
    // 1. Incoming: nothing protected may reach a route or the database.
    if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
      try { unprotectDeep(req.body); } catch { /* leave the body as it came */ }
    }

    // 2. Outgoing: shoppers only ever see protected addresses.
    const originalSend = res.send.bind(res);
    res.send = ((body?: any) => {
      try {
        if (ENABLED && typeof body === "string" && body.length > 20 && !DECORATION_ROUTES.test(req.path) && !wantsRealMedia(req)) {
          const type = String(res.getHeader("Content-Type") || "").toLowerCase();
          const isJson = type.includes("json");
          const isPage = !type || type.includes("html") || type.includes("xml");
          if (isJson || isPage) {
            // Pages read by search engines and link previews need full addresses.
            const swapped = protectText(body, isJson ? "" : siteOrigin(req));
            if (swapped !== body) {
              body = swapped;
              // A shopper's cached answer must never be reused for staff, or the other way round.
              if (req.path.startsWith("/api")) { res.vary("X-Lucerne-Area"); res.vary("Cookie"); }
            }
          }
        }
      } catch (err: any) {
        console.error("[media-protect] response rewrite failed:", err?.message || err);
      }
      return originalSend(body);
    }) as typeof res.send;

    next();
  });
}
