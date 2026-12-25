/** A phone or a tablet: it brings its own keyboard, its own full-screen gestures and a camera. */
export function isMobileOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** A phone alone (not a tablet standing on the counter with a printer beside it). */
export function isPhone(): boolean {
  return isMobileOS() && Math.min(window.screen.width, window.screen.height) < 600;
}
