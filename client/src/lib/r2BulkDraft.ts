import { createDraftStore } from "./adminDraft";

/**
 * Everything the R2 upload (Products → bulk photo upload) is in the middle of: the step,
 * the loaded and selected photos, the groups, the AI results and the publish step. Kept
 * until the admin starts over, so leaving the page, the tab or the phone browser never
 * loses it, and AI work already paid for is never asked for again.
 */
export const r2BulkDraft = createDraftStore("r2-bulk", {
  step: 1,
  images: [],
  nextCursor: null,
  selected: new Set<string>(),
  groups: {},
  nextGroupId: 1,
  autoGroup: false,
  dimGrouped: false,
  products: [],
  /** What was filled in for each photo that has a product, by itself. */
  answers: {},
  /** The AI run in progress: the photos asked for, and the results already back (paid for). */
  aiRun: null,
  aiCount: { done: 0, total: 0 },
  globalCategory: "",
  globalSubcategory: "",
  globalPrice: "",
  globalCost: "",
  sizeOverrides: {},
  publishResults: null,
}, ["step"]);

/** How many products (and photos still waiting for the AI) are saved in the R2 upload, for its button. */
export function r2DraftPendingCount(): number {
  const products = r2BulkDraft.get<unknown[]>("products");
  const run = r2BulkDraft.get<{ urls?: string[]; done?: string[] } | null>("aiRun");
  const waitingForAi = run?.urls ? Math.max(0, run.urls.length - (run.done?.length || 0)) : 0;
  return (Array.isArray(products) ? products.length : 0) + waitingForAi;
}

/** Photos that finished uploading to R2 join the R2 upload's list, selected, like before. */
export function addUploadedPhotosToR2Draft(urls: string[]): void {
  const clean = urls.filter(Boolean);
  if (!clean.length) return;
  const added = clean.map((url) => ({
    publicId: url.replace(/^https?:\/\/[^/]+\//, "").replace(/\/main\.webp$/, ""),
    url: url.replace(/\/main\.webp$/, "/400.webp"),
    fullUrl: url,
    width: null,
    height: null,
    createdAt: new Date().toISOString(),
    format: "webp",
    bytes: 0,
  }));
  const fresh = new Set(clean);
  r2BulkDraft.set<any[]>("images", (prev) => [...added, ...(prev || []).filter((img: any) => !fresh.has(img.fullUrl))]);
  r2BulkDraft.set<Set<string>>("selected", (prev) => new Set([...Array.from(prev || []), ...clean]));
  r2BulkDraft.set<number>("step", (prev) => (prev <= 2 ? 2 : prev));
}
