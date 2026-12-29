import { useCallback, useSyncExternalStore } from "react";

/**
 * Work in progress the admin must never lose, such as the R2 upload's steps and the AI
 * results it paid for. It lives outside the page, so leaving to another page or tab
 * keeps it (and work still running, like AI batches, keeps writing to it). It is also
 * saved in this browser, so a reload or a phone browser that drops the page keeps it, and
 * on the server for the signed-in admin, so it opens on another device too.
 *
 * It may be open on a phone and on a computer at once. A change is always made on the latest
 * copy: it is sent with the copy it was made on, and when another device has saved since, that
 * device's copy is taken and the change is made on it again. So nothing done on one is undone
 * by an older copy left open on the other.
 */

type Listener = () => void;
type Updater<T> = T | ((prev: T) => T);

const SET_TAG = "__set__";
const replacer = (_key: string, value: any) => (value instanceof Set ? { [SET_TAG]: Array.from(value) } : value);
const reviver = (_key: string, value: any) =>
  value && typeof value === "object" && !Array.isArray(value) && Array.isArray(value[SET_TAG]) && Object.keys(value).length === 1
    ? new Set(value[SET_TAG])
    : value;

export interface DraftStore {
  get<T>(key: string): T;
  set<T>(key: string, value: Updater<T>): void;
  subscribe(listener: Listener): () => void;
  /** Starts over: everything back to the defaults, on every device. */
  clear(): void;
  /** Its page is entered: the server's copy, when it is newer than this browser's. */
  sync(): Promise<void>;
  /** While its page is open: what another device changes is seen here within seconds. */
  watch(): () => void;
}
/** A change made here, kept until the server has it. `null`: everything was cleared. */
type Change = { key: string; value: unknown } | null;

const SAVE_AFTER_MS = 1200;
const LOOK_EVERY_MS = 4000;

