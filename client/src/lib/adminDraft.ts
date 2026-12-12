import { useCallback, useSyncExternalStore } from "react";

/**
 * Work in progress the admin must never lose, such as the R2 upload's steps and the AI
 * results it paid for. It lives outside the page, so leaving to another page or tab
 * keeps it (and work still running, like AI batches, keeps writing to it). It is also
 * saved in this browser, so a reload or a phone browser that drops the page keeps it, and
 * on the server for the signed-in admin, so it opens on another device too. The copy
 * changed last wins.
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
  /** Gets the server's copy once, when it is newer than this browser's. */
  sync(): Promise<void>;
}

export function createDraftStore(name: string, defaults: Record<string, unknown>): DraftStore {
  const localKey = `lucerne.draft.${name}.v1`;
  const url = `/api/admin/drafts/${name}`;
  let state: Record<string, any> = {};
  let modifiedAt = 0;
  const listeners = new Set<Listener>();
  let syncing: Promise<void> | null = null;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let unsaved = false;

  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(localKey) : null;
    if (raw) {
      const parsed = JSON.parse(raw, reviver);
      state = parsed?.state && typeof parsed.state === "object" ? parsed.state : {};
      modifiedAt = Number(parsed?.modifiedAt) || 0;
      unsaved = !!parsed?.unsaved;
    }
  } catch {
    /* a broken copy is simply not used */
  }

  const notify = () => listeners.forEach((listener) => listener());
  const body = () => JSON.stringify({ state, modifiedAt }, replacer);
  const saveLocal = () => {
    try {
      localStorage.setItem(localKey, JSON.stringify({ state, modifiedAt, unsaved }, replacer));
    } catch {
      /* full or blocked: the server copy still keeps it */
    }
  };

  const adopt = (incoming: any) => {
    if (!incoming || typeof incoming !== "object") return;
    const revived = JSON.parse(JSON.stringify(incoming), reviver);
    state = revived.state && typeof revived.state === "object" ? revived.state : {};
    modifiedAt = Number(revived.modifiedAt) || 0;
    unsaved = false;
    saveLocal();
    notify();
  };

  async function pushToServer(leaving = false): Promise<void> {
    if (!unsaved) return;
    const payload = body();
    unsaved = false;
    saveLocal();
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: payload,
        // A page being left may still send a small copy; a big one was saved moments before anyway.
        keepalive: leaving && payload.length < 60_000,
      });
      if (res.status === 409) {
        // Another device saved a newer copy: that one is shown.
        const newer = await res.json().catch(() => null);
        if (newer?.draft) adopt(newer.draft);
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      unsaved = true;
      saveLocal();
    }
  }

  function sync(): Promise<void> {
    if (!syncing) {
      syncing = (async () => {
        try {
          const res = await fetch(url, { credentials: "include", cache: "no-store" });
          if (res.ok) {
            const data = await res.json();
            const server = data?.draft;
            if (server && Number(server.modifiedAt) > modifiedAt) adopt(server);
          }
        } catch {
          /* offline: this browser's copy is used */
        }
        if (unsaved) await pushToServer();
      })();
    }
    return syncing;
  }

  const schedule = () => {
    unsaved = true;
    saveLocal();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void sync().then(() => pushToServer());
    }, 1200);
  };

  if (typeof document !== "undefined") {
    const leave = () => {
      if (!unsaved) return;
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      void pushToServer(true);
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") leave();
    });
    window.addEventListener("pagehide", leave);
    // Back online after a drop: the waiting copy goes up.
    window.addEventListener("online", () => {
      if (unsaved) void pushToServer();
    });
  }

  return {
    get<T>(key: string): T {
      return (key in state ? state[key] : defaults[key]) as T;
    },
    set<T>(key: string, value: Updater<T>) {
      const prev = (key in state ? state[key] : defaults[key]) as T;
      const next = typeof value === "function" ? (value as (p: T) => T)(prev) : value;
      if (Object.is(next, prev)) return;
      state = { ...state, [key]: next };
      modifiedAt = Date.now();
      schedule();
      notify();
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clear() {
      state = {};
      modifiedAt = Date.now();
      schedule();
      notify();
    },
    sync,
  };
}

/** Like useState, but the value lives in the draft store (see above). */
export function useDraftState<T>(store: DraftStore, key: string): [T, (value: Updater<T>) => void] {
  const value = useSyncExternalStore(store.subscribe, () => store.get<T>(key), () => store.get<T>(key));
  const set = useCallback((next: Updater<T>) => store.set<T>(key, next), [store, key]);
  return [value, set];
}
