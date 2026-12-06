/**
 * GET /api/site-settings is read by every visitor (the shop needs its texts, colours, shipping
 * zones and switches), but the same table also holds values that belong to the shop's staff:
 * the address of the shop's own AI server, which POS orders were moved, anything named like a
 * password or a key. Those are only sent to a signed-in admin or employee.
 *
 * A name is private when it is on the list below or looks like a secret. New settings are
 * public unless they match, so a setting the shop page does not need should be given a name
 * that starts with one of the private prefixes (admin_, staff_, internal_, pos_, ollama_ ...).
 */

const PRIVATE_PREFIX = /^(ollama|pos|admin|staff|employee|internal|private|backup|cost|supplier|smtp)_/i;
const SECRET_WORD = /(^|_)(secret|token|password|passwd|pwd|api_?key|apikey|private_?key|credential|credentials|webhook|auth)(_|$)/i;

export function isPublicSettingKey(key: string): boolean {
  const k = String(key || "");
  if (!k) return false;
  if (PRIVATE_PREFIX.test(k)) return false;
  if (SECRET_WORD.test(k)) return false;
  return true;
}

/** What a visitor may see of the settings table; staff get everything. */
export function settingsFor(rows: Array<{ key: string; value: string }>, isStaff: boolean): Record<string, string> {
  const map: Record<string, string> = {};
  for (const row of rows) if (isStaff || isPublicSettingKey(row.key)) map[row.key] = row.value;
  return map;
}

export const isStaffRole = (role: unknown) => role === "admin" || role === "employee";
