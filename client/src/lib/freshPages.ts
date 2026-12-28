import { useEffect } from "react";
import type { Query } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { NEWS_HEADER, NEWS_PATH, STAFF_NEWS_PATH, partsOf, type ShopNews } from "@shared/shopNews";
import { useAuth } from "@/hooks/use-auth";
import { timeoutSignal } from "@/lib/connection";
import { queryClient } from "@/lib/queryClient";

/* An open page keeps itself up to date. It hears from the server when each part of the shop last changed
   (server/shopNews.ts): on opening a page, on coming back to the window, every few seconds meanwhile, and at once after a
   change made here. What it shows is brought again only if a part it is made of changed after it was read; what isn't on
   the screen is brought when its page opens. When nothing changed, nothing is loaded and nothing moves. */

const STAFF_EVERY_MS = 5_000;
const SHOP_EVERY_MS = 30_000;
/** After a change made here: its own page has already asked for what it needs, and a long list of changes is heard once. */
const SETTLE_MS = 400;
const LONGEST_MS = 2_500;

/** The server's clock in the last news: whatever is asked for from now on is newer than that. */
let heard = 0;
/** When each thing in hand was asked for. */
const asked = new WeakMap<Query<any, any, any, any>, { wall: number; tick: number; heard: number }>();
queryClient.getQueryCache().subscribe((event) => {
  if (event.type === "updated" && event.action.type === "fetch") asked.set(event.query, { wall: Date.now(), tick: performance.now(), heard });
});

type Heard = { news: ShopNews; wall: number; tick: number };
/** What is in hand holds every change made up to this moment, by the server's clock. */
function newerThan(query: Query<any, any, any, any>, { news, wall, tick }: Heard): number {
  const from = asked.get(query);
  // It was filled in from another list, and never asked for by itself.
  if (!from) return query.state.dataUpdatedAt ? news.now - (wall - query.state.dataUpdatedAt) - 10_000 : Infinity;
  // (Two clocks, for a computer that slept or was set to another time in between.)
  return Math.max(from.heard, news.now - Math.max(wall - from.wall, tick - from.tick));
}
function bring(now: Heard) {
  void queryClient.invalidateQueries({
    predicate: (query) => {
      const seen = newerThan(query, now);
      return partsOf(query.queryKey).some((part) => (now.news.at[part] ?? 0) > seen);
    },
  });
}

let settling: { timer: number; since: number } | null = null;
const settled = () => {
  if (settling) window.clearTimeout(settling.timer);
  settling = null;
};
/** The news that came with the answer to a change made from this page (main.tsx). */
export function hearFrom(answer: Response): Response {
  const said = answer.headers.get(NEWS_HEADER);
  if (said) {
    try {
      const now: Heard = { news: JSON.parse(said), wall: Date.now(), tick: performance.now() };
      heard = Math.max(heard, now.news.now);
      const since = settling?.since ?? now.wall;
      settled();
      settling = { since, timer: window.setTimeout(() => { settling = null; bring(now); }, Math.max(0, Math.min(SETTLE_MS, since + LONGEST_MS - now.wall))) };
    } catch { /* the next look hears it */ }
  }
  return answer;
}

let staff = false, looking = false, lookedAt = 0;
/** What is a customer's own (her orders, her points) isn't in the news everybody hears: it is asked for again as she stays. */
const HER_OWN = /^\/api\/(orders|exchange-requests|loyalty)\b/;
async function look() {
  if (looking || document.visibilityState === "hidden") return;
  // The till before anyone has signed in.
  if (!staff && window.location.pathname.startsWith("/admin")) return;
  looking = true;
  const forStaff = staff;
  try {
    const answer = await fetch(forStaff ? STAFF_NEWS_PATH : NEWS_PATH, { credentials: "include", cache: "no-store", signal: timeoutSignal(10_000) });
    if (!answer.ok) return;
    const now: Heard = { news: await answer.json(), wall: Date.now(), tick: performance.now() };
    heard = Math.max(heard, now.news.now);
    settled();
    bring(now);
    if (!forStaff) void queryClient.invalidateQueries({ predicate: (q) => HER_OWN.test(String(q.queryKey[0])) && now.wall - q.state.dataUpdatedAt > SHOP_EVERY_MS / 2 });
  } catch {
    /* no connection: the next time */
  } finally {
    looking = false;
    lookedAt = Date.now();
  }
}

/** Another part of a page was opened (the till's statistics, its invoices, and back to the sale): as on opening a page. */
export const freshNow = () => void look();

/** Mounted once for the whole site. */
export function useFreshPages() {
  const [location] = useLocation();
  const { data: user } = useAuth();
  const isStaff = user?.role === "admin" || user?.role === "employee";
  useEffect(() => {
    staff = isStaff;
    void look();
  }, [isStaff, location]);

  useEffect(() => {
    // (Coming back to a window says so in more than one way.)
    const back = () => { if (Date.now() - lookedAt > 700) void look(); };
    const every = window.setInterval(() => {
      if (Date.now() - lookedAt >= (window.location.pathname.startsWith("/admin") ? STAFF_EVERY_MS : SHOP_EVERY_MS)) void look();
    }, 1_000);
    document.addEventListener("visibilitychange", back);
    for (const event of ["focus", "online", "pageshow"]) window.addEventListener(event, back);
    return () => {
      window.clearInterval(every);
      document.removeEventListener("visibilitychange", back);
      for (const event of ["focus", "online", "pageshow"]) window.removeEventListener(event, back);
    };
  }, []);
}
