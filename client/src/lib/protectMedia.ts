/* Keeps the shop's photos and videos from being taken.
 *
 * The real protection is on the server (server/mediaProtect.ts): a shopper's browser only
 * ever receives files with the Lucerne watermark burned in, under addresses that hide
 * where the clean files are. "Save page as", the developer tools or a download program
 * can only ever get the watermarked file.
 *
 * This file adds the browser side, on the shop only (never in the admin area, where
 * staff need to save and download):
 *   - no right-click menu, no long-press "Save photo" sheet, no dragging a photo out,
 *   - no download or picture-in-picture button on video players,
 *   - Save (Ctrl/Cmd+S), Print (Ctrl/Cmd+P) and View source (Ctrl/Cmd+U) are switched off,
 *     and a printed page (or "Save as PDF") comes out without the photos (index.css).
 *
 * Screenshots are not touched: they are taken by the phone or computer itself, not by the
 * browser, so a website cannot stop them. Whatever is captured carries the burned-in mark.
 */

/** Switches off the keyboard ways of saving the page: save, print, view source. */
function blockSaveKeys() {
  window.addEventListener("keydown", (e: KeyboardEvent) => {
    if (inAdmin()) return;
    const key = (e.key || "").toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    const save = mod && !e.altKey && (key === "s" || key === "p" || key === "u");
    const macSource = e.metaKey && e.altKey && key === "u";
    if (save || macSource) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}

const inAdmin = () => document.documentElement.classList.contains("admin-theme");

function isMedia(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.closest) return false;
  if (el.closest("img, video, picture, canvas")) return true;
  if (el.closest("input, textarea, select, [contenteditable]")) return false;
  // A link, button or figure that holds a photo anywhere inside it (a product card).
  const wrapper = el.closest("a, button, figure");
  if (wrapper && wrapper.querySelector("img, video, picture")) return true;
  // A photo behind a transparent layer (watermark, gradient): a sibling inside the same box.
  const box = el.closest("div, span");
  return !!box && !!box.querySelector(":scope > img, :scope > video, :scope > picture");
}

function lockVideo(video: HTMLVideoElement) {
  if (video.dataset.locked) return;
  video.dataset.locked = "1";
  video.setAttribute("controlsList", "nodownload noremoteplayback");
  video.disablePictureInPicture = true;
  (video as any).disableRemotePlayback = true;
}

export function protectMedia() {
  if (typeof window === "undefined" || (window as any).__lucerneMediaLocked) return;
  (window as any).__lucerneMediaLocked = true;

  const block = (e: Event) => {
    if (inAdmin() || !isMedia(e.target)) return;
    e.preventDefault();
  };
  document.addEventListener("contextmenu", block, true);
  document.addEventListener("dragstart", block, true);
  // Copying a photo itself (Safari and Chrome can "copy image" from the keyboard).
  document.addEventListener("copy", (e) => {
    if (inAdmin()) return;
    const selection = window.getSelection();
    if (selection && selection.toString().trim()) return; // copying text is fine
    if (isMedia(document.activeElement) || isMedia(e.target)) e.preventDefault();
  }, true);
  blockSaveKeys();
  // Android opens its "Download image" menu from a long press: the press is cancelled on
  // photos and videos before the menu can open. A normal tap or swipe is not affected.
  let pressTimer: number | undefined;
  const cancelPress = () => { if (pressTimer) { window.clearTimeout(pressTimer); pressTimer = undefined; } };
  document.addEventListener("touchstart", (e) => {
    cancelPress();
    if (inAdmin() || e.touches.length !== 1 || !isMedia(e.target)) return;
    const target = e.target as HTMLElement;
    pressTimer = window.setTimeout(() => {
      // Still holding after 350ms: this is a long press, not a tap.
      target.dispatchEvent(new Event("touchcancel", { bubbles: true }));
      window.getSelection()?.removeAllRanges();
    }, 350);
  }, { capture: true, passive: true });
  for (const type of ["touchend", "touchmove", "touchcancel", "scroll"]) {
    document.addEventListener(type, cancelPress, { capture: true, passive: true });
  }
  // Photos are marked non-draggable as they appear (the attribute some browsers go by).
  const lockImages = (root: ParentNode) => {
    if (inAdmin()) return;
    root.querySelectorAll?.("img").forEach((img) => img.setAttribute("draggable", "false"));
  };
  lockImages(document);

  const lockAll = (root: ParentNode) => {
    if (inAdmin()) return;
    root.querySelectorAll?.("video").forEach((v) => lockVideo(v as HTMLVideoElement));
  };
  lockAll(document);
  new MutationObserver((changes) => {
    for (const change of changes) {
      change.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (node instanceof HTMLVideoElement) { if (!inAdmin()) lockVideo(node); }
        else lockAll(node);
        if (node instanceof HTMLImageElement) { if (!inAdmin()) node.setAttribute("draggable", "false"); }
        else lockImages(node);
      });
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
}
