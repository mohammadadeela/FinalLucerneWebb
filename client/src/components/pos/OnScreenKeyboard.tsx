import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { ChevronDown, Delete } from "lucide-react";
import { isMobileOS } from "@/lib/device";
import { takesNumbers } from "@/lib/readyFields";
import { SCANNED, setNativeInputValue, type Field } from "@/lib/scanner";

/* The touch till's own keyboard: letters, or a number pad for a field that takes numbers. The till has it (pages/admin/POS.tsx),
   and so do the admin's other pages on a device where the till is used (components/layout/AdminLayout.tsx). */

const WANTED = "pos_osk_enabled";
/** Whether it was asked for on this device (the till's button "لوحة مفاتيح"); null when nobody chose. */
export function keyboardWanted(): boolean | null {
  try {
    const stored = localStorage.getItem(WANTED);
    return stored === null ? null : stored === "1";
  } catch {
    return null;
  }
}
export function wantKeyboard(on: boolean) {
  try {
    localStorage.setItem(WANTED, on ? "1" : "0");
  } catch {}
}

const OSK_NUMBER_ROW = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
const OSK_ROWS_EN = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
];
const OSK_ROWS_AR = [
  ["ض", "ص", "ث", "ق", "ف", "غ", "ع", "ه", "خ", "ح", "ج"],
  ["ش", "س", "ي", "ب", "ل", "ا", "ت", "ن", "م", "ك", "ة"],
  ["ء", "ظ", "ط", "ذ", "د", "ز", "ر", "و", "ى"],
];

/** The browser hides the cursor of a number's or an email's field, and drops a number that is still being typed ("12."):
    these are typed into the way real keys do it. */
const hidesCursor = (el: Field) => el.selectionStart === null;
/** Written in English letters whatever the page's language is: a name to sign in with, an email, a link. */
const inEnglish = (el: Field) => ["email", "url", "password"].includes(el.type) || el.autocomplete === "username" || el.dir === "ltr";

