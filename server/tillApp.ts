import type { Request } from "express";
import { longerThanASheet } from "@shared/tillPaper";

/* The till app (pos-electron) is recognised by its user agent: Electron puts the app's name ("lucerne-pos",
   "LucernePOS") and "Electron/<version>" in it. */
export function isTillRequest(req: Request): boolean {
  const ua = String(req.get("user-agent") || "");
  return /\bElectron\/\d/.test(ua) && /\blucerne-?pos\b/i.test(ua);
}

/** An order's paper as the till app that asks for it needs it: one from before 1.0.6 doesn't know its printer's sheets. It
    ends with whom the order goes to, so it stays within the shortest of them. (The till's page does this for its own papers,
    but a till may stay open for days on the page it had before the last update.) */
export function paperFor(req: Request, paper: string): string {
  const app = /\blucerne-?pos\/(\d+)\.(\d+)\.(\d+)/i.exec(String(req.get("user-agent") || ""));
  if (!app) return paper;
  const [major, minor, patch] = app.slice(1).map(Number);
  return major * 1e6 + minor * 1e3 + patch < 1_000_006 ? longerThanASheet(paper, 200) : paper;
}
