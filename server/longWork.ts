/**
 * Preparing a file can take minutes (a long video that gets the watermark), and no request may stay open that long:
 * the site's network cuts it. The first request starts the work and waits a while for it; the page asks again until
 * it is ready. Asking again joins the work that is going on, it never starts it twice.
 */
const works = new Map<string, Promise<unknown>>();
const WAIT_MS = 40 * 1000;
/** A finished file nobody came back for (the page was closed) is let go. */
const KEEP_MS = 2 * 60 * 1000;

/** What `work` made, or null while it is still going on. */
export async function finishedOrNull<T>(key: string, work: () => Promise<T>, waitMs = WAIT_MS): Promise<{ made: T } | null> {
  let going = works.get(key) as Promise<T> | undefined;
  const forget = () => void (works.get(key) === going && works.delete(key));
  if (!going) {
    going = work();
    works.set(key, going);
    going.then(() => setTimeout(forget, KEEP_MS).unref(), forget);
  }
  let timer: NodeJS.Timeout | undefined;
  const later = new Promise<null>((resolve) => (timer = setTimeout(resolve, waitMs, null)));
  try {
    const result = await Promise.race([going.then((made) => ({ made })), later]);
    if (result) forget();
    return result;
  } finally {
    clearTimeout(timer);
  }
}
