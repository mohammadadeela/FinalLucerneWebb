/* Phone numbers are typed and pasted in many shapes: "0597 378 587", "597378587", "+970597378587",
   "00972597378587", "٠٥٩٧٣٧٨٥٨٧", "59-737-8587". These helpers reduce any of them to the same local digits, so
   search and matching don't care about the country code, the leading zero, what is between the digits or the digits used. */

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

/** Marks that are not seen, and come along when something is copied from a contact, a chat or a page. */
const UNSEEN = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
export const withoutUnseen = (raw: unknown): string => String(raw ?? "").replace(UNSEEN, "");

/** Is it written as a number is: digits (any script), and between them spaces, dashes of any kind, dots, slashes, brackets or a +. */
export function isPhoneWriting(raw: unknown): boolean {
  const text = withoutUnseen(raw);
  return /[+\d٠-٩۰-۹]/.test(text) && /^[+\d٠-٩۰-۹\s().\/_\-\u2010-\u2015\u2212]+$/.test(text);
}

/** The digits as they are dialled here, 05…: without the country code, and with the zero that is left out after one ("59-737-8587"). */
export function dialledHere(raw: unknown): string {
  const digits = phoneDigits(raw), abroad = /^\D*\+/.test(String(raw ?? "")) || digits.startsWith("00"), bare = digits.replace(/^00/, "");
  if (/^97[02]\d/.test(bare) && (abroad || bare.length >= 12)) return `0${bare.slice(3).replace(/^0/, "")}`;
  return /^5\d{8}$/.test(digits) ? `0${digits}` : digits;
}

/**
 * What a phone field holds, from what was typed or pasted in it: only the digits, as they are dialled here
 * ("+972 59-737-8587" and "59-737-8587" are 0597378587). Another country's number keeps its code and its +.
 */
export function typedPhone(raw: string): string {
  const digits = phoneDigits(raw), abroad = /^\D*\+/.test(raw) || digits.startsWith("00"), bare = digits.replace(/^00/, "");
  if (abroad && !/^97[02]\d/.test(bare)) return `+${bare}`.slice(0, 16);
  // (Its code without the +: it is one only when the whole number is there.)
  if (!abroad && /^97[02]/.test(digits) && digits.length < 12) return digits;
  const here = dialledHere(raw);
  return (here.startsWith("5") ? `0${here}` : here).slice(0, 10);
}

/** Two numbers belong to the same person. */
export function samePhone(a: unknown, b: unknown): boolean {
  const ka = phoneKey(a);
  return ka.length >= 8 && ka === phoneKey(b);
}
