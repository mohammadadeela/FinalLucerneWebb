import { useEffect } from "react";
import { SCANNED, setNativeInputValue, useScanned, type Field } from "@/lib/scanner";

/* Every field of the admin's pages and the till that takes a number or a code is ready the moment it is pressed, and so is
   every search of the till: what was in it is taken (selected), so what is typed or scanned next stands in its place.
   (The searches of the other pages keep what is in them.) */

const isField = (el: unknown): el is Field => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;

/** Money, a quantity, a phone number, an invoice's number: no letters go in these. */
export const takesNumbers = (el: Field) => ["number", "tel"].includes(el.type) || ["decimal", "numeric", "tel"].includes(el.inputMode);
const isPhone = (el: Field) => el.type === "tel" || el.inputMode === "tel";
/** A field of the till that looks for something: the "search" key of a phone's keyboard marks it. */
const isSearch = (el: Field) => el.enterKeyHint === "search" && window.location.pathname.startsWith("/admin/pos");
/** A phone number is put right more often than it is written again, so it is left as it is. */
const startsAgain = (el: Field) => !el.readOnly && !el.disabled && (isSearch(el) || el.dataset.barcode !== undefined || (takesNumbers(el) && !isPhone(el)));

/** On every admin page (components/layout/AdminLayout.tsx). */
export function useReadyFields() {
  useEffect(() => {
    // The field that has the cursor, once something was typed or pressed in it: a press then puts the cursor where the
    // finger is, to change one digit. Until then (the page gave it the cursor, or this press did) it starts again.
    let begun: Field | null = null;
    const again = () => {
      begun = null;
    };
    const onType = (e: Event) => {
      if (isField(e.target) && e.target === document.activeElement) begun = e.target;
    };
    const onClick = () => {
      const field = document.activeElement;
      if (!isField(field) || field === begun) return;
      begun = field;
      if (startsAgain(field) && !window.getSelection()?.toString()) field.select();
    };
    // Enter ends a code or a name: the next one stands in its place, from a scanner of any speed. (Where the page took the
    // cursor out of the field, for what was found, it stays out: selecting would bring it back, and the keyboard with it.)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !isField(e.target)) return;
      again();
      if (isSearch(e.target) && e.target === document.activeElement) e.target.select();
    };
    document.addEventListener("focusin", again);
    window.addEventListener(SCANNED, again);
    document.addEventListener("input", onType);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("focusin", again);
      window.removeEventListener(SCANNED, again);
      document.removeEventListener("input", onType);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  /* A scan that no page asked for: into the search the cursor is in, in place of what was there. It never lands in a
     price or a quantity, and its Enter never presses the button that was pressed last. */
  useScanned(
    (code, field) => {
      if (!field || !isSearch(field)) return;
      setNativeInputValue(field, code.trim());
      field.select();
    },
    { last: true, takes: (f) => !f || isSearch(f) || (takesNumbers(f) && !isPhone(f) && f.dataset.barcode === undefined) },
  );
}
