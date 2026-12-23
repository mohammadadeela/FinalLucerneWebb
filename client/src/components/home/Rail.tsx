import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { RowBar, useRowHint } from "@/components/ui/RowBar";
import { recallOnReturn, registerSnapshot } from "@/lib/navigationMemory";

/** Arrows drawn somewhere else (in the section's title) move the row with this. */
export type RailHandle = { move: (dir: "prev" | "next") => void };
export type RailEdges = { atStart: boolean; atEnd: boolean };

type RailSpot = { x: number; rtl: boolean };

/**
 * Horizontal, swipeable rail with snap points and arrow buttons.
 * Works in both LTR and RTL, hides its arrows when there is nothing to scroll,
 * and bleeds to the screen edge on phones so the next card peeks in.
 */
export function Rail({
  children,
  className = "",
  scrollClassName = "",
  ariaLabel,
  testId,
  handle,
  onEdges,
}: {
  children: ReactNode;
  className?: string;
  scrollClassName?: string;
  ariaLabel?: string;
  testId?: string;
  handle?: Ref<RailHandle>;
  onEdges?: (edges: RailEdges) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(true);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const pos = Math.abs(el.scrollLeft);
    setAtStart(pos <= 4);
    setAtEnd(pos >= max - 4);
  }, []);

  useEffect(() => {
    measure();
    const el = ref.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  // Rows fill in after their products load — re-check the arrows whenever the content changes.
  useEffect(() => {
    measure();
  });

  // Back from a product: the row is where she left it, not at its first card.
  const returnSpot = useRef<RailSpot | undefined>(testId ? recallOnReturn<RailSpot>(`rail:${testId}`, 15000) : undefined);
  useLayoutEffect(() => {
    const want = returnSpot.current;
    const el = ref.current;
    if (!want || !el) return;
    if ((window.getComputedStyle(el).direction === "rtl") !== want.rtl) {
      returnSpot.current = undefined; // the language changed meanwhile
      return;
    }
    // Wait until the row's cards are there (they can arrive a moment later).
    if (el.scrollWidth - el.clientWidth < Math.abs(want.x) - 4) return;
    el.scrollLeft = want.x;
    returnSpot.current = undefined;
    measure();
  });
  useEffect(() => {
    if (!testId) return;
    return registerSnapshot(`rail:${testId}`, () => {
      const el = ref.current;
      if (!el || Math.abs(el.scrollLeft) < 4) return undefined;
      return { x: Math.round(el.scrollLeft), rtl: window.getComputedStyle(el).direction === "rtl" } satisfies RailSpot;
    });
  }, [testId]);

  // Arrow clicks run their own short eased scroll (about a third of a second) instead of the
  // browser's "smooth" scroll, which waits a beat before moving and felt laggy on long rows.
  const anim = useRef(0);
  const scrollByDir = (dir: "prev" | "next") => {
    const el = ref.current;
    if (!el) return;
    const rtl = window.getComputedStyle(el).direction === "rtl";
    const sign = rtl ? -1 : 1;
    const first = el.firstElementChild as HTMLElement | null;
    const gap = parseFloat(window.getComputedStyle(el).columnGap || "0") || 0;
    const step = first ? first.offsetWidth + gap : 240;
    // Move by whole cards so the row always lands cleanly.
    const amount = Math.max(1, Math.floor((el.clientWidth + gap) / step) - (el.clientWidth < 640 ? 0 : 1)) * step;
    const from = el.scrollLeft;
    const delta = (dir === "next" ? 1 : -1) * sign * amount;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    cancelAnimationFrame(anim.current);
    el.style.scrollSnapType = "none";
    if (reduce) {
      el.scrollLeft = from + delta;
      el.style.scrollSnapType = "";
      return;
    }
    const t0 = performance.now();
    const D = 340;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / D);
      el.scrollLeft = from + delta * (1 - Math.pow(1 - k, 3));
      if (k < 1) anim.current = requestAnimationFrame(tick);
      else el.style.scrollSnapType = "";
    };
    anim.current = requestAnimationFrame(tick);
  };

  useImperativeHandle(handle, () => ({ move: scrollByDir }));
  useEffect(() => {
    onEdges?.({ atStart, atEnd });
  }, [atStart, atEnd, onEdges]);
  useRowHint(ref);

  const arrow =
    "hidden sm:flex absolute top-[38%] z-50 h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-white text-foreground shadow-[0_8px_24px_-10px_rgba(74,24,43,0.45)] transition-all duration-200 hover:bg-blush hover:text-berry-deep";

  return (
    <div className={`relative isolate ${className}`}>
      {!handle && !atStart && (
        <button
          type="button"
          onClick={() => scrollByDir("prev")}
          className={`${arrow} -start-3 lg:-start-5`}
          aria-label="Previous"
          data-testid={testId ? `${testId}-prev` : undefined}
        >
          <ChevronLeft className="h-4 w-4 rtl:-scale-x-100" />
        </button>
      )}
      {!handle && !atEnd && (
        <button
          type="button"
          onClick={() => scrollByDir("next")}
          className={`${arrow} -end-3 lg:-end-5`}
          aria-label="Next"
          data-testid={testId ? `${testId}-next` : undefined}
        >
          <ChevronRight className="h-4 w-4 rtl:-scale-x-100" />
        </button>
      )}
      <div
        ref={ref}
        onScroll={measure}
        role="list"
        aria-label={ariaLabel}
        data-testid={testId}
        className={`scrollbar-hide flex snap-x snap-proximity overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 scroll-px-4 sm:scroll-px-0 ${scrollClassName}`}
      >
        {children}
      </div>
      <RowBar row={ref} />
    </div>
  );
}
