/**
 * Scrolls a list smoothly and stops at its last piece. Safari on the iPhone carries out a smooth
 * scroll as asked even when it is longer than what is left, and the list is then left standing
 * past its end, on nothing; so the distance is cut to what there is before asking.
 */
export function glideTo(el: HTMLElement | null | undefined, to: { top?: number; left?: number }) {
  if (!el) return;
  const options: ScrollToOptions = { behavior: "smooth" };
  if (to.top !== undefined) {
    options.top = Math.min(Math.max(0, to.top), Math.max(0, el.scrollHeight - el.clientHeight));
  }
  if (to.left !== undefined) {
    const room = Math.max(0, el.scrollWidth - el.clientWidth);
    // Right to left, a row scrolls from 0 down to minus its room.
    const rtl = window.getComputedStyle(el).direction === "rtl";
    options.left = rtl ? Math.max(-room, Math.min(0, to.left)) : Math.min(room, Math.max(0, to.left));
  }
  el.scrollTo(options);
}

/** The same, by a distance from where the list is now. */
export function glideBy(el: HTMLElement | null | undefined, by: { top?: number; left?: number }) {
  if (!el) return;
  glideTo(el, {
    ...(by.top !== undefined ? { top: el.scrollTop + by.top } : {}),
    ...(by.left !== undefined ? { left: el.scrollLeft + by.left } : {}),
  });
}
