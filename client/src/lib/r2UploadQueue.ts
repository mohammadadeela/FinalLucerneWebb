import { useSyncExternalStore } from "react";
import { addUploadedPhotosToR2Draft } from "./r2BulkDraft";

/**
 * The R2 photo and video uploads, one file at a time, kept outside any page:
 *
 * - Going to another admin page or view does not stop them; the queue keeps going.
 * - Each file is kept in this browser (IndexedDB) until it is on R2, so when the page is
 *   closed or the phone browser drops it, the uploads start again by themselves next time
 *   an admin page opens.
 * - A connection lost on the way (leaving the phone browser, bad network) only pauses the
 *   file; it goes on when the page is back or the network returns.
 * - Every file has its own key, which the server remembers with the finished link, so a
 *   file that already arrived is never stored twice: it is asked for first, not sent again.
 */

export type R2UploadedMedia = { type: "image" | "video"; url: string; poster?: string; filename: string };
export type UploadStatus = "queued" | "uploading" | "processing" | "waiting" | "done" | "error";

export interface UploadJob {
  /** Also the upload key the server remembers. */
  id: string;
  name: string;
  size: number;
  lastModified: number;
  type: "image" | "video";
  status: UploadStatus;
  progress: number;
  /** "signin": the admin must sign in again; "file": the file is gone from this browser; otherwise the server's reason. */
  error?: string;
  result?: R2UploadedMedia;
  attempts: number;
  addedAt: number;
}

const imageExt = /\.(jpe?g|png|gif|webp|avif|heic|heif)$/i;
const videoExt = /\.(mp4|mov|webm|avi|mkv|m4v)$/i;
const IMAGE_LIMIT = 25 * 1024 * 1024;
const VIDEO_LIMIT = 500 * 1024 * 1024;
const MAX_ATTEMPTS = 12;
const LIST_KEY = "lucerne.r2uploads.v1";

let jobs: UploadJob[] = [];
const memoryFiles = new Map<string, Blob>();
const listeners = new Set<() => void>();
let running = false;
let started = false;

/* ── The list, kept in this browser ─────────────────────────────────── */

function saveList() {
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(jobs));
  } catch {
    /* the files themselves are what matters; the list is rebuilt from them if needed */
  }
}

function setJobs(next: UploadJob[]) {
  jobs = next;
  saveList();
  listeners.forEach((listener) => listener());
}

function update(id: string, patch: Partial<UploadJob>) {
  setJobs(jobs.map((job) => (job.id === id ? { ...job, ...patch } : job)));
}

/* ── The files, kept in this browser until they are on R2 ───────────── */

