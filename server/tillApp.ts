import type { Request } from "express";
import { longerThanASheet } from "@shared/tillPaper";

/* The till app (pos-electron) is recognised by its user agent: Electron puts the app's name ("lucerne-pos",
   "LucernePOS") and "Electron/<version>" in it. */
export function isTillRequest(req: Request): boolean {
  const ua = String(req.get("user-agent") || "");
  return /\bElectron\/\d/.test(ua) && /\blucerne-?pos\b/i.test(ua);
}

/* What goes past the end of the sheet is lost, and the shortest sheet is 210 mm. An order's paper ends with whom it goes to,
   so one of many pieces is drawn smaller. (Every size on it by itself: with zoom the app would measure it longer than it is.) */
const ON_ONE_SHEET = `<script>{
const k = 200 / (document.querySelector(".who").getBoundingClientRect().bottom / 96 * 25.4);
if (k < 1) {
  const smaller = (css) => css.replace(/([\\d.]+)(px|mm)/g, (_, size, unit) => size * k + unit);
  const sheet = document.querySelector("style");
  sheet.textContent = smaller(sheet.textContent);
  for (const e of document.querySelectorAll("[style]")) e.style.cssText = smaller(e.style.cssText);
  document.body.style.maxWidth = "none";
}
}</script></body>`;

/** An order's paper as the till app that asks for it needs it: one from before 1.0.6 doesn't know its printer's sheets.
    (The till's page makes papers longer too, but a till may stay open for days on the page it had before the last update.) */
export function paperFor(req: Request, paper: string): string {
  const app = /\blucerne-?pos\/(\d+)\.(\d+)\.(\d+)/i.exec(String(req.get("user-agent") || ""));
  if (!app) return paper;
  const [major, minor, patch] = app.slice(1).map(Number);
  return major * 1e6 + minor * 1e3 + patch < 1_000_006 ? longerThanASheet(paper).replace("</body>", ON_ONE_SHEET) : paper;
}
