/* Phone numbers are typed in many shapes: "0597 378 587", "597378587", "+970597378587",
   "00972597378587", "٠٥٩٧٣٧٨٥٨٧". These helpers reduce any of them to the same local digits, so
   search and matching don't care about the country code, the leading zero or the digits used. */

const COUNTRY_CODES = ["970", "972"];

/** Western digits only (Arabic-Indic and Persian digits converted). */
export function phoneDigits(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "");
}

/** The number without "00", the country code or the leading zero: "597378587". */
export function localPhone(raw: unknown): string {
  let d = phoneDigits(raw);
  if (d.startsWith("00")) d = d.slice(2);
  for (const cc of COUNTRY_CODES) {
    if (d.startsWith(cc) && d.length > cc.length + 6) {
      d = d.slice(cc.length);
      break;
    }
  }
  while (d.startsWith("0")) d = d.slice(1);
  return d;
}

/** One key per person: the last 9 local digits (the same mobile with +970 or +972 is one person). */
export function phoneKey(raw: unknown): string {
  const d = localPhone(raw);
  return d.length > 9 ? d.slice(-9) : d;
}

/** Does a typed search match this phone? Works with or without the country code and the leading zero. */
export function phoneMatchesSearch(query: string, phone: unknown): boolean {
  const q = localPhone(query);
  if (q.length < 3) return false;
  const p = localPhone(phone);
  if (!p) return false;
  return p.includes(q) || phoneDigits(phone).includes(phoneDigits(query));
}

/** Two numbers belong to the same person. */
export function samePhone(a: unknown, b: unknown): boolean {
  const ka = phoneKey(a);
  return ka.length >= 8 && ka === phoneKey(b);
}
