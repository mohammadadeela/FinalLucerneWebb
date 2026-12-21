// ── Who really visits the shop, and where they came from ─────────────────────
// The browser reports each page a shopper opens (client/src/lib/visitTracking.ts).
// One row in site_visits is one visit: a shopper arriving from somewhere and browsing;
// pages opened within 30 minutes of the last one belong to the same visit.
//
// Counted: real people only. Not counted: anything that does not run the app's
// JavaScript (most crawlers), anything that names itself a bot, the admin area, and
// signed-in staff.
//
// Nothing personal is kept: no IP address, no name. The visitor id is a random value
// made in the browser, used only to tell a new visitor from a returning one.

import type { Express, Request } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";

export type SourceKey =
  | "ai" | "instagram" | "facebook" | "tiktok" | "whatsapp" | "snapchat"
  | "google" | "search" | "social" | "referral" | "direct";

export interface VisitSource {
  source: SourceKey;
  /** The exact place: "ChatGPT", "Perplexity", "Bing", a website's host… */
  detail: string;
  paid: boolean;
  referrerHost: string;
}

const AI_ENGINES: [RegExp, string][] = [
  [/(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com)$/, "ChatGPT"],
  [/(^|\.)perplexity\.ai$/, "Perplexity"],
  [/(^|\.)(gemini\.google\.com|bard\.google\.com|aistudio\.google\.com)$/, "Gemini"],
  [/(^|\.)(copilot\.microsoft\.com|copilot\.com)$/, "Copilot"],
  [/(^|\.)claude\.ai$/, "Claude"],
  [/(^|\.)meta\.ai$/, "Meta AI"],
  [/(^|\.)(grok\.com|x\.ai)$/, "Grok"],
  [/(^|\.)deepseek\.com$/, "DeepSeek"],
  [/(^|\.)mistral\.ai$/, "Le Chat"],
  [/(^|\.)you\.com$/, "You.com"],
  [/(^|\.)phind\.com$/, "Phind"],
  [/(^|\.)poe\.com$/, "Poe"],
];
const AI_UTM: [RegExp, string][] = [
  [/chatgpt|openai/, "ChatGPT"], [/perplexity/, "Perplexity"], [/gemini|bard/, "Gemini"], [/copilot/, "Copilot"],
  [/claude/, "Claude"], [/meta\.?ai/, "Meta AI"], [/grok/, "Grok"], [/deepseek/, "DeepSeek"],
];
const SEARCH_ENGINES: [RegExp, string][] = [
  [/(^|\.)bing\.com$/, "Bing"], [/(^|\.)yahoo\.[a-z.]+$/, "Yahoo"], [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)yandex\.[a-z.]+$/, "Yandex"], [/(^|\.)ecosia\.org$/, "Ecosia"], [/(^|\.)search\.brave\.com$/, "Brave"],
  [/(^|\.)baidu\.com$/, "Baidu"], [/(^|\.)startpage\.com$/, "Startpage"],
];
const OTHER_SOCIAL: [RegExp, string][] = [
  [/(^|\.)(t\.me|telegram\.org|telegram\.me)$/, "Telegram"], [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "X"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"], [/(^|\.)(pinterest\.[a-z.]+|pin\.it)$/, "Pinterest"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "LinkedIn"], [/(^|\.)threads\.(net|com)$/, "Threads"], [/(^|\.)reddit\.com$/, "Reddit"],
];

const BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp\/|telegrambot|gptbot|chatgpt-user|perplexity|claude|anthropic|bytespider|python|curl|wget|axios|node-fetch|go-http|java\/|scrapy|monitor|uptime|pingdom|phantom|selenium|puppeteer|playwright/i;

function hostOf(url: string): string {
  if (!url) return "";
  const app = url.match(/^android-app:\/\/([a-z0-9._]+)/i);
  if (app) {
    const pkg = app[1].toLowerCase();
    if (pkg.includes("instagram")) return "instagram.com";
    if (pkg.includes("facebook")) return "facebook.com";
    if (pkg.includes("googlequicksearchbox") || pkg === "com.google.android.gm") return "google.com";
    if (pkg.includes("whatsapp")) return "whatsapp.com";
    if (pkg.includes("telegram")) return "t.me";
    if (pkg.includes("zhiliaoapp") || pkg.includes("ss.android.ugc")) return "tiktok.com";
    return pkg;
  }
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export interface VisitHit {
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
  /** Click ids found in the landing address: fbclid, gclid, ttclid, igshid… */
  clickIds?: string[];
  userAgent?: string;
  ownHost?: string;
}

/** Where a visit came from, worked out from the referrer, campaign tags, click ids and the app that opened the link. */
export function classifySource(hit: VisitHit): VisitSource {
  const host = hostOf(String(hit.referrer || ""));
  const own = String(hit.ownHost || "").toLowerCase().replace(/^www\./, "");
  const external = host && host !== own && !host.endsWith(`.${own}`) ? host : "";
  const utm = String(hit.utmSource || "").toLowerCase().trim().slice(0, 60);
  const medium = String(hit.utmMedium || "").toLowerCase().trim();
  const ids = new Set((hit.clickIds || []).map((id) => String(id).toLowerCase()));
  const ua = String(hit.userAgent || "");
  const paid = /^(cpc|ppc|paid|paidsocial|paid_social|paid-social|ads?|display|cpm)$/.test(medium) || ids.has("gclid") || ids.has("gbraid") || ids.has("wbraid");
  const is = (source: SourceKey, detail: string): VisitSource => ({ source, detail, paid, referrerHost: external });

  for (const [pattern, name] of AI_ENGINES) if (external && pattern.test(external)) return is("ai", name);
  for (const [pattern, name] of AI_UTM) if (utm && pattern.test(utm)) return is("ai", name);

  const inInstagram = /Instagram/i.test(ua);
  const inFacebook = /FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua);
  if (/(^|\.)instagram\.com$/.test(external) || /^(ig|instagram)$/.test(utm) || ids.has("igshid") || inInstagram) return is("instagram", "Instagram");
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/.test(external) || /^(fb|facebook|meta|messenger)$/.test(utm) || inFacebook || ids.has("fbclid")) return is("facebook", "Facebook");
  if (/(^|\.)tiktok\.com$/.test(external) || /tiktok/.test(utm) || ids.has("ttclid") || /musical_ly|BytedanceWebview|TikTok/i.test(ua)) return is("tiktok", "TikTok");
  if (/(^|\.)(whatsapp\.com|wa\.me)$/.test(external) || /whatsapp|^wa$/.test(utm)) return is("whatsapp", "WhatsApp");
  if (/(^|\.)snapchat\.com$/.test(external) || /snapchat|^snap$/.test(utm) || /Snapchat/i.test(ua) || ids.has("sccid")) return is("snapchat", "Snapchat");
  for (const [pattern, name] of OTHER_SOCIAL) if (external && pattern.test(external)) return is("social", name);

  if (/(^|\.)google\.[a-z.]+$/.test(external) || /^google$/.test(utm) || ids.has("gclid") || ids.has("gbraid") || ids.has("wbraid")) return is("google", "Google");
  for (const [pattern, name] of SEARCH_ENGINES) if (external && pattern.test(external)) return is("search", name);

  if (external) return is("referral", external);
  if (utm) return is("referral", utm);
  return is("direct", "");
}

