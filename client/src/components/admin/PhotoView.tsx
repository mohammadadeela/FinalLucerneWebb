import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { useLanguage } from "@/i18n";
import { largest } from "@/lib/opens";
import { SCANNED } from "@/lib/scanner";

/**
 * A picture, large, over whatever is on the screen: any one that has `opens(...)` on it (lib/opens.ts), on the admin's pages
 * and at the till. A press anywhere closes it, and so do Escape and a scanned barcode.
 */
type Shown = { src: string; name: string; small: string };

export function PhotoView() {
  const ar = useLanguage((s) => s.language) !== "en";
  const [shown, setShown] = useState<Shown | null>(null);
  const isOpen = useRef(false);
  isOpen.current = shown !== null;

  useEffect(() => {
    const pictureAt = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>("[data-photo]");
    // Heard before the page is: the press is the picture's alone, not its row's or its link's.
    const press = (e: MouseEvent) => {
      const picture = pictureAt(e);
      if (!picture?.dataset.photo) return;
      e.preventDefault();
      e.stopPropagation();
      const image = picture instanceof HTMLImageElement ? picture : picture.querySelector("img");
      setShown({ src: largest(picture.dataset.photo), name: picture.dataset.photoName ?? "", small: image?.currentSrc ?? "" });
    };
    // The field that is written in stays so (at the till it is the one that waits for a barcode).
    const keepField = (e: MouseEvent) => { if (pictureAt(e)) e.preventDefault(); };
    // Escape closes the picture, not the window under it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !isOpen.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setShown(null);
    };
    const scanned = () => setShown(null);
    document.addEventListener("click", press, true);
    document.addEventListener("mousedown", keepField, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener(SCANNED, scanned);
    return () => {
      document.removeEventListener("click", press, true);
      document.removeEventListener("mousedown", keepField, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener(SCANNED, scanned);
    };
  }, []);

  return shown && createPortal(<Large key={shown.src} {...shown} ar={ar} onClose={() => setShown(null)} />, document.body);
}

/** (`--keyboard`: the till's keyboard, when it is up, stays under the picture.) */
const TALL = "max-h-[calc(100dvh-7.5rem-var(--keyboard,0px))]";

function Large({ src, name, small, ar, onClose }: Shown & { ar: boolean; onClose: () => void }) {
  const [ready, setReady] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // The window under it closes at a press outside of it, and a press takes the cursor from its field: this one does neither.
  useEffect(() => {
    const here = box.current!;
    const mine = (e: Event) => {
      e.stopPropagation();
      if (e.type === "mousedown") e.preventDefault();
    };
    const all = ["pointerdown", "mousedown", "touchstart"];
    all.forEach((what) => here.addEventListener(what, mine, { passive: false }));
    return () => all.forEach((what) => here.removeEventListener(what, mine));
  }, []);

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={name || (ar ? "الصورة" : "Photo")}
      onClick={onClose}
      className="pointer-events-auto fixed inset-0 z-[120] flex cursor-zoom-out flex-col items-center justify-center gap-3 bg-black/85 px-4 pb-[calc(1rem+var(--keyboard,0px))] pt-4 animate-in fade-in duration-150"
      data-testid="photo-view"
    >
      <span className="relative flex max-w-full items-center justify-center">
        {/* The small one stands in its place until it has come. */}
        {!ready && small && <img src={small} alt="" className={`w-[min(calc(100vw-2rem),calc((100dvh-7.5rem-var(--keyboard,0px))*0.75))] rounded-2xl bg-white object-contain ${TALL}`} />}
        <img
          src={src}
          alt={name}
          draggable={false}
          onLoad={() => setReady(true)}
          onError={(e) => { if (small && e.currentTarget.src !== small) e.currentTarget.src = small; else setReady(true); }}
          className={ready || !small ? `max-w-full select-none rounded-2xl bg-white object-contain shadow-2xl ${TALL}` : "pointer-events-none absolute h-px w-px opacity-0"}
          data-testid="photo-view-image"
        />
        {!ready && <Loader2 className="absolute h-8 w-8 animate-spin text-white drop-shadow" />}
      </span>
      {name && <p className="m-0 max-w-full truncate px-2 text-sm font-semibold text-white" data-testid="photo-view-name">{name}</p>}
      <button type="button" onClick={onClose} aria-label={ar ? "إغلاق" : "Close"} className="absolute end-3 top-[calc(0.75rem+env(safe-area-inset-top))] flex h-12 w-12 items-center justify-center rounded-full bg-black/50 text-white transition-colors hover:bg-white/25" data-testid="photo-view-close">
        <X className="h-6 w-6" />
      </button>
    </div>
  );
}
