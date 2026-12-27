import type JSZip from "jszip";

export type PhotoExportMode = "main" | "all" | "ai";

export interface PhotoDownload {
  blob: Blob;
  included: number;
  /** The products with a photo that could not be read (its file is gone): it is left out, and they are named. */
  missing: number[];
}

/** Why nothing was downloaded: `downloadProblem` says it in the admin's language. */
export class DownloadError extends Error {
  constructor(readonly reason: "no_photos" | "no_ai_photos" | "no_videos" | "unreadable" | "signed_out" | "failed") {
    super(reason);
  }
}

export function downloadProblem(err: unknown, ar: boolean): string {
  const say = (a: string, e: string) => (ar ? a : e);
  switch (err instanceof DownloadError ? err.reason : "failed") {
    case "no_photos": return say("لا توجد صور للمنتجات المحددة.", "The selected products have no photos.");
    case "no_ai_photos": return say("لا توجد صور مولّدة بالذكاء الاصطناعي للمنتجات المحددة.", "The selected products have no AI-generated photos.");
    case "no_videos": return say("المنتجات المحددة ليس لها فيديوهات.", "The selected products have no videos.");
    case "unreadable": return say("تعذّر الوصول إلى الملفات. يرجى رفعها من جديد من صفحة المنتج.", "The files could not be read. Upload them again on the product's page.");
    case "signed_out": return say("انتهت جلسة الدخول. يرجى تسجيل الدخول من جديد.", "You are signed out. Sign in again.");
    default: return say("تعذّر الاتصال بالخادم. يرجى المحاولة مرة أخرى.", "The server could not be reached. Try again.");
  }
}

/** Asks the server for files. What passes by itself (no connection for a moment, a server that is restarting) is tried again. */
export async function askForFiles(request: typeof fetch, path: string, body: unknown): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    let response: Response | undefined;
    try {
      response = await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
    } catch {
      /* no connection */
    }
    if (response?.ok) return response;
    if (response?.status === 401) throw new DownloadError("signed_out");
    if (response && response.status !== 502 && response.status !== 503) return response;
    if (attempt === 3) throw new DownloadError("failed");
    await new Promise((again) => setTimeout(again, attempt * 1500));
  }
}

/** The number in a header of the answer; -1 for anything else. */
const count = (response: Response, header: string) => {
  const value = Number(response.headers.get(header) ?? -1);
  return Number.isSafeInteger(value) ? value : -1;
};

/** The name for a file in the ZIP: with a number after it when another file has it already. */
export function freeName(archive: JSZip, name: string): string {
  let free = name;
  for (let n = 2; archive.file(free); n++) free = name.replace(/(\.[^.]*)?$/, `-${n}$1`);
  return free;
}

// Fetch small server batches, but save only ONE complete archive. This avoids
// long proxy requests and browsers blocking automatic multi-file downloads.
export async function prepareProductPhotoDownload(
  ids: number[],
  mode: PhotoExportMode,
  onProgress: (done: number, total: number) => void,
  request: typeof fetch = fetch,
  watermark = false,
): Promise<PhotoDownload> {
  const JSZip = (await import("jszip")).default;
  const archive = new JSZip();
  const missing: number[] = [];
  let included = 0;
  for (let offset = 0; ; ) {
    const response = await askForFiles(request, "/api/admin/products/photo-export", { ids, mode, offset, ...(watermark ? { watermark } : {}) });
    if (response.status === 404) throw new DownloadError(mode === "ai" ? "no_ai_photos" : "no_photos");
    if (!response.ok) throw new DownloadError("failed");
    const total = count(response, "X-Photos-Total"), here = count(response, "X-Photos-Included"), next = count(response, "X-Photos-Next-Offset");
    const gone = (response.headers.get("X-Photos-Missing") || "").split(",").filter(Boolean).map(Number);
    const files = here > 0 ? Object.values((await JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true })).files) : [];
    // Every photo is either in the ZIP or named as missing: nothing is left out in silence.
    if (files.length !== here || here + gone.length < 1 || (next === 0 ? offset + here + gone.length !== total : next !== offset + here + gone.length))
      throw new DownloadError("failed");
    for (const file of files) archive.file(freeName(archive, file.name), await file.async("uint8array"));
    included += here;
    missing.push(...gone);
    onProgress(included + missing.length, total);
    if (next === 0) break;
    offset = next;
  }
  if (!included) throw new DownloadError("unreadable");
  return { blob: await archive.generateAsync({ type: "blob", compression: "STORE" }), included, missing: [...new Set(missing)] };
}
