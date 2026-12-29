import { TILL_ORDERS_PATH, type ArrivedOrder, type TillNews } from "@shared/tillOrders";
import { printInApp } from "./printPage";

/* The till's side of a website order: it asks the server what is new, says so (OrderBell.tsx rings), and prints the
   order's paper on the till's printer. The server decides which order is next, so each prints once. */

const EVERY_MS = 10_000;
/* The app opens a window to print from, and the keyboard is that window's until the paper is out. So a paper waits
   for a pause in the cashier's typing and scanning, though never more than a minute. */
const PAUSE_MS = 4_000;
const LONGEST_WAIT_MS = 60_000;
/** After a paper that would not print: a minute, then two, then four, up to this. */
const LONGEST_RETRY_MS = 10 * 60_000;
/** Printers that make a file instead of a paper: a computer with nothing else leaves the orders to the shop's till. */
const NOT_PAPER = /pdf|\bxps\b|onenote|\bfax\b|anydesk|teamviewer/i;

/* What this till remembers, through a restart too: its own name, the last order it rang for, and what it printed that
   the server has not heard of yet (so nothing prints twice). */
const KEY = "lucerne-till-orders";
let memory: { till: string; heard: number | null; printed: number[] } = { till: "", heard: null, printed: [] };
function recall() {
  try {
    memory = { ...memory, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch { /* nothing can be kept: it lasts until the app closes */ }
  if (!memory.till) remember({ till: Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("") });
  return memory;
}
function remember(next: Partial<typeof memory>) {
  memory = { ...memory, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* the same */ }
}

/** Says what was heard and printed, and brings what is new (null: nothing). */
async function ask(ready: boolean): Promise<TillNews | null> {
  const { till, heard, printed } = recall();
  const res = await fetch(TILL_ORDERS_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ till, heard, printed, ready }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`till orders: ${res.status}`);
  const news: TillNews | null = res.status === 204 ? null : await res.json();
  if (news || printed.length) remember({ printed: memory.printed.filter((id) => !printed.includes(id)), heard: news ? news.heard : heard });
  return news;
}

/** Printed from the orders page: it does not print again by itself. */
export function printedByHand(id: number) {
  remember({ printed: [...recall().printed, id] });
}

async function printsOnPaper(app: any): Promise<boolean> {
  if (!app?.printReceipt) return false;
  if (!app.getPrinters) return true;
  const [config, printers] = await Promise.all([app.getConfig?.(), app.getPrinters()]);
  // A printer chosen in the settings that is gone is tried all the same: the message says to choose it again.
  const name = config?.printerName || (printers.find((p: any) => p.isDefault) ?? printers[0])?.name;
  return !!name && !NOT_PAPER.test(name);
}

/** Watches for as long as the till is signed in. Returns what stops it. */
export function watchTillOrders(on: { arrived: (orders: ArrivedOrder[]) => void; notPrinted: (id: number, error: unknown) => void }): () => void {
  const app = (window as any).electronPOS;
  const stop = new AbortController();
  let touchedAt = 0, readyAt = 0, retryAt = 0, checkedAt = 0, failures = 0, onPaper = false;
  const touched = () => { touchedAt = Date.now(); };
  window.addEventListener("keydown", touched, { capture: true, signal: stop.signal });
  window.addEventListener("pointerdown", touched, { capture: true, signal: stop.signal });

  /** Asks once, and prints one paper at most. Answers how long to wait before asking again. */
  const round = async (): Promise<number> => {
    const now = Date.now();
    if (now - checkedAt > 60_000) {
      checkedAt = now;
      const look = printsOnPaper(app).then((yes) => { onPaper = yes; }, () => { onPaper = true; });
      // Windows can take its time over a printer that is off: the ring does not wait for it.
      await Promise.race([look, new Promise((r) => setTimeout(r, 3_000))]);
    }
    const canPrint = onPaper && now >= retryAt;
    const paused = now - touchedAt > PAUSE_MS || now - readyAt > LONGEST_WAIT_MS;
    if (canPrint && paused) readyAt = now;
    const news = await ask(canPrint && paused);
    if (news?.arrived.length) on.arrived(news.arrived);
    if (!news?.slip) return canPrint && !paused ? 3_000 : EVERY_MS;
    const result = await printInApp(app, news.slip.paper).catch((error: unknown) => ({ ok: false, error }));
    if (result?.ok === false) {
      retryAt = Date.now() + Math.min(LONGEST_RETRY_MS, 60_000 * 2 ** failures++);
      on.notPrinted(news.slip.id, result.error);
      return EVERY_MS;
    }
    failures = 0;
    remember({ printed: [...memory.printed, news.slip.id] });
    return 1_000; // another may be waiting
  };
  const watch = async () => {
    while (!stop.signal.aborted) {
      // No connection, or the site is restarting: it asks again later.
      const wait = await round().catch(() => EVERY_MS);
      await new Promise<void>((next) => {
        const timer = setTimeout(next, wait);
        stop.signal.addEventListener("abort", () => { clearTimeout(timer); next(); }, { once: true });
      });
    }
  };
  // One of the till's windows at a time (an order opened from the till has a window of its own).
  if (navigator.locks) navigator.locks.request(KEY, { signal: stop.signal }, watch).catch(() => {});
  else void watch();
  return () => stop.abort();
}
