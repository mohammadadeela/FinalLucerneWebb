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
 *   - a screenshot shield: the page is covered the moment a screenshot key is pressed
 *     (Print Screen, Win+Shift+S for the Snipping Tool, Cmd+Shift+3/4/5 on a Mac) and
 *     whenever the shopper leaves the page for another window (how the Snipping Tool app
 *     and other capture programs are opened), and nothing prints.
 *
 * A screenshot is taken by the phone or computer itself, not by the browser, so no
 * website can switch it off completely (an iPhone or Android screenshot gives the page no
 * signal at all). Whatever is captured still carries the burned-in watermark.
 */

/* ───────────────────────────── Screenshot shield ───────────────────────────── */

// The shield itself is drawn by <ScreenShield /> and is always in the page, hidden. It is
// shown by a class on <html>, which takes effect at once — a screenshot key leaves no
// time for React to render anything.
const SHIELD_CLASS = "lb-shield";
const SHIELD_HELD_CLASS = "lb-shield-held";
let shieldHeld = false;

function showShield(hold: boolean) {
  if (inAdmin()) return;
  const root = document.documentElement;
  root.classList.add(SHIELD_CLASS);
  if (hold) {
    // Stays until the shopper presses "continue": a Mac area screenshot is drawn after the keys are let go.
    shieldHeld = true;
    root.classList.add(SHIELD_HELD_CLASS);
  }
}

/** Hides the shield. `force` is the shopper pressing "continue"; without it a held shield stays. */
export function hideShield(force = false) {
  if (shieldHeld && !force) return;
  shieldHeld = false;
  document.documentElement.classList.remove(SHIELD_CLASS, SHIELD_HELD_CLASS);
}

function watchScreenshots() {
  const onKey = (e: KeyboardEvent) => {
    if (inAdmin()) return;
    const key = (e.key || "").toLowerCase();
    const mod = e.ctrlKey || e.metaKey;

    // Print Screen (Windows / Linux). The picture is already on the clipboard by the time
    // the browser hears about it, so the clipboard is overwritten as well.
    if (key === "printscreen" || e.code === "PrintScreen") {
      showShield(true);
      try { void navigator.clipboard?.writeText(" ").catch(() => {}); } catch { /* not allowed */ }
      return;
    }

    // Win+Shift(+S): Snipping Tool.  Cmd+Shift(+3/4/5): Mac screenshot. The system keeps
    // the last key for itself, so the shield goes up as soon as the two modifiers meet.
    // (Cmd+Ctrl+Shift+3/4, the Mac "to clipboard" variant, is covered by the same test.)
    if (e.metaKey && e.shiftKey && e.type === "keydown") { showShield(true); return; }

    if (e.type !== "keydown") return;

    // While the shield is held, Enter or Escape is the same as pressing "continue".
    if (shieldHeld && (key === "escape" || key === "enter")) { hideShield(true); return; }

    // Save page, print, view source.
    if (mod && !e.altKey && (key === "s" || key === "p" || key === "u")) {
      e.preventDefault();
      e.stopPropagation();
      if (key === "p") showShield(true);
      return;
    }
    // Mac: Cmd+Option+U (view source).
    if (e.metaKey && e.altKey && key === "u") { e.preventDefault(); e.stopPropagation(); }
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);

  // Leaving the page for another window or program (Snipping Tool, a capture program, the
  // phone's app switcher, which keeps a picture of the page): cover it, uncover on return.
  const cover = () => {
    // Focus moving into a frame inside the page (payment, sign-in) is not leaving it.
    if (document.activeElement instanceof HTMLIFrameElement) return;
    showShield(false);
  };
  window.addEventListener("blur", cover);
  window.addEventListener("focus", () => hideShield());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") showShield(false);
    else hideShield();
  });
  window.addEventListener("pageshow", () => hideShield());
  // A phone does not always say when the shopper is back: her first touch says it.
  document.addEventListener("touchstart", () => hideShield(), { capture: true, passive: true });

  // Printing (also "Save as PDF"): the shield is all that prints — see index.css.
  window.addEventListener("beforeprint", () => showShield(true));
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
  watchScreenshots();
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
