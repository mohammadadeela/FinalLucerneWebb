// The sheet a paper of the till is printed on (pos-electron/sheets.js): it starts at the top of it and nothing is cut.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { paperFor } from "../server/tillApp";
import { longerThanASheet } from "../shared/tillPaper";
const { pageLength } = createRequire(import.meta.url)("../pos-electron/sheets.js") as { pageLength: (sheets: Sheet[] | null, content: number, roomy: number) => number };

type Sheet = { asked: number; length: number; width: number };
const LENGTHS = [60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 400, 500, 700, 1000, 1500, 2200, 3200];
const driver = (gives: (asked: number) => number): Sheet[] => LENGTHS.map((asked) => ({ asked, length: gives(asked), width: 72 }));
/** What a paper of this many millimetres is asked for with, as the till's app does it. */
const page = (sheets: Sheet[] | null, mm: number) => pageLength(sheets, mm * 1.1 + 5, mm * 1.15 + 25);
/** The blank at the top: the page is put in the middle of a sheet that is longer than it. */
const blank = (sheet: number, asked: number) => Math.max(0, (sheet - asked) / 2);

const PAPERS = { "an order of one piece": 89, "an order of three": 184, "the cash count": 150, "an invoice of one piece": 136, "an invoice of nine": 199, "an invoice of twenty": 358 };

for (const sheet of [297, 210, 279.4, 3276]) {
  const only = driver(() => sheet);
  for (const [name, mm] of Object.entries(PAPERS)) {
    const asked = page(only, mm);
    assert.ok(blank(sheet, asked) < 0.5, `${name} on a sheet of ${sheet}: it starts ${blank(sheet, asked)} mm down`);
    // A page is laid out as long as it is asked for: what goes past the sheet would be lost.
    assert.ok(asked <= sheet + 0.5 || mm * 1.1 + 5 <= sheet, `${name} on a sheet of ${sheet}: its end is cut`);
  }
}

// A printer that takes any length gets what is on the paper and some more; one that takes any up to a metre, the same.
for (const any of [driver((asked) => asked), driver((asked) => (asked <= 1000 ? asked - 0.1 : 279.4))])
  for (const mm of Object.values(PAPERS)) assert.equal(page(any, mm), mm * 1.15 + 25);
// Not Windows: the same.
assert.equal(page([], 89), 89 * 1.15 + 25);

// Sheets of several lengths: the shortest that holds it.
const several = driver((asked) => [120, 210, 297].find((length) => length >= asked - 1) ?? 297);
assert.ok(page(several, 89) >= 120 && page(several, 89) < 150);
assert.ok(page(several, 150) >= 210 && page(several, 150) < 240);
assert.equal(page(several, 358), 297);

// Windows didn't say: longer than the usual sheet, so it starts at its top all the same.
assert.ok(page(null, 89) > 297);
assert.equal(page(null, 358), 358 * 1.15 + 25);

// A till app from before 1.0.6 gets its papers longer than the sheet; a newer one, and any browser, as they are.
const asked = (app: string) => paperFor({ get: () => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ${app} Safari/537.36` } as any, "<html><head></head><body></body></html>");
for (const app of ["lucerne-pos/1.0.3 Chrome/122.0.6261.156 Electron/29.4.6", "lucerne-pos/1.0.5 Chrome/122.0.6261.156 Electron/29.4.6"]) assert.ok(asked(app).includes("min-height:250mm") && asked(app).includes("k=200/"), app);
for (const app of ["lucerne-pos/1.0.6 Chrome/122.0.6261.156 Electron/29.4.6", "lucerne-pos/1.1.0 Electron/30.0.0", "Chrome/131.0.0.0"]) assert.equal(asked(app), "<html><head></head><body></body></html>", app);

// The till's page hands on what the server has already made longer as it is.
const once = longerThanASheet("<html><head></head><body></body></html>", 200);
assert.equal(longerThanASheet(once), once);

console.log("the till's sheets: ok");