const DB_NAME = "lucerne-r2-uploads";
const STORE = "files";
let dbPromise: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function storeFile(id: string, file: Blob): Promise<void> {
  const database = await db();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(file, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve(); // too big for this browser: the file stays in memory only
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function loadFile(id: string): Promise<Blob | undefined> {
  const database = await db();
  if (!database) return undefined;
  return new Promise((resolve) => {
    try {
      const request = database.transaction(STORE, "readonly").objectStore(STORE).get(id);
      request.onsuccess = () => resolve(request.result || undefined);
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function dropFile(id: string): Promise<void> {
  memoryFiles.delete(id);
  const database = await db();
  if (!database) return;
  try {
    database.transaction(STORE, "readwrite").objectStore(STORE).delete(id);
  } catch {
    /* nothing to remove */
  }
}

/* ── Talking to the server ───────────────────────────────────────────── */

type Known = { state: "done"; result: R2UploadedMedia } | { state: "processing" } | { state: "unknown" } | { state: "offline" };

async function askServer(job: UploadJob): Promise<Known> {
  try {
    const res = await fetch(`/api/admin/r2/upload-status?key=${encodeURIComponent(job.id)}`, { credentials: "include", cache: "no-store" });
    if (!res.ok) return { state: res.status === 401 ? "offline" : "unknown" };
    const data = await res.json();
    if (data?.state === "done" && data.url) {
      return { state: "done", result: { type: job.type, url: data.url, poster: data.poster || undefined, filename: job.name } };
    }
    return data?.state === "processing" ? { state: "processing" } : { state: "unknown" };
  } catch {
    return { state: "offline" };
  }
}

/** While the server still works on a file (a long video), ask every few seconds. */
async function waitForServer(job: UploadJob): Promise<Known> {
  const until = Date.now() + 45 * 60 * 1000;
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const known = await askServer(job);
    if (known.state !== "processing") return known;
  }
  return { state: "unknown" };
}

class SendError extends Error {
  constructor(message: string, public retry: boolean, public signin = false, public processing = false) {
    super(message);
  }
}

function send(job: UploadJob, file: Blob): Promise<R2UploadedMedia> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const data = new FormData();
    const isImage = job.type === "image";
    data.append(isImage ? "image" : "video", file, job.name);
    xhr.open("POST", isImage ? "/api/admin/r2/upload-image" : "/api/admin/r2/upload-video");
    xhr.withCredentials = true;
    xhr.setRequestHeader("X-Upload-Key", job.id);
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const progress = Math.min(100, Math.round((event.loaded / event.total) * 100));
      update(job.id, { progress, status: progress >= 100 ? "processing" : "uploading" });
    };
    xhr.onload = () => {
      let response: any = {};
      try {
        response = JSON.parse(xhr.responseText || "{}");
      } catch {
        /* not JSON: judged by the status below */
      }
      if (xhr.status >= 200 && xhr.status < 300 && response.storage === "r2" && response.url) {
        resolve({ type: job.type, url: response.url, poster: response.poster, filename: job.name });
      } else if (xhr.status === 409 && response.state === "processing") {
        reject(new SendError("processing", true, false, true));
      } else if (xhr.status === 401) {
        reject(new SendError("signin", true, true));
      } else if (xhr.status === 0 || xhr.status === 502 || xhr.status === 503 || xhr.status === 504) {
        // The proxy gave up or the connection dropped: the server may still finish it.
        reject(new SendError("network", true));
      } else {
        reject(new SendError(response.message || `HTTP ${xhr.status}`, false));
      }
    };
    xhr.onerror = () => reject(new SendError("network", true));
    xhr.onabort = () => reject(new SendError("network", true));
    xhr.ontimeout = () => reject(new SendError("network", true));
    xhr.send(data);
  });
}

/* ── The queue ───────────────────────────────────────────────────────── */

function finish(job: UploadJob, result: R2UploadedMedia) {
  update(job.id, { status: "done", progress: 100, result, error: undefined });
  void dropFile(job.id);
  if (result.type === "image") addUploadedPhotosToR2Draft([result.url]);
}

async function runJob(job: UploadJob): Promise<void> {
  update(job.id, { status: "uploading", progress: 0, error: undefined });

  // Sent before (page closed, connection lost): it may already be on R2, or still being made ready there.
  if (job.attempts > 0) {
    let known = await askServer(job);
    if (known.state === "processing") {
      update(job.id, { status: "processing", progress: 100 });
      known = await waitForServer(job);
    }
    if (known.state === "done") return finish(job, known.result);
    if (known.state === "offline") return update(job.id, { status: "waiting", progress: 0 });
  }

  const file = memoryFiles.get(job.id) ?? (await loadFile(job.id));
  if (!file) return update(job.id, { status: "error", error: "file" });
  memoryFiles.set(job.id, file);

  // Only real sends count toward the limit, not the waits for a connection.
  const attempt = job.attempts + 1;
  update(job.id, { attempts: attempt });
  try {
    finish(job, await send(job, file));
  } catch (err: any) {
    if (err instanceof SendError && err.processing) {
      update(job.id, { status: "processing", progress: 100 });
      const known = await waitForServer(job);
      if (known.state === "done") return finish(job, known.result);
      return update(job.id, { status: "queued", progress: 0 });
    }
    if (err instanceof SendError && err.retry && attempt < MAX_ATTEMPTS) {
      return update(job.id, { status: "waiting", progress: 0, error: err.signin ? "signin" : undefined });
    }
    update(job.id, { status: "error", progress: 0, error: err?.message || "Upload failed" });
  }
}

async function run(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (;;) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) break;
      const next = jobs.find((job) => job.status === "queued");
      if (!next) break;
      await runJob(next);
    }
  } finally {
    running = false;
  }
}

