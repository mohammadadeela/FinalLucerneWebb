import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";

/**
 * Coming back with the Back button (or the phone's back swipe) brings the customer back
 * to exactly where she was: the same spot on the page, the same filters and search, the
 * same place in each product row, and the search results she had open. A page opened in
 * any other way still starts from the top (ScrollToTop in App.tsx).
 *
 * Every history entry gets its own key in history.state. Just before the customer leaves
 * an entry (a link, a button, Back/Forward, leaving the site), the page's scroll position
 * and everything the page registered with registerSnapshot() are kept under that key.
 * When she arrives at that entry again through Back/Forward, recallOnReturn() hands them
 * back. A normal visit never sees any of it, so pages behave as before.
 */

type NavType = "load" | "push" | "replace" | "pop";

export interface Visit {
  /** Counts every navigation. */
  id: number;
  /** "pop" = she came here with Back or Forward. */
  type: NavType;
  /** The history entry she is on. */
  key: string;
  /** performance.now() when she arrived. */
  at: number;
}

type EntryMemory = Record<string, unknown> & { y?: number; t?: number };

const STATE_KEY = "__lucerneNav";
const STORE_KEY = "lucerne_nav_memory_v1";
const MAX_ENTRIES = 60;
const PATCHED = "__lucerneNavMemory";

const memory = new Map<string, EntryMemory>();
const snapshotters = new Map<string, () => unknown>();
const listeners = new Set<() => void>();

let currentKey: string | null = null;
let visit: Visit = { id: 0, type: "load", key: "", at: 0 };

const hasDom = typeof window !== "undefined" && typeof history !== "undefined";
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function newKey(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function keyOf(state: unknown): string | null {
  const key = state && typeof state === "object" ? (state as Record<string, unknown>)[STATE_KEY] : null;
  return typeof key === "string" && key ? key : null;
}

function withKey(state: unknown, key: string): unknown {
  if (state === null || state === undefined) return { [STATE_KEY]: key };
  if (typeof state === "object" && !Array.isArray(state)) return { ...(state as object), [STATE_KEY]: key };
  // A state we cannot add to: that entry is simply not remembered.
  return state;
}

function pageY(): number {
  const y = window.scrollY || document.documentElement.scrollTop || document.body?.scrollTop || 0;
  return Math.max(0, Math.round(y));
}

function loadStored() {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return;
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === "object") memory.set(key, value as EntryMemory);
    }
  } catch {
    /* nothing kept, or storage is blocked */
  }
}

function persist() {
  try {
    let entries = Array.from(memory.entries());
    if (entries.length > MAX_ENTRIES) {
      entries = entries.sort((a, b) => (b[1].t || 0) - (a[1].t || 0)).slice(0, MAX_ENTRIES);
      memory.clear();
      for (const [key, value] of entries) memory.set(key, value);
    }
    sessionStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* private browsing or full storage: it still works until the page is reloaded */
  }
}

/** Keep the page she is leaving: its scroll position and what its parts registered. */
function snapshot(key: string | null) {
  if (!key) return;
  const entry: EntryMemory = { y: pageY(), t: Date.now() };
  snapshotters.forEach((read, id) => {
    try {
      const value = read();
      if (value !== undefined && value !== null) entry[id] = value;
    } catch {
      /* one part failing must not stop the others */
    }
  });
  memory.set(key, entry);
  persist();
}

function setVisit(type: NavType, key: string | null) {
  visit = { id: visit.id + 1, type, key: key || "", at: now() };
  listeners.forEach((listener) => listener());
}

if (hasDom && !(window as any)[PATCHED]) {
  Object.defineProperty(window, PATCHED, { value: true });
  loadStored();

  const push = history.pushState;
  const replace = history.replaceState;

  if (!keyOf(history.state)) {
    try {
      replace.call(history, withKey(history.state, newKey()), "");
    } catch {
      /* ignore */
    }
  }
  currentKey = keyOf(history.state);
  // Back/Forward into the site from another site counts as coming back too; a reload does not.
  let arrival: NavType = "load";
  try {
    const nav = performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type === "back_forward") arrival = "pop";
  } catch {
    /* older browser */
  }
  visit = { id: 0, type: arrival, key: currentKey || "", at: now() };

  history.pushState = function (this: History, state: unknown, unused: string, url?: string | URL | null) {
    snapshot(currentKey);
    const key = newKey();
    currentKey = key;
    setVisit("push", key);
    return push.call(this, withKey(state, key), unused, url);
  } as History["pushState"];

  history.replaceState = function (this: History, state: unknown, unused: string, url?: string | URL | null) {
    // Same entry: it keeps its key (and what is kept under it).
    const key = currentKey || newKey();
    currentKey = key;
    setVisit("replace", key);
    return replace.call(this, withKey(state, key), unused, url);
  } as History["replaceState"];

  // Registered before anything else listens, so the page she is leaving is still on screen.
  window.addEventListener(
    "popstate",
    () => {
      snapshot(currentKey);
      let key = keyOf(history.state);
      if (!key) {
        key = newKey();
        try {
          replace.call(history, withKey(history.state, key), "");
        } catch {
          /* ignore */
        }
      }
      currentKey = key;
      setVisit("pop", key);
    },
    { capture: true },
  );

  // A jump link inside a page (#shipping) makes a new entry without a key: give it one, so
  // the place she leaves from there is kept under the right entry.
  window.addEventListener("hashchange", () => {
    if (keyOf(history.state)) return;
    try {
      replace.call(history, withKey(history.state, newKey()), "");
    } catch {
      /* ignore */
    }
    currentKey = keyOf(history.state);
    setVisit("push", currentKey);
  });

  // Leaving the site (another site in the same tab, closing, reloading).
  window.addEventListener("pagehide", () => snapshot(currentKey));
}