export function OnScreenKeyboard({
  targetEl,
  ar,
  solid = false,
  onClose,
  containerRef,
}: {
  targetEl: Field;
  ar: boolean;
  /** Over the till's products it is see-through; over a white page it isn't, so that its keys are seen. */
  solid?: boolean;
  onClose: () => void;
  containerRef: RefObject<HTMLDivElement>;
}) {
  const [layout, setLayout] = useState<"en" | "ar">(ar ? "ar" : "en");
  const [shift, setShift] = useState(false);
  const english = inEnglish(targetEl);
  useEffect(() => setLayout(ar && !english ? "ar" : "en"), [targetEl, ar, english]);

  const typeText = (text: string) => {
    const el = targetEl;
    if (hidesCursor(el)) {
      el.focus();
      document.execCommand("insertText", false, text);
      if (shift) setShift(false);
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + text + el.value.slice(end);
    setNativeInputValue(el, next);
    const pos = start + text.length;
    requestAnimationFrame(() => {
      try {
        el.setSelectionRange(pos, pos);
      } catch {}
    });
    if (shift) setShift(false);
  };

  const backspace = () => {
    const el = targetEl;
    if (hidesCursor(el)) {
      el.focus();
      document.execCommand("delete");
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    let next: string;
    let pos: number;
    if (start !== end) {
      next = el.value.slice(0, start) + el.value.slice(end);
      pos = start;
    } else if (start > 0) {
      next = el.value.slice(0, start - 1) + el.value.slice(start);
      pos = start - 1;
    } else {
      return;
    }
    setNativeInputValue(el, next);
    requestAnimationFrame(() => {
      try {
        el.setSelectionRange(pos, pos);
      } catch {}
    });
  };

  const pressEnter = () => {
    const el = targetEl;
    // Real KeyboardEvent so every existing onKeyDown={...Enter...} handler
    // (exchange search, etc.) fires exactly as if a physical Enter key had
    // been pressed.
    el.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }),
    );
    el.dispatchEvent(
      new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }),
    );
    // Less than the total was entered: the keyboard stays, to put it right.
    if (el.getAttribute("aria-invalid") === "true") return;
    if (el.tagName === "TEXTAREA") {
      typeText("\n");
    } else {
      // Enter means "done" for a single-line field — close the keyboard
      // instead of leaving it sitting open over the screen.
      onClose();
    }
  };

  const rows = layout === "ar" ? OSK_ROWS_AR : OSK_ROWS_EN;
  const glass = solid
    ? "bg-background border border-transparent shadow-[0_1px_2px_rgba(0,0,0,0.14)] active:bg-muted"
    : "bg-white/70 dark:bg-neutral-700/60 backdrop-blur-sm border border-white/60 dark:border-white/10 shadow-sm active:bg-white/90 dark:active:bg-neutral-700/90";
  const keyBtn = `h-12 min-w-0 flex-1 rounded-lg text-base font-medium flex items-center justify-center select-none ${glass}`;

  // Prevent every tap on the keyboard from stealing focus away from the
  // field being typed into — this is what keeps the cursor/selection alive.
  const holdFocus = (e: MouseEvent) => e.preventDefault();

  // A field that takes nothing but numbers gets a number pad, beside the invoice when it is one of its fields.
  if (takesNumbers(targetEl)) {
    const point = targetEl.inputMode === "decimal" || (targetEl.type === "number" && targetEl.inputMode !== "numeric");
    const key = "flex h-[3.75rem] items-center justify-center rounded-xl bg-background text-2xl font-bold shadow-[0_1px_2px_rgba(0,0,0,0.12)] select-none transition-[transform,background-color] duration-75 active:scale-95 active:bg-foreground active:text-background";
    const press = { type: "button" as const, tabIndex: -1, onMouseDown: holdFocus };
    const digit = (text: string) => <button key={text} {...press} onClick={() => typeText(text)} className={key} data-testid={`button-pad-${text === "." ? "point" : text}`}>{text}</button>;
    return (
      <div className={`fixed inset-x-0 bottom-3 z-[200] flex justify-center px-3 pointer-events-none sm:bottom-6 ${targetEl.closest('[data-testid="pos-cart-panel"]') ? "md:justify-end md:pe-[22.5rem] xl:pe-[27.5rem]" : targetEl.closest('[data-pad="end"]') ? "md:justify-end md:pe-[max(1.5rem,calc((100vw-55rem)/2))]" : targetEl.closest('[data-pad="start"]') ? "md:justify-start md:ps-[max(1.5rem,calc((100vw-55rem)/2))]" : targetEl.closest('[data-pad="beside"]') ? "md:justify-end md:pe-[max(0.75rem,calc(50vw-38rem))]" : ""}`}>
        <div ref={containerRef} data-osk onMouseDown={holdFocus} dir="ltr" className="pointer-events-auto w-full max-w-[21rem] rounded-3xl border border-border bg-muted p-2.5 shadow-[0_18px_50px_rgba(0,0,0,0.3)]" data-testid="onscreen-keyboard" data-kind="numbers">
          <div className="mb-1.5 flex justify-end">
            <button {...press} onClick={onClose} dir={ar ? "rtl" : "ltr"} className="flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground active:bg-background" data-testid="button-osk-close"><ChevronDown className="h-4 w-4" />{ar ? "إخفاء" : "Hide"}</button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {["1", "2", "3"].map(digit)}
            <button {...press} onClick={backspace} className={key} aria-label={ar ? "حذف رقم" : "Delete"} data-testid="button-osk-backspace"><Delete className="h-6 w-6" /></button>
            {["4", "5", "6"].map(digit)}
            <button {...press} onClick={() => setNativeInputValue(targetEl, "")} className={`${key} !text-base`} data-testid="button-pad-clear">{ar ? "مسح" : "Clear"}</button>
            {["7", "8", "9"].map(digit)}
            <button {...press} onClick={pressEnter} className={`${key} row-span-2 !h-auto !bg-foreground !text-lg !text-background active:opacity-80`} data-testid="button-osk-enter">{ar ? "إدخال" : "Enter"}</button>
            {digit("00")}
            {digit("0")}
            {point ? digit(".") : <span />}
          </div>
        </div>
      </div>
    );
  }

  return (
    // Outer layer only centers/positions the panel — it doesn't intercept
    // clicks itself, so tapping the cart/products peeking out around the
    // floating keyboard still works normally. For a field of the invoice (discount, cash received)
    // it stands over the products, so the field, the total and the pay buttons stay in sight.
    <div
      className={`fixed inset-x-0 bottom-3 z-[200] flex justify-center px-2 pointer-events-none sm:bottom-6 ${
        targetEl.closest('[data-testid="pos-cart-panel"]') ? "md:pe-[22rem] xl:pe-[27rem]" : ""
      }`}
    >
      <div
        ref={containerRef}
        data-osk
        onMouseDown={holdFocus}
        data-testid="onscreen-keyboard"
        className={`pointer-events-auto w-full max-w-xl rounded-2xl border px-2.5 pt-2 pb-2.5 ${solid ? "border-border bg-muted shadow-[0_18px_50px_rgba(0,0,0,0.3)]" : "border-white/40 dark:border-white/10 bg-white/25 dark:bg-neutral-900/35 backdrop-blur-xl shadow-[0_8px_32px_rgba(0,0,0,0.25)]"}`}
      >
        <div className="flex items-center justify-between mb-1 px-1">
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={holdFocus}
            onClick={() => setLayout((l) => (l === "ar" ? "en" : "ar"))}
            className={`text-xs font-semibold px-2.5 py-1 rounded-md ${glass}`}
            data-testid="button-osk-lang"
          >
            {layout === "ar" ? "EN" : "ع"}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={holdFocus}
            onClick={onClose}
            className={`flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-md text-muted-foreground ${glass}`}
            data-testid="button-osk-close"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            {ar ? "إخفاء" : "Hide"}
          </button>
        </div>

        {/* Numbers always stay Western digits (1 2 3…), never Arabic-Indic,
            regardless of which letter layout is active. */}
        <div className="flex gap-1 mb-1 justify-center" dir="ltr">
          {OSK_NUMBER_ROW.map((k) => (
            <button
              key={k}
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={() => typeText(k)}
              className={keyBtn}
            >
              {k}
            </button>
          ))}
        </div>

        <div dir="ltr">
          {rows.map((row, ri) => (
            <div key={ri} className="flex gap-1 mb-1 justify-center">
              {row.map((k) => {
                const label = layout === "en" && shift ? k.toUpperCase() : k;
                return (
                  <button
                    key={k}
                    type="button"
                    tabIndex={-1}
                    onMouseDown={holdFocus}
                    onClick={() => typeText(label)}
                    className={keyBtn}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}

          <div className="flex gap-1 mb-1 justify-center">
            {[".", ",", "-", "@"].map((sym) => (
              <button
                key={sym}
                type="button"
                tabIndex={-1}
                onMouseDown={holdFocus}
                onClick={() => typeText(sym)}
                className={keyBtn}
              >
                {sym}
              </button>
            ))}
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={backspace}
              className={keyBtn}
              data-testid="button-osk-backspace"
            >
              <Delete className="w-4 h-4" />
            </button>
          </div>

          <div className="flex gap-1">
            {layout === "en" && (
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={holdFocus}
                onClick={() => setShift((s) => !s)}
                className={`${keyBtn} !flex-[1.4] ${shift ? "!bg-foreground/90 !text-background" : ""}`}
                data-testid="button-osk-shift"
              >
                ⇧
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={() => typeText("/")}
              className={`${keyBtn} !flex-[1.4]`}
              data-testid="button-osk-slash"
            >
              /
            </button>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={() => typeText(" ")}
              className={`${keyBtn} !flex-[4]`}
              data-testid="button-osk-space"
            >
              {ar ? "مسافة" : "space"}
            </button>
            {/* Bigger, taller, solid Enter key — the primary "done" action,
                so it should stand out clearly from the rest of the keys. */}
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={pressEnter}
              className="!h-14 flex-[2.4] rounded-lg bg-foreground text-background text-base font-bold shadow-md active:opacity-80 flex items-center justify-center select-none"
              data-testid="button-osk-enter"
            >
              {ar ? "إدخال" : "Enter"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const NOT_TYPED_IN = ["button", "checkbox", "radio", "range", "color", "file", "submit", "reset", "hidden", "date", "month", "week", "time", "datetime-local"];
const isEditable = (el: unknown): el is Field =>
  (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TYPED_IN.includes(el.type))) && !el.readOnly && !el.disabled;

/**
 * The field the keyboard types into: it comes with the field that gets the cursor, and goes when anything else is pressed.
 *
 * A field with `data-ready` is given the cursor by the page itself, so that the scanner can be used at once: its keyboard
 * comes when it is pressed. With `byPress` every field is such a one, and with `touchOnly` a mouse brings no keyboard.
 */
export function useOnScreenKeyboard(on: boolean, { byPress = false, touchOnly = false }: { byPress?: boolean; touchOnly?: boolean } = {}) {
  const [target, setTarget] = useState<Field | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!on) {
      setTarget(null);
      return;
    }
    const isReady = (el: Field) => byPress || el.dataset.ready !== undefined;

    // A press closes the keyboard when it is over, not when it starts: a window that was lifted above
    // the keyboard comes down as it goes, and a button that moves away under the finger is never
    // clicked (every button in the returns and exchange windows needed two presses).
    let pressing = false;
    let openedByPress = false;
    let mouse = false;
    let pressTimer: number | undefined;
    const pressDone = () => {
      window.clearTimeout(pressTimer);
      if (pressing && !openedByPress) setTarget(null);
      pressing = false;
      openedByPress = false;
    };

    const open = (t: Field) => {
      openedByPress = pressing;
      setTarget(t);
      if (byPress) return; // the page makes room for it first (TillKeyboard)
      // Let the keyboard finish rendering first, then bring the field
      // (and whatever modal/section it's in — exchange, return, etc.)
      // up above it instead of leaving it hidden behind the keyboard.
      requestAnimationFrame(() => {
        setTimeout(() => {
          t.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 80);
      });
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (!isEditable(t)) return;
      if (!isReady(t)) open(t);
      else if (!byPress) setTarget(null);
      // From one field to the next (Enter in a list of quantities) it follows; the end of a press decides for itself.
      else if (!pressing) setTarget((was) => was && t);
    };
    const onFocusOut = () => {
      // Give focus a tick to land on whatever's next — another field
      // keeps the keyboard open, nothing editable closes it. Keyboard
      // buttons never actually take focus (tabIndex=-1 + preventDefault
      // on mousedown), so this never fires just from tapping a key.
      setTimeout(() => {
        if (!pressing && !isEditable(document.activeElement)) setTarget(null);
      }, 0);
    };
    // Belt-and-braces: clicking anything that isn't a text field and isn't
    // the keyboard itself (product cards, buttons, empty space — none of
    // which necessarily steal DOM focus the way a real field does) closes
    // the keyboard as soon as the click is made, so it never lingers over the screen.
    const onPointerDown = (e: PointerEvent) => {
      mouse = e.pointerType === "mouse";
      if (panel.current?.contains(e.target as Node) || isEditable(e.target)) return;
      window.clearTimeout(pressTimer);
      pressing = true;
      openedByPress = false;
    };
    // The click comes after the finger lifts (on a touch screen a moment after); a press that ends in
    // no click at all (a scroll) is over a moment later.
    const onPointerEnd = () => {
      if (pressing) pressTimer = window.setTimeout(pressDone, 350);
    };
    const onClick = (e: globalThis.MouseEvent) => {
      if (isEditable(e.target) && isReady(e.target) && !(touchOnly && mouse)) open(e.target);
      if (pressing) setTimeout(pressDone, 0);
    };
    // On the admin's pages what a scan found is under the keyboard. (The till's windows see to it themselves.)
    const onScanned = () => byPress && setTarget(null);

    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", onPointerEnd, true);
    document.addEventListener("pointercancel", onPointerEnd, true);
    document.addEventListener("click", onClick, true);
    window.addEventListener(SCANNED, onScanned);
    return () => {
      window.clearTimeout(pressTimer);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", onPointerEnd, true);
      document.removeEventListener("pointercancel", onPointerEnd, true);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(SCANNED, onScanned);
    };
  }, [on, byPress, touchOnly]);

  const close = () => {
    target?.blur();
    setTarget(null);
  };
  return { target, close, panel };
}

/** The same keyboard on the admin's other pages: in the till app, and in a browser on a device where the till has it. It
    comes when a field is pressed (in a browser: by a finger), and the page and its windows make room for it (index.css). */
export function TillKeyboard({ ar }: { ar: boolean }) {
  const inApp = !!(window as any).electronPOS;
  const [on] = useState(() => !isMobileOS() && (keyboardWanted() ?? inApp));
  const { target, close, panel } = useOnScreenKeyboard(on, { byPress: true, touchOnly: !inApp });

  useEffect(() => {
    if (!target) return;
    const page = document.documentElement;
    const top = panel.current?.getBoundingClientRect().top ?? window.innerHeight;
    page.style.setProperty("--keyboard", `${Math.ceil(window.innerHeight - top)}px`);
    page.dataset.keyboard = "";
    const under = target.getBoundingClientRect().bottom + 24 - top;
    // (A small window hangs from the button that opened it, and moves with the page.)
    if (!target.closest("[data-radix-popper-content-wrapper]")) target.scrollIntoView({ behavior: "smooth", block: "center" });
    else if (under > 0) window.scrollBy({ top: under, behavior: "smooth" });
    return () => {
      delete page.dataset.keyboard;
      page.style.removeProperty("--keyboard");
    };
  }, [target, panel]);

  return target ? <OnScreenKeyboard targetEl={target} ar={ar} solid containerRef={panel} onClose={close} /> : null;
}
