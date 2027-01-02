import type { ButtonHTMLAttributes, ComponentType, PointerEvent, ReactNode } from "react";
import { Loader2, Monitor, Smartphone, Upload, X, ZoomIn } from "lucide-react";
import { tx, useLanguage } from "@/i18n";
import { opens } from "@/lib/opens";

/* A place of the page content that takes a photo or a clip. All of them look the same: what is there now, small and in
   the shapes the customer sees it in, and its buttons beside it (under it where there is no room). */

export interface MediaView {
  /** Width / height, as on the shop. */
  aspect: number;
  on?: "desktop" | "phone";
  draw: ReactNode;
}

/** The pictures of one place stand side by side at one height: at most this high, and this wide together. */
const TALLEST = 96;
const TALLEST_EMPTY = 56;
const WIDEST = 376;
const GAP = 8;

export function MediaSlot({ views = [], picture, badge, dashed = false, photo, onPick, onClear, clearTestId = "button-clear-image", children, below }: {
  views?: MediaView[];
  /** Drawn as it is, instead of the views. */
  picture?: ReactNode;
  badge?: ReactNode;
  /** Nothing is there yet. */
  dashed?: boolean;
  /** The photo that is there: pressing the picture opens it large. */
  photo?: string;
  /** Pressing the picture chooses another one (where there is no `photo`). */
  onPick?: () => void;
  onClear?: () => void;
  clearTestId?: string;
  /** The buttons. */
  children?: ReactNode;
  below?: ReactNode;
}) {
  useLanguage(); // re-render when the admin language changes
  const together = views.reduce((sum, v) => sum + v.aspect, 0);
  const clear = onClear && (
    <button
      type="button"
      onClick={onClear}
      className="absolute end-1 top-1 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-red-600"
      title={tx("حذف", "Remove")}
      aria-label={tx("حذف", "Remove")}
      data-testid={clearTestId}
    >
      <X className="h-3.5 w-3.5" />
    </button>
  );
  const over = "absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 transition-opacity focus-visible:opacity-100";
  const press = photo ? (
    <button type="button" {...opens(photo)} className={`${over} mouse:hover:opacity-100`} aria-label={tx("عرض الصورة", "View the image")} data-testid="button-view-image">
      <ZoomIn className="h-5 w-5" />
    </button>
  ) : onPick && (
    <button
      type="button"
      onClick={onPick}
      className={`${over} hover:opacity-100`}
      aria-label={tx("تغيير", "Change")}
    >
      <Upload className="h-5 w-5" />
    </button>
  );

  return (
    <div className="space-y-3" data-testid="media-slot">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        {picture ? (
          <div className="relative max-w-full overflow-hidden rounded-lg">{picture}{press}{clear}</div>
        ) : views.length > 0 && (
          <div className="flex w-full items-start" style={{ gap: GAP, maxWidth: Math.min(WIDEST, (dashed ? TALLEST_EMPTY : TALLEST) * together + GAP * (views.length - 1)) }}>
            {views.map((v, i) => (
              <div
                key={i}
                className={`relative min-w-0 overflow-hidden rounded-lg bg-muted/30 outline outline-1 -outline-offset-1 ${dashed ? "outline-dashed outline-muted-foreground/40" : "outline-black/10"}`}
                style={{ flex: `${v.aspect} 1 0px`, aspectRatio: String(v.aspect) }}
              >
                {v.draw}
                {views.length > 1 && v.on && (
                  <span className="pointer-events-none absolute bottom-1 start-1 flex h-[18px] w-[18px] items-center justify-center rounded bg-white/90 text-foreground/70 shadow-sm">
                    {v.on === "phone" ? <Smartphone className="h-3 w-3" /> : <Monitor className="h-3 w-3" />}
                  </span>
                )}
                {i === 0 && badge}
                {press}
                {i === 0 && clear}
              </div>
            ))}
          </div>
        )}
        <div className="flex min-w-0 flex-1 basis-[10.5rem] flex-wrap gap-2">{children}</div>
      </div>
      {below}
    </div>
  );
}

export function MediaButton({ icon: Icon, label, busy = false, on = false, className = "", ...rest }: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  busy?: boolean;
  /** What it opens is open. */
  on?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${on ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground hover:bg-muted"} ${className}`}
      {...rest}
      disabled={rest.disabled || busy}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
      {label}
    </button>
  );
}

/** The part of the photo or the clip that always shows, whatever the shape it is cropped to: pressed or dragged on it. */
export function FocusPoint({ kind, src, position, onChange }: { kind: "image" | "video"; src: string; position: string; onChange: (position: string) => void }) {
  useLanguage(); // re-render when the admin language changes
  const [x, y] = position.split(" ").map((v) => parseFloat(v));
  const put = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const part = (at: number, from: number, size: number) => Math.max(0, Math.min(100, Math.round(((at - from) / size) * 100)));
    onChange(`${part(e.clientX, box.left, box.width)}% ${part(e.clientY, box.top, box.height)}%`);
  };
  const look = "pointer-events-none block h-auto max-h-56 w-auto max-w-full";
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground text-start">{tx("اضغط على الجزء الذي يجب أن يبقى ظاهراً دائماً.", "Press the part that should always stay in view.")}</p>
      <div
        className="relative w-fit max-w-full cursor-crosshair touch-none select-none overflow-hidden rounded-lg border border-border"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); put(e); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) put(e); }}
        data-testid="focus-point"
      >
        {kind === "video" ? <video src={src} className={look} muted playsInline autoPlay loop /> : <img src={src} alt="" className={look} draggable={false} />}
        <span className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-foreground/70 shadow-[0_0_0_3px_rgba(0,0,0,0.25)]" style={{ left: `${x}%`, top: `${y}%` }} />
      </div>
    </div>
  );
}
