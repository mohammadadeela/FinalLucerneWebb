import { createElement, useEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from "react";

/* What shows that a sideways row moves:
   - on a touch screen its cards give one small push and come back, the first time the row is
     in view with something more to see (useRowHint);
   - under it, a slim track whose thumb shows how much of the row is in view and where she is
     in it (RowBar). It shows nothing when everything already fits.
   Both read the row's own direction, so they are right in Arabic and in English. */

const overflow = (el: HTMLElement) => el.scrollWidth - el.clientWidth;

/** Runs `run` whenever the row's size or its cards change. */
function watchRow(el: HTMLElement, run: () => void): () => void {
  const size = typeof ResizeObserver !== "undefined" ? new ResizeObserver(run) : null;
  size?.observe(el);
  const cards = new MutationObserver(run);
  cards.observe(el, { childList: true });
  return () => {
    size?.disconnect();
    cards.disconnect();
  };
}

export function useRowHint(row: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = row.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (!window.matchMedia("(hover: none)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let inView = false;
    let done = false;
    let timer = 0;
    const push = () => {
      window.clearTimeout(timer);
      if (done || !inView || overflow(el) < 8) return;
      timer = window.setTimeout(() => {
        // She already moved it herself: nothing to show.
        done = true;
        if (Math.abs(el.scrollLeft) > 4) return;
        const by = window.getComputedStyle(el).direction === "rtl" ? 1 : -1;
        const frames = [0, -46, 0, -14, 0].map((x) => ({ transform: `translateX(${-x * by}px)` }));
        for (const card of Array.from(el.children).slice(0, 14)) {
          (card as HTMLElement).animate?.(frames, { duration: 1250, easing: "cubic-bezier(.4,0,.2,1)" });
        }
      }, 500);
    };
    const seen = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      push();
    }, { threshold: 0.5 });
    seen.observe(el);
    const stop = watchRow(el, push);
    return () => {
      window.clearTimeout(timer);
      seen.disconnect();
      stop();
    };
  }, [row]);
}

/** The thumb is moved straight on the screen, once a frame, never through React state, so it follows the finger. */
export function RowBar({ row, className = "" }: { row: RefObject<HTMLElement | null>; className?: string }) {
  const thumb = useRef<HTMLSpanElement>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const max = overflow(el);
      setShow(max > 8);
      const bar = thumb.current;
      if (!bar || max <= 8) return;
      const part = Math.min(1, el.clientWidth / el.scrollWidth);
      const spot = Math.min(1, Math.abs(el.scrollLeft) / max);
      const sign = window.getComputedStyle(el).direction === "rtl" ? -1 : 1;
      bar.style.width = `${part * 100}%`;
      bar.style.transform = `translate3d(${sign * ((spot * (1 - part)) / part) * 100}%, 0, 0)`;
    };
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    paint();
    el.addEventListener("scroll", ask, { passive: true });
    const stop = watchRow(el, ask);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("scroll", ask);
      stop();
    };
  }, [row, show]);

  if (!show) return null;
  return (
    <div className={`mx-auto mt-3 h-[3px] w-28 overflow-hidden rounded-full bg-foreground/10 sm:mt-4 sm:w-44 ${className}`} aria-hidden="true" data-testid="row-bar">
      <span ref={thumb} className="block h-full rounded-full bg-[#E8257D] will-change-transform" />
    </div>
  );
}

/** A plain sideways row (filters, small pictures) with the push, and with the track when `bar` is set. */
export function SwipeRow({ bar, children, ...rest }: HTMLAttributes<HTMLDivElement> & { bar?: string | boolean; children?: ReactNode; [data: `data-${string}`]: unknown }) {
  const row = useRef<HTMLDivElement>(null);
  useRowHint(row);
  return (
    <>
      {createElement("div", { ...rest, ref: row }, children)}
      {bar && <RowBar row={row} className={typeof bar === "string" ? bar : ""} />}
    </>
  );
}
