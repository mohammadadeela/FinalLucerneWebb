import { ZipOfFiles } from "@/lib/zip";

export type PhotoExportMode = "main" | "all" | "ai";

export interface PhotoDownload {
  archive: ZipOfFiles;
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

/** The site's network could not get an answer from the server: it is restarting, or busy for a moment. */
const PASSING = [502, 503, 504, 520, 521, 522, 523, 524];
const LONGEST_WAIT = 20 * 60 * 1000;

/**
 * Asks the server for a file, and reads it whole. What passes by itself (a connection that is cut, also in the middle
 * of the file; a server that is restarting) is tried again. A long video takes the server minutes to prepare: it
 * answers 202 until the file is ready, and is asked again.
 */
export async function askForFile(request: typeof fetch, path: string, body: unknown): Promise<{ response: Response; file: Blob }> {
  const started = Date.now();
  for (let attempt = 1; ; ) {
    let response: Response | undefined;
    try {
      response = await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
      if (response.ok && response.status !== 202) return { response, file: await response.blob() };
    } catch {
      response = undefined;
    }
    if (response?.status === 401) throw new DownloadError("signed_out");
    const preparing = response?.status === 202;
    if (response && !preparing && !PASSING.includes(response.status)) return { response, file: new Blob() };
    if (preparing ? Date.now() - started > LONGEST_WAIT : attempt === 5) throw new DownloadError("failed");
    attempt = preparing ? 1 : attempt + 1;
    await new Promise((again) => setTimeout(again, (attempt - 1) * 1500));
  }
}

/** The number in a header of the answer; -1 for anything else. */
const count = (response: Response, header: string) => {
  const value = Number(response.headers.get(header) ?? -1);
  return Number.isSafeInteger(value) ? value : -1;
};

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
  const archive = new ZipOfFiles();
  const missing: number[] = [];
  let included = 0;
  for (let offset = 0; ; ) {
    const { response, file: part } = await askForFile(request, "/api/admin/products/photo-export", { ids, mode, offset, ...(watermark ? { watermark } : {}) });
    if (response.status === 404) throw new DownloadError(mode === "ai" ? "no_ai_photos" : "no_photos");
    if (!response.ok) throw new DownloadError("failed");
    const total = count(response, "X-Photos-Total"), here = count(response, "X-Photos-Included"), next = count(response, "X-Photos-Next-Offset");
    const gone = (response.headers.get("X-Photos-Missing") || "").split(",").filter(Boolean).map(Number);
    const files = here > 0 ? Object.values((await JSZip.loadAsync(await part.arrayBuffer(), { checkCRC32: true })).files) : [];
    // Every photo is either in the ZIP or named as missing: nothing is left out in silence.
    if (files.length !== here || here + gone.length < 1 || (next === 0 ? offset + here + gone.length !== total : next !== offset + here + gone.length))
      throw new DownloadError("failed");
    for (const file of files) await archive.add(file.name, await file.async("blob"));
    included += here;
    missing.push(...gone);
    onProgress(included + missing.length, total);
    if (next === 0) break;
    offset = next;
  }
  if (!included) throw new DownloadError("unreadable");
  return { archive, included, missing: [...new Set(missing)] };
}
