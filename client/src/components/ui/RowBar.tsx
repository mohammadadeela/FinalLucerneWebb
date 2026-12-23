import { useEffect, useRef, useState, type RefObject } from "react";

/* Under a sideways row: a slim track whose thumb shows how much of the row is in view and where
   she is in it. It shows nothing when everything already fits, and reads the row's own direction. */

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
    <div className={`mx-auto mt-3 h-[3px] w-28 overflow-hidden rounded-full bg-foreground/10 ${className}`} aria-hidden="true" data-testid="row-bar">
      <span ref={thumb} className="block h-full rounded-full bg-[#E8257D] will-change-transform" />
    </div>
  );
}