/** Paused files go on: when the page is seen again, the network is back, or every half minute. */
function resumeWaiting() {
  if (jobs.some((job) => job.status === "waiting")) {
    setJobs(jobs.map((job) => (job.status === "waiting" ? { ...job, status: "queued" } : job)));
  }
  void run();
}

/** Starts the queue once, on any admin page: files left from a closed page go on by themselves. */
export function startR2UploadQueue(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  try {
    const saved = JSON.parse(localStorage.getItem(LIST_KEY) || "[]");
    if (Array.isArray(saved)) {
      // A file the page was sending when it closed starts again (after asking the server what it has).
      jobs = saved.map((job: UploadJob) =>
        ["uploading", "processing", "waiting"].includes(job.status) ? { ...job, status: "queued" as const, progress: 0 } : job,
      );
    }
  } catch {
    jobs = [];
  }
  listeners.forEach((listener) => listener());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") resumeWaiting();
  });
  window.addEventListener("online", resumeWaiting);
  window.addEventListener("focus", resumeWaiting);
  setInterval(() => {
    if (document.visibilityState === "visible") resumeWaiting();
  }, 30_000);
  setTimeout(() => void run(), 1500);
}

/** Adds files to the queue; returns the ones that can't be uploaded, with the reason. */
export function enqueueR2Files(files: File[]): string[] {
  startR2UploadQueue();
  const rejected: string[] = [];
  const signature = (name: string, size: number, modified: number) => `${name}:${size}:${modified}`;
  const known = new Set(jobs.filter((job) => job.status !== "error").map((job) => signature(job.name, job.size, job.lastModified)));
  const added: UploadJob[] = [];
  for (const file of files) {
    const type = imageExt.test(file.name) ? "image" : videoExt.test(file.name) ? "video" : null;
    if (!type) { rejected.push(`${file.name}: unsupported format`); continue; }
    if (file.size === 0) { rejected.push(`${file.name}: empty file`); continue; }
    if (file.size > (type === "image" ? IMAGE_LIMIT : VIDEO_LIMIT)) {
      rejected.push(`${file.name}: over ${type === "image" ? "25 MB" : "500 MB"}`);
      continue;
    }
    const sig = signature(file.name, file.size, file.lastModified);
    if (known.has(sig)) continue;
    known.add(sig);
    const id = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    memoryFiles.set(id, file);
    void storeFile(id, file);
    added.push({ id, name: file.name, size: file.size, lastModified: file.lastModified, type, status: "queued", progress: 0, attempts: 0, addedAt: Date.now() });
  }
  if (added.length) {
    setJobs([...jobs, ...added]);
    void run();
  }
  return rejected;
}

/** Failed files are tried again. */
export function retryFailedR2Uploads(): void {
  setJobs(jobs.map((job) => (job.status === "error" && job.error !== "file" ? { ...job, status: "queued", progress: 0, error: undefined } : job)));
  void run();
}

/** Removes the finished and failed rows from the list (files still uploading stay). */
export function clearFinishedR2Uploads(): void {
  const gone = jobs.filter((job) => job.status === "done" || job.status === "error");
  gone.forEach((job) => void dropFile(job.id));
  setJobs(jobs.filter((job) => job.status !== "done" && job.status !== "error"));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useR2UploadJobs(): UploadJob[] {
  return useSyncExternalStore(subscribe, () => jobs, () => jobs);
}

/** The upload list on the page is open: the small floating status then stays hidden. */
let panelsOpen = 0;
const panelListeners = new Set<() => void>();
export function markR2UploadPanelOpen(): () => void {
  panelsOpen++;
  panelListeners.forEach((listener) => listener());
  return () => {
    panelsOpen--;
    panelListeners.forEach((listener) => listener());
  };
}
export function useR2UploadPanelOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      panelListeners.add(listener);
      return () => panelListeners.delete(listener);
    },
    () => panelsOpen > 0,
    () => false,
  );
}
