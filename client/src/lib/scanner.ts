import { useCallback, useEffect, useRef, type RefObject } from "react";
import { isMobileOS } from "@/lib/device";
import { normalizeArabicDigits } from "@/lib/digits";

/**
 * The barcode scanner. It is a keyboard that types very fast and ends with Enter: the few milliseconds between its
 * keys tell it apart from a person.
 *
 * One listener serves the whole page. The newest reader gets the code (a window before the till or the page under it),
 * and what the scanner typed into a field on its way is taken out again, so the field is ready for the next code.
 */

const SCAN_GAP_MS = 45; // the most between two keys of a scan
const MIN_SCAN_LENGTH = 3;
/** Heard on the window each time a scan has been read. */
export const SCANNED = "code-scanned";

export type Field = HTMLInputElement | HTMLTextAreaElement;
interface Reader {
  read: (code: string, field: Field | null) => void;
  /** Whether the scan is this reader's, by the field the cursor was in when it began. */
  takes: (field: Field | null) => boolean;
  /** The shortest code it reads. */
  shortest: (field: Field | null) => number;
}

/** Writes into a field as if it were typed, so the page's own state follows. */
export function setNativeInputValue(el: Field, value: string) {
  const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  // Dispatching a real "input" event is what makes React's onChange (and
  // therefore controlled state) pick up the programmatic change.
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const readers: Reader[] = [];
let typed = "";
let last = 0;
let field: Field | null = null;
let was = "";

function onKeyDown(e: KeyboardEvent) {
  // Shortcuts are left alone, and so is a key held down: it repeats as fast as a scanner types.
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) {
    typed = "";
    return;
  }
  const gap = e.timeStamp - last; // when the key was pressed, not when a busy page got to it
  last = e.timeStamp;
  if (e.key === "Enter") {
    const code = typed;
    typed = "";
    if (!code) return;
    const reader = [...readers].reverse().find((r) => r.takes(field));
    if (!reader || code.length < reader.shortest(field)) return;
    e.preventDefault();
    e.stopPropagation();
    if (field?.isConnected) {
      // A field that takes nothing but codes is emptied; any other gets back what stood in it before the scan.
      const left = field.dataset.codes === undefined ? was : "";
      if (field.value !== left) setNativeInputValue(field, left);
    }
    reader.read(code, field);
    // The till's keyboard makes way for what was found (components/pos/OnScreenKeyboard.tsx).
    window.dispatchEvent(new Event(SCANNED));
    return;
  }
  if (e.key.length !== 1) return;
  if (gap <= SCAN_GAP_MS && typed) {
    typed += e.key;
    return;
  }
  typed = e.key;
  const active = document.activeElement;
  field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active : null;
  was = field?.value ?? "";
}

/** Reads the scanner's codes for as long as the component is on the page (and `on`), before the readers opened earlier.
    One that is `last` gets only what nobody else takes. */
export function useScanned(
  read: Reader["read"],
  { on = true, last: atLast = false, takes = () => true, shortest = () => MIN_SCAN_LENGTH }: { on?: boolean; last?: boolean; takes?: Reader["takes"]; shortest?: Reader["shortest"] } = {},
) {
  // The listener asks for the newest of these: put on again at every change of the page, it would lose a scan that
  // comes in at that very moment.
  const latest = useRef<Reader>({ read, takes, shortest });
  latest.current = { read, takes, shortest };
  useEffect(() => {
    if (!on) return;
    const reader: Reader = {
      read: (code, f) => latest.current.read(code, f),
      takes: (f) => latest.current.takes(f),
      shortest: (f) => latest.current.shortest(f),
    };
    if (atLast) readers.unshift(reader);
    else readers.push(reader);
    if (readers.length === 1) window.addEventListener("keydown", onKeyDown, true);
    return () => {
      readers.splice(readers.indexOf(reader), 1);
      if (readers.length === 0) window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [on, atLast]);
}

/** Another window stands over the one this field is in. */
const covered = (el: Element) => {
  const open = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
  const top = open[open.length - 1];
  return !!top && !top.contains(el);
};

/** A barcode or a number, not a name. */
export const isCode = (text: string) => /^[\d\s#-]*\d[\d\s#-]*$/.test(normalizeArabicDigits(text));

/**
 * A search that finds by barcode: a scan goes into it without a press on it first, in place of what was there. The scan
 * is left alone while another field has the cursor or another window is open.
 *
 * What comes back is called when something is chosen from what the search found. A code has done its work then: it goes,
 * and the search is empty for the next one. A name stays, with what it found.
 */
export function useScannedSearch(input: RefObject<HTMLInputElement>, search: (code: string) => void): () => void {
  const scanned = useRef("");
  const latest = useRef(search);
  latest.current = search;
  useScanned(
    (code) => {
      scanned.current = code.trim();
      latest.current(scanned.current);
      const box = input.current;
      box?.focus();
      // What is typed after it stands in its place, as the next scan does.
      requestAnimationFrame(() => box?.select());
    },
    { takes: (f) => !!input.current && (f === input.current || !f) && !covered(input.current) },
  );
  return useCallback(() => {
    const box = input.current, text = box?.value.trim();
    if (!box || !text || (text !== scanned.current && !isCode(text))) return;
    scanned.current = "";
    latest.current("");
    // Ready for a number typed on real keys too. (A phone would open its keyboard over what was chosen.)
    if (!isMobileOS() && !covered(box)) box.focus({ preventScroll: true });
  }, [input]);
}
