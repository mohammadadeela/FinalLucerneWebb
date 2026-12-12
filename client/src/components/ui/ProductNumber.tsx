import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { BrandButterfly } from "@/components/ui/BrandButterfly";

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fall through to the older way */
  }
  try {
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    return ok;
  } catch {
    return false;
  }
}

/* The logo's butterfly, one crisp piece of artwork; its wings beat by squeezing towards the body
   line (the CSS in index.css, .pn-bf-*). */
function PerchedButterfly() {
  return (
    <span className="pn-bf" aria-hidden="true">
      <BrandButterfly className="pn-bf-art" />
    </span>
  );
}

type State = "idle" | "copied" | "leaving";

/** The tag swings like it is hanging by its eyelet; the first swing is the butterfly's weight. */
function swayFrames(dir: 1 | -1): Keyframe[] {
  const a = (deg: number) => ({ transform: `rotate(${(deg * dir).toFixed(2)}deg)` });
  return [
    { ...a(0), offset: 0 },
    { ...a(3.4), offset: 0.14 },
    { ...a(-2.6), offset: 0.36 },
    { ...a(1.6), offset: 0.56 },
    { ...a(-0.8), offset: 0.76 },
    { ...a(0), offset: 1 },
  ];
}

/**
 * The product's number, drawn as the little hang tag that hangs on a piece in the shop.
 * Pressing it copies the number (the shopper sends it to the shop on WhatsApp or Instagram to
 * ask about the piece), the Lucerne butterfly lands on the tag, the tag swings under its
 * weight and the label says it was copied. The tag never changes width, so nothing jumps.
 */
export function ProductNumber({ id, isAr, className }: { id: number; isAr: boolean; className?: string }) {
  const [state, setState] = useState<State>("idle");
  const [run, setRun] = useState(0);
  const timers = useRef<number[]>([]);
  const swayRef = useRef<HTMLSpanElement>(null);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  const copy = async () => {
    const ok = await copyText(String(id));
    if (!ok) return;
    try {
      navigator.vibrate?.(10);
    } catch {
      /* not every phone can */
    }
    clearTimers();
    setRun((n) => n + 1);
    setState("copied");
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!still) {
      swayRef.current?.animate(swayFrames(isAr ? -1 : 1), { duration: 1000, easing: "ease-out" });
    }
    timers.current.push(
      window.setTimeout(() => setState("leaving"), 2400),
      window.setTimeout(() => setState("idle"), 2900),
    );
  };

  const label = isAr ? "رقم المنتج" : "Product no.";
  const done = isAr ? "تم النسخ" : "Copied";

  return (
    <div className={`flex w-fit ${className ?? ""}`}>
      <button
        type="button"
        onClick={copy}
        className="pn"
        data-state={state}
        aria-label={isAr ? `رقم المنتج ${id} — اضغطي للنسخ` : `Product number ${id} — press to copy`}
        title={isAr ? "اضغطي لنسخ رقم المنتج" : "Press to copy the product number"}
        data-testid="button-copy-product-number"
      >
        <span ref={swayRef} className="pn-tag">
          <svg className="pn-head" viewBox="0 0 24 32" aria-hidden="true">
            <path d="M24 .5H15Q13 .5 11.59 1.91L1.91 11.59Q.5 13 .5 15V17Q.5 19 1.91 20.41L11.59 30.09Q13 31.5 15 31.5H24" />
          </svg>
          <span className="pn-eyelet" aria-hidden="true" />
          <span className="pn-body">
            <span className={`pn-label ${isAr ? "" : "pn-label-en"}`} aria-hidden="true">
              <span className="pn-label-rest">{label}</span>
              <span className="pn-label-done">{done}</span>
            </span>
            <span className="pn-num ltr-num" dir="ltr" data-testid="text-product-number">
              {id}
            </span>
            <span className="pn-action" aria-hidden="true">
              <Copy className="pn-copy" />
              <span className="pn-bf-wrap" key={run}>
                <PerchedButterfly />
              </span>
            </span>
          </span>
        </span>
      </button>
      {/* Read out by screen readers when the number has been copied. */}
      <span className="sr-only" role="status" aria-live="polite">
        {state === "copied" ? done : ""}
      </span>
    </div>
  );
}
