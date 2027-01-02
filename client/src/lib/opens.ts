/** (An iPhone tells the page of a press only on what has a handler of its own.) */
const own = () => {};

/**
 * Put on a small picture (`<img {...opens(address, name)} />`), it makes a press on it open it large
 * (components/admin/PhotoView.tsx): on a page, in a window, and in a row that a press does something else with.
 */
export const opens = (src?: string | null, name?: string | null) =>
  src && !src.includes("placeholder-product") ? { "data-photo": src, "data-photo-name": name || undefined, onClick: own } : {};

/** The largest size there is of a stored photo. */
export const largest = (src: string) => src.replace(/\/(?:sq)?(?:400|800|1200)\.webp(?=$|[?#])/i, "/main.webp");