/* ── reading it back ─────────────────────────────────────────────────────────── */

export function currentVisit(): Visit {
  return visit;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getVisit = () => visit;

/** The current visit; re-renders on every navigation. */
export function useVisit(): Visit {
  return useSyncExternalStore(subscribe, getVisit, getVisit);
}

/**
 * What was kept under `id` for this entry, but only when she came back to it with
 * Back/Forward (and, with maxAgeMs, only that soon after arriving). Otherwise undefined.
 */
export function recallOnReturn<T>(id: string, maxAgeMs?: number): T | undefined {
  if (visit.type !== "pop" || !visit.key) return undefined;
  if (maxAgeMs !== undefined && now() - visit.at > maxAgeMs) return undefined;
  const value = memory.get(visit.key)?.[id];
  return value === undefined || value === null ? undefined : (value as T);
}

/** Where the page was when she left it, when she has just come back to it. */
export function returnScrollY(): number | undefined {
  if (visit.type !== "pop" || !visit.key) return undefined;
  const y = memory.get(visit.key)?.y;
  return typeof y === "number" && Number.isFinite(y) ? y : undefined;
}

/**
 * Ask to have `read()` kept with the page whenever she leaves it. The value must be plain
 * data (it is stored as JSON); undefined/null keeps nothing. Returns the cleanup.
 */
export function registerSnapshot(id: string, read: () => unknown): () => void {
  snapshotters.set(id, read);
  return () => {
    if (snapshotters.get(id) === read) snapshotters.delete(id);
  };
}

/**
 * useState that comes back as it was when she returns to the page with Back. The third
 * value says whether it did, so effects that set the state on load can leave it alone.
 */
export function useReturnState<T>(id: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>, boolean] {
  const [restored] = useState(() => recallOnReturn<T>(id));
  const [value, setValue] = useState<T>(() =>
    restored !== undefined ? restored : typeof initial === "function" ? (initial as () => T)() : initial,
  );
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => registerSnapshot(id, () => latest.current), [id]);

  // The same page can stay on screen while she goes Back (one category page to another):
  // it takes the state it had then, too.
  const visit = useVisit();
  const seenVisit = useRef(visit.id);
  useLayoutEffect(() => {
    if (seenVisit.current === visit.id) return;
    seenVisit.current = visit.id;
    const saved = recallOnReturn<T>(id);
    if (saved !== undefined) setValue(saved);
  }, [visit.id, id]);

  return [value, setValue, restored !== undefined];
}

/* ── putting the page back where it was ─────────────────────────────────────── */

const STOP_ON = ["wheel", "touchstart", "pointerdown", "mousedown", "keydown"] as const;

/**
 * Scrolls back to `targetY` and holds it while the page is still drawing (products,
 * photos, fonts), until the spot is reached and the page stops growing. Stops at once
 * when she touches, scrolls, clicks or types, so it never fights her. Returns a cancel.
 */
export function restoreWindowScroll(targetY: number, maxMs = 6000): () => void {
  const target = Math.max(0, Math.round(targetY));
  const started = now();
  const SETTLE_MS = 500;
  let reachedAt = 0;
  let lastHeight = -1;
  let frame = 0;
  let done = false;

  const apply = () => {
    window.scrollTo({ top: target, left: 0, behavior: "instant" as ScrollBehavior });
  };
  const stop = () => {
    if (done) return;
    done = true;
    window.cancelAnimationFrame(frame);
    for (const type of STOP_ON) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    if (done) return;
    const t = now();
    const height = document.documentElement.scrollHeight;
    if (height !== lastHeight) {
      lastHeight = height;
      reachedAt = 0;
    }
    if (Math.abs(pageY() - target) > 1) {
      apply();
      reachedAt = 0;
    } else if (!reachedAt) {
      reachedAt = t;
    }
    if ((reachedAt && t - reachedAt > SETTLE_MS) || t - started > maxMs) {
      stop();
      return;
    }
    frame = window.requestAnimationFrame(tick);
  };

  for (const type of STOP_ON) window.addEventListener(type, stop, { capture: true, passive: true });
  apply();
  frame = window.requestAnimationFrame(tick);
  return stop;
}