/** `own`: what each open page keeps for itself (the step it shows), whatever another device does meanwhile. */
export function createDraftStore(name: string, defaults: Record<string, unknown>, own: readonly string[] = []): DraftStore {
  const localKey = `lucerne.draft.${name}.v1`;
  const url = `/api/admin/drafts/${name}`;
  let state: Record<string, any> = {};
  let modifiedAt = 0;
  /** The server's copy that this one was made from. */
  let base = 0;
  let changes: Change[] = [];
  /** Work of a page that closed before the server had it, and when it was done: only what came of it is known. */
  let leftAt = 0;
  const listeners = new Set<Listener>();
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let entering = false;

  const notify = () => listeners.forEach((listener) => listener());
  const unsaved = () => changes.length > 0 || leftAt > 0;
  const saveLocal = () => {
    try {
      localStorage.setItem(localKey, JSON.stringify({ state, modifiedAt, base, unsaved: unsaved() }, replacer));
    } catch {
      /* full or blocked: the server copy still keeps it */
    }
  };
  const read = (raw: string) => {
    const copy = JSON.parse(raw, reviver);
    return { state: (copy?.state && typeof copy.state === "object" ? copy.state : {}) as Record<string, any>, modifiedAt: Number(copy?.modifiedAt) || 0, base: Number(copy?.base), unsaved: !!copy?.unsaved };
  };

  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(localKey) : null;
    if (raw) {
      const copy = read(raw);
      state = copy.state;
      modifiedAt = copy.modifiedAt;
      base = copy.base || 0;
      // (A copy from before `base` doesn't say whether the server has it.)
      if (copy.unsaved || Number.isNaN(copy.base)) leftAt = modifiedAt;
    }
  } catch {
    /* a broken copy is simply not used */
  }

  const make = (to: Record<string, any>, change: Change): Record<string, any> => {
    if (!change) return {};
    const { key, value } = change;
    const prev = key in to ? to[key] : defaults[key];
    const next = typeof value === "function" ? value(prev) : value;
    return Object.is(next, prev) ? to : { ...to, [key]: next };
  };

  /** Another copy in the place of this one, with what was changed here made on it again. */
  const take = (copy: { state?: unknown; modifiedAt?: unknown }, theirBase = Number(copy.modifiedAt) || 0) => {
    const theirs = JSON.parse(JSON.stringify(copy.state && typeof copy.state === "object" ? copy.state : {}, replacer), reviver);
    if (!entering) {
      for (const key of own) {
        if (key in state) theirs[key] = state[key];
        else delete theirs[key];
      }
    }
    state = changes.reduce(make, theirs);
    base = theirBase;
    leftAt = 0;
    modifiedAt = changes.length ? Date.now() : Number(copy.modifiedAt) || 0;
    saveLocal();
    notify();
  };

  let talking: Promise<void> | null = null;
  let again = false;
  /** Sends what was changed here, and hears what was changed elsewhere; one after the other, so each starts where the last one ended. */
  function talk(leaving = false): Promise<void> {
    if (talking) {
      again = true;
      return talking;
    }
    talking = (async () => {
      let tries = 0;
      do {
        again = false;
        await (unsaved() ? send(leaving) : ask());
      } while (again && ++tries < 8);
    })().finally(() => {
      talking = null;
      entering = false;
    });
    return talking;
  }

  async function send(leaving: boolean): Promise<void> {
    const sent = changes.length;
    const payload = JSON.stringify({ state, modifiedAt, base }, replacer);
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: payload,
        // A page being left may still send a small copy; a big one was saved moments before anyway.
        keepalive: leaving && payload.length < 60_000,
      });
      const answer = await res.json().catch(() => null);
      if (res.status === 409 && answer?.draft) {
        const theirs = Number(answer.draft.modifiedAt) || 0;
        if (leftAt >= theirs) base = theirs; // what a closed page had left is newer than theirs: it stays
        else take(answer.draft);
        again = unsaved();
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      base = Number(answer?.modifiedAt) || modifiedAt;
      changes = changes.slice(sent);
      leftAt = 0;
      saveLocal();
    } catch {
      /* it stays here: sent with the next change, or when the page is seen again or the connection is back */
    }
  }

  async function ask(): Promise<void> {
    try {
      const res = await fetch(`${url}?since=${base}`, { credentials: "include", cache: "no-store" });
      if (!res.ok) return;
      const { draft } = await res.json();
      if (!draft || Number(draft.modifiedAt) === base) return;
      if (unsaved()) again = true; // changed while asking: it is made on their copy when it is sent
      else take(draft);
    } catch {
      /* offline: this browser's copy is used */
    }
  }

  const changed = () => {
    modifiedAt = Date.now();
    notify();
    saveLocal();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void talk();
    }, SAVE_AFTER_MS);
  };

  if (typeof document !== "undefined") {
    const leave = () => {
      if (!unsaved()) return;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      void talk(true);
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") leave();
    });
    window.addEventListener("pagehide", leave);
    // Back online after a drop: the waiting copy goes up.
    window.addEventListener("online", () => {
      if (unsaved()) void talk();
    });
    // Another tab of this browser changed it.
    window.addEventListener("storage", (event) => {
      if (event.key !== localKey || !event.newValue || unsaved()) return;
      try {
        const copy = read(event.newValue);
        if (copy.modifiedAt > modifiedAt) take(copy, copy.base || 0);
      } catch {
        /* the server's copy comes with the next look */
      }
    });
  }

  return {
    get<T>(key: string): T {
      return (key in state ? state[key] : defaults[key]) as T;
    },
    set<T>(key: string, value: Updater<T>) {
      const next = make(state, { key, value });
      if (next === state) return;
      state = next;
      changes.push({ key, value });
      changed();
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clear() {
      state = {};
      changes = [null];
      changed();
    },
    sync() {
      entering = !changes.length;
      return talk();
    },
    watch() {
      const look = () => {
        if (document.visibilityState === "visible") void talk();
      };
      const timer = setInterval(look, LOOK_EVERY_MS);
      document.addEventListener("visibilitychange", look);
      window.addEventListener("focus", look);
      return () => {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", look);
        window.removeEventListener("focus", look);
      };
    },
  };
}

/** Like useState, but the value lives in the draft store (see above). */
export function useDraftState<T>(store: DraftStore, key: string): [T, (value: Updater<T>) => void] {
  const value = useSyncExternalStore(store.subscribe, () => store.get<T>(key), () => store.get<T>(key));
  const set = useCallback((next: Updater<T>) => store.set<T>(key, next), [store, key]);
  return [value, set];
}
