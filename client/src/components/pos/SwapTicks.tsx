import { ArrowLeftRight, Check, X } from "lucide-react";
import { pieceCount } from "@/lib/counted";

/* Several pieces of an invoice swapped at once: she ticks them on the invoice (a press anywhere on the
   piece), and one button under the list opens the swap for all of them. The invoice of a delivery and
   the exchange window have the same ones. */

/** The box beside a piece. */
export function SwapTick({ ticked, label, onChange, testId }: { ticked: boolean; label: string; onChange: () => void; testId: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={ticked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className="-m-2 flex shrink-0 items-center justify-center p-2"
      data-testid={testId}
    >
      <span className={`flex h-6 w-6 items-center justify-center rounded-md border-2 transition-colors ${ticked ? "border-blue-600 bg-blue-600 text-white" : "border-foreground/25 bg-background"}`}>
        {ticked && <Check className="h-4 w-4" strokeWidth={3} />}
      </span>
    </button>
  );
}

/** Over the list: what ticking is for, and all of them in one press. */
export function SwapTickAll({ all, ticked, ar, onChange }: { all: number[]; ticked: number[]; ar: boolean; onChange: (lines: number[]) => void }) {
  const every = all.length > 0 && all.every((i) => ticked.includes(i));
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-blue-50 py-1.5 pe-1.5 ps-3.5 dark:bg-blue-950/20" data-testid="swap-tick-all-bar">
      <p className="text-xs font-semibold leading-snug text-blue-900 dark:text-blue-100">{ar ? "حدد أكثر من قطعة وبدّلها دفعة واحدة" : "Tick several pieces to swap them at once"}</p>
      <button
        type="button"
        onClick={() => onChange(every ? [] : all)}
        className="h-9 shrink-0 rounded-lg bg-background px-3 text-xs font-bold text-blue-700 shadow-sm transition-colors hover:bg-blue-100 dark:text-blue-200 dark:hover:bg-blue-950"
        data-testid="button-swap-tick-all"
      >
        {every ? (ar ? "إلغاء التحديد" : "Clear") : ar ? "تحديد الكل" : "Select all"}
      </button>
    </div>
  );
}

/** Under the list, once something is ticked. */
export function SwapTicked({ count, ar, onSwap, onClear }: { count: number; ar: boolean; onSwap: () => void; onClear: () => void }) {
  return (
    <div className="flex w-full gap-2" data-testid="swap-ticked-bar">
      <button
        type="button"
        onClick={onSwap}
        className="flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-[15px] font-bold text-white transition-colors hover:bg-blue-700"
        data-testid="button-swap-ticked"
      >
        <ArrowLeftRight className="h-[18px] w-[18px] shrink-0" />
        <span className="truncate">{ar ? (count === 1 ? "تبديل القطعة" : `تبديل ${pieceCount(count, true, true)} معًا`) : count === 1 ? "Swap this piece" : `Swap ${pieceCount(count, false)} together`}</span>
      </button>
      <button
        type="button"
        onClick={onClear}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        aria-label={ar ? "إلغاء التحديد" : "Clear the ticks"}
        data-testid="button-swap-clear-ticks"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  );
}
