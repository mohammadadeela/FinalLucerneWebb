/* Is this page running inside the till app (pos-electron)? The same user-agent marks as the server (server/tillApp.ts). */
export function isTillApp(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /\bElectron\/\d/.test(ua) && /\blucerne-?pos\b/i.test(ua);
}
