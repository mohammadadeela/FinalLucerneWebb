/**
 * A page's own file couldn't be loaded. Two things do that:
 *  - a new version of the site went up and the old file is gone: opening the page again brings the new one;
 *  - there is no connection: a reload now would only show the browser's "no internet" page, so the shop
 *    says so itself and opens the page as soon as the connection is back.
 * A file that is really missing is not asked for again and again.
 */
export type PageLoad = "reloading" | "offline" | "failed";

const KEY = "page-reloaded-at";
let current: PageLoad | null = null;

export function pageLoadFailed(): PageLoad {
  if (current === "reloading") return current;
  if (navigator.onLine === false) {
    if (current !== "offline") window.addEventListener("online", () => window.location.reload(), { once: true });
    return (current = "offline");
  }
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 20_000) return "failed";
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* private mode: nothing to remember it by */
  }
  current = "reloading";
  window.location.reload();
  return current;
}

export function isPageLoadError(error: Error): boolean {
  return (
    error.name === "ChunkLoadError" ||
    /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading chunk \d+ failed/i.test(error.message)
  );
}