function deviceOf(ua: string): string {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return "mobile";
  return "desktop";
}

// ── Storage ──────────────────────────────────────────────────────────────────

let tableReady: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS site_visits (
          id bigserial PRIMARY KEY,
          visitor_id text NOT NULL,
          source text NOT NULL,
          source_detail text NOT NULL DEFAULT '',
          paid boolean NOT NULL DEFAULT false,
          referrer_host text NOT NULL DEFAULT '',
          campaign text NOT NULL DEFAULT '',
          landing_path text NOT NULL DEFAULT '/',
          device text NOT NULL DEFAULT '',
          country text NOT NULL DEFAULT '',
          is_new boolean NOT NULL DEFAULT true,
          pageviews integer NOT NULL DEFAULT 1,
          viewed_product boolean NOT NULL DEFAULT false,
          ordered boolean NOT NULL DEFAULT false,
          created_at timestamptz NOT NULL DEFAULT now(),
          last_seen_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_site_visits_created_at ON site_visits (created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_site_visits_visitor ON site_visits (visitor_id, last_seen_at)`);
    })().catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
}

const rowsOf = (result: any): any[] => (Array.isArray(result) ? result : result?.rows) || [];
const VISIT_GAP_MINUTES = 30;
const TIME_ZONE = "Asia/Hebron";

function isStaff(req: Request): boolean {
  const role = (req as any).user?.role;
  return role === "admin" || role === "employee";
}

async function recordHit(req: Request): Promise<void> {
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, any>;
  const visitorId = String(body.vid || "");
  const path = String(body.path || "").split("?")[0].slice(0, 300);
  const ua = String(req.get("user-agent") || "");
  if (!/^[A-Za-z0-9-]{8,64}$/.test(visitorId) || !path.startsWith("/")) return;
  if (path.startsWith("/admin") || !ua || BOT_UA.test(ua) || isStaff(req)) return;

  await ensureTable();
  const viewedProduct = /^\/product\/\d+/.test(path);
  const ordered = /^\/(checkout\/success|order-confirmation)/.test(path);

  const where = classifySource({
    referrer: String(body.ref || "").slice(0, 500),
    utmSource: body.utmSource,
    utmMedium: body.utmMedium,
    clickIds: Array.isArray(body.clickIds) ? body.clickIds.slice(0, 10) : [],
    userAgent: ua,
    ownHost: req.hostname,
  });
  // Only the first page of a page-load can say where the shopper came from.
  const arrival = body.first === true;
  const cameFromOutside = arrival && (where.referrerHost !== "" || !!body.utmSource || (Array.isArray(body.clickIds) && body.clickIds.length > 0));

  const open = rowsOf(await db.execute(sql`
    SELECT id, source, source_detail FROM site_visits
    WHERE visitor_id = ${visitorId} AND last_seen_at > now() - make_interval(mins => ${VISIT_GAP_MINUTES})
    ORDER BY last_seen_at DESC LIMIT 1
  `))[0];

  // Same visit: another page, or a reload. Arriving again from a different place starts a new visit.
  const sameVisit = open && (!cameFromOutside || (open.source === where.source && open.source_detail === where.detail));
  if (sameVisit) {
    await db.execute(sql`
      UPDATE site_visits SET
        pageviews = pageviews + 1,
        last_seen_at = now(),
        viewed_product = viewed_product OR ${viewedProduct},
        ordered = ordered OR ${ordered}
      WHERE id = ${open.id}
    `);
    return;
  }

  const seenBefore = rowsOf(await db.execute(sql`SELECT 1 FROM site_visits WHERE visitor_id = ${visitorId} LIMIT 1`)).length > 0;
  const country = String(req.get("cf-ipcountry") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
  await db.execute(sql`
    INSERT INTO site_visits (visitor_id, source, source_detail, paid, referrer_host, campaign, landing_path, device, country, is_new, viewed_product, ordered)
    VALUES (
      ${visitorId}, ${where.source}, ${where.detail}, ${where.paid}, ${where.referrerHost},
      ${String(body.utmCampaign || "").slice(0, 80)}, ${path}, ${deviceOf(ua)}, ${country === "XX" || country === "T1" ? "" : country},
      ${!seenBefore}, ${viewedProduct}, ${ordered}
    )
  `);
}

// ── The admin's report ───────────────────────────────────────────────────────

const RANGES: Record<string, number> = { today: 1, "7": 7, "30": 30, "90": 90 };

async function buildReport(rangeKey: string) {
  await ensureTable();
  const days = RANGES[rangeKey] ?? 7;
  // Whole local days: "7" is today and the six days before it.
  const since = sql`((date_trunc('day', now() AT TIME ZONE ${TIME_ZONE}) - make_interval(days => ${days - 1})) AT TIME ZONE ${TIME_ZONE})`;
  const before = sql`((date_trunc('day', now() AT TIME ZONE ${TIME_ZONE}) - make_interval(days => ${days * 2 - 1})) AT TIME ZONE ${TIME_ZONE})`;
  const n = (value: any): number => Number(value) || 0;

  const [totals, previous, sources, engines, referrers, daily, landings, devices, countries, recent] = await Promise.all([
    db.execute(sql`
      SELECT count(*) AS visits, count(DISTINCT visitor_id) AS visitors,
             count(DISTINCT visitor_id) FILTER (WHERE is_new) AS new_visitors,
             coalesce(sum(pageviews), 0) AS pageviews,
             count(*) FILTER (WHERE viewed_product) AS product_visits,
             count(*) FILTER (WHERE ordered) AS orders
      FROM site_visits WHERE created_at >= ${since}`),
    db.execute(sql`
      SELECT count(*) AS visits, count(DISTINCT visitor_id) AS visitors
      FROM site_visits WHERE created_at >= ${before} AND created_at < ${since}`),
    db.execute(sql`
      SELECT source, count(*) AS visits, count(DISTINCT visitor_id) AS visitors,
             count(*) FILTER (WHERE paid) AS paid_visits,
             count(*) FILTER (WHERE viewed_product) AS product_visits,
             count(*) FILTER (WHERE ordered) AS orders
      FROM site_visits WHERE created_at >= ${since}
      GROUP BY source ORDER BY visits DESC`),
    db.execute(sql`
      SELECT source_detail AS name, count(*) AS visits, count(*) FILTER (WHERE ordered) AS orders
      FROM site_visits WHERE created_at >= ${since} AND source = 'ai'
      GROUP BY source_detail ORDER BY visits DESC LIMIT 12`),
    db.execute(sql`
      SELECT source_detail AS name, source, count(*) AS visits
      FROM site_visits WHERE created_at >= ${since} AND source IN ('referral', 'social', 'search') AND source_detail <> ''
      GROUP BY source_detail, source ORDER BY visits DESC LIMIT 15`),
    db.execute(sql`
      SELECT to_char(date_trunc('day', created_at AT TIME ZONE ${TIME_ZONE}), 'YYYY-MM-DD') AS day, source, count(*) AS visits
      FROM site_visits WHERE created_at >= ${since}
      GROUP BY 1, 2 ORDER BY 1`),
    db.execute(sql`
      SELECT landing_path AS path, count(*) AS visits
      FROM site_visits WHERE created_at >= ${since}
      GROUP BY landing_path ORDER BY visits DESC LIMIT 10`),
    db.execute(sql`
      SELECT device, count(*) AS visits FROM site_visits WHERE created_at >= ${since}
      GROUP BY device ORDER BY visits DESC`),
    db.execute(sql`
      SELECT country, count(*) AS visits FROM site_visits WHERE created_at >= ${since} AND country <> ''
      GROUP BY country ORDER BY visits DESC LIMIT 8`),
    db.execute(sql`
      SELECT created_at, source, source_detail, paid, landing_path, device, country, pageviews, is_new, ordered
      FROM site_visits WHERE created_at >= ${since}
      ORDER BY created_at DESC LIMIT 15`),
  ]);

  const total = rowsOf(totals)[0] || {};
  const prev = rowsOf(previous)[0] || {};

  // Every day of the range, also the days nobody came.
  const byDay = new Map<string, Record<string, number>>();
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
  for (let i = days - 1; i >= 0; i--) byDay.set(dayFormat.format(new Date(Date.now() - i * 86_400_000)), {});
  for (const row of rowsOf(daily)) {
    const day = byDay.get(String(row.day)) || {};
    day[String(row.source)] = n(row.visits);
    byDay.set(String(row.day), day);
  }

  return {
    range: RANGES[rangeKey] ? rangeKey : "7",
    totals: {
      visits: n(total.visits),
      visitors: n(total.visitors),
      newVisitors: n(total.new_visitors),
      returningVisitors: Math.max(0, n(total.visitors) - n(total.new_visitors)),
      pageviews: n(total.pageviews),
      productVisits: n(total.product_visits),
      orders: n(total.orders),
    },
    previous: { visits: n(prev.visits), visitors: n(prev.visitors) },
    sources: rowsOf(sources).map((r) => ({ source: String(r.source), visits: n(r.visits), visitors: n(r.visitors), paidVisits: n(r.paid_visits), productVisits: n(r.product_visits), orders: n(r.orders) })),
    aiEngines: rowsOf(engines).map((r) => ({ name: String(r.name || "AI"), visits: n(r.visits), orders: n(r.orders) })),
    referrers: rowsOf(referrers).map((r) => ({ name: String(r.name), source: String(r.source), visits: n(r.visits) })),
    daily: Array.from(byDay.entries()).sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, bySource]) => ({ day, bySource, total: Object.values(bySource).reduce((sum, v) => sum + v, 0) })),
    landings: rowsOf(landings).map((r) => ({ path: String(r.path), visits: n(r.visits) })),
    devices: rowsOf(devices).map((r) => ({ device: String(r.device || "desktop"), visits: n(r.visits) })),
    countries: rowsOf(countries).map((r) => ({ country: String(r.country), visits: n(r.visits) })),
    recent: rowsOf(recent).map((r) => ({
      at: new Date(r.created_at).toISOString(), source: String(r.source), detail: String(r.source_detail || ""), paid: !!r.paid,
      landing: String(r.landing_path), device: String(r.device || ""), country: String(r.country || ""), pageviews: n(r.pageviews), isNew: !!r.is_new, ordered: !!r.ordered,
    })),
  };
}

const inLine = new Map<string, Promise<void>>();

export function registerVisitorRoutes(app: Express): void {
  // Sent by the shop pages. Always answers at once; a failure here must never touch the shopper.
  app.post("/api/visit", (req, res) => {
    res.status(204).end();
    // One visitor's pages are written one after the other, in the order they were opened:
    // the second page must find the visit the first one started.
    const key = String(req.body?.vid || "").slice(0, 64);
    const previous = inLine.get(key) || Promise.resolve();
    const mine = previous
      .then(() => recordHit(req))
      .catch((err: any) => console.error("[visitors] hit not recorded:", err?.message || err))
      .finally(() => { if (inLine.get(key) === mine) inLine.delete(key); });
    inLine.set(key, mine);
  });

  app.get("/api/admin/visitors", async (req, res) => {
    if (!req.isAuthenticated() || (req.user as any).role !== "admin") return res.status(401).json({ message: "Unauthorized" });
    try {
      res.json(await buildReport(String(req.query.range || "7")));
    } catch (err: any) {
      console.error("[visitors] report failed:", err?.message || err);
      res.status(500).json({ message: "Failed to load visitors" });
    }
  });
}
