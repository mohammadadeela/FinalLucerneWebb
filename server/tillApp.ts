import type { Request } from "express";

/* The till app (pos-electron) is recognised by its user agent: Electron puts the app's name ("lucerne-pos",
   "LucernePOS") and "Electron/<version>" in it. */
export function isTillRequest(req: Request): boolean {
  const ua = String(req.get("user-agent") || "");
  return /\bElectron\/\d/.test(ua) && /\blucerne-?pos\b/i.test(ua);
}
