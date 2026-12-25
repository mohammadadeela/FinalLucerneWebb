import { useCallback, useEffect, useState } from "react";
import { Check, Images, Loader2, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

/** A photo in the R2 library, as /api/admin/r2/images lists it. */
export interface R2Image {
  publicId: string;
  /** The small (400px) copy, for the grid. */
  url: string;
  /** The photo itself (main.webp): this is what goes on the product. */
  fullUrl: string;
  width?: number | null;
  height?: number | null;
}

/**
 * One key per stored photo, whatever size or link form a product uses for it
 * (main.webp, 400.webp…), so "already used" can be told from any of them.
 */
export function r2MediaKey(url: string): string {
  if (!url) return "";
  try {
    const parsed = new URL(url, "https://x.invalid");
    if (parsed.hostname === "media.lucerne-boutique.com") {
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts.length >= 3 && parts[0] === "media") return parts.slice(0, 3).join("/");
      return parts.join("/");
    }
  } catch {
    /* not a link: compared as it is */
  }
  return url.split("?")[0];
}

/**
 * Pick one or more photos from the R2 library (the ones uploaded before, or by the R2 upload)
 * and hand them back. Every photo can be opened large before it is chosen.
 */
export function R2ImagePickerDialog({
  open,
  onOpenChange,
  ar = false,
  addedUrls,
  usedKeys,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  ar?: boolean;
  /** Photos this colour already has: shown as added and not selectable again. */
  addedUrls?: Set<string>;
  /** Photos some product already uses (see r2MediaKey): marked, still selectable. */
  usedKeys?: Set<string>;
  onAdd: (images: R2Image[]) => void;
}) {
  const { toast } = useToast();
  const [images, setImages] = useState<R2Image[]>([]);
  const [loading, setLoading] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [picked, setPicked] = useState<R2Image[]>([]);
  const [preview, setPreview] = useState<R2Image | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    (append = false, cursor?: string | null) => {
      setLoading(true);
      setFailed(false);
      const p = new URLSearchParams({ max_results: "100" });
      if (cursor) p.set("next_cursor", cursor);
      fetch(`/api/admin/r2/images?${p}`)
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json();
        })
        .then((d) => {
          setImages((prev) => (append ? [...prev, ...(d.resources || [])] : d.resources || []));
          setNextCursor(d.nextCursor || null);
        })
        .catch(() => {
          setFailed(true);
          toast({ title: ar ? "تعذّر تحميل الصور" : "Failed to load photos", variant: "destructive" });
        })
        .finally(() => setLoading(false));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ar],
  );

  useEffect(() => {
    if (open) {
      setPicked([]);
      load();
    } else {
      setPreview(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const isAdded = (img: R2Image) =>
    !!addedUrls && (addedUrls.has(img.fullUrl) || Array.from(addedUrls).some((u) => r2MediaKey(u) === r2MediaKey(img.fullUrl)));
  const toggle = (img: R2Image) =>
    setPicked((prev) => (prev.some((p) => p.fullUrl === img.fullUrl) ? prev.filter((p) => p.fullUrl !== img.fullUrl) : [...prev, img]));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col" data-testid="dialog-r2-image-picker">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Images className="h-4 w-4" /> {ar ? "صور R2" : "R2 photos"}
          </DialogTitle>
        </DialogHeader>
        <p className="-mt-2 text-xs text-muted-foreground">
          {ar
            ? "اضغط على الصورة لاختيارها، وعلى العدسة لتكبيرها. يمكنك اختيار أكثر من صورة، وتصبح الأولى هي الرئيسية إن لم توجد صور."
            : "Tap a photo to choose it, or the lens to see it large. You can choose more than one; the first becomes the main photo if there is none yet."}
        </p>

        <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
          {loading && !images.length ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="me-2 h-5 w-5 animate-spin" /> {ar ? "جاري تحميل الصور…" : "Loading photos…"}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
              {images.map((img, i) => {
                const added = isAdded(img);
                const sel = picked.some((p) => p.fullUrl === img.fullUrl);
                const order = sel ? picked.findIndex((p) => p.fullUrl === img.fullUrl) + 1 : 0;
                const used = !added && !!usedKeys?.has(r2MediaKey(img.fullUrl));
                return (
                  <div
                    key={img.publicId}
                    className={cn(
                      "group relative aspect-[3/4] overflow-hidden rounded-lg border-2 bg-muted transition-all",
                      sel ? "border-emerald-500 ring-2 ring-emerald-500/30" : "border-transparent hover:border-border",
                      added && "opacity-50",
                    )}
                  >
                    <button
                      type="button"
                      disabled={added}
                      onClick={() => toggle(img)}
                      aria-label={ar ? "اختيار الصورة" : "Choose photo"}
                      className="absolute inset-0 h-full w-full"
                      data-testid={`button-r2-image-pick-${i}`}
                    >
                      <img src={img.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreview(img)}
                      title={ar ? "عرض كبير" : "View large"}
                      aria-label={ar ? "عرض الصورة كبيرة" : "View photo large"}
                      className="absolute start-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-black/50 text-white opacity-100 transition-opacity hover:bg-black/75 sm:opacity-0 sm:group-hover:opacity-100"
                      data-testid={`button-r2-image-zoom-${i}`}
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    {added && (
                      <span className="pointer-events-none absolute bottom-1 start-1 rounded bg-amber-500 px-1 text-[9px] leading-tight text-white">
                        {ar ? "مضافة" : "Added"}
                      </span>
                    )}
                    {used && (
                      <span className="pointer-events-none absolute bottom-1 start-1 rounded bg-black/60 px-1 text-[9px] leading-tight text-white">
                        {ar ? "مستخدمة" : "In use"}
                      </span>
                    )}
                    {sel && (
                      <span className="pointer-events-none absolute end-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-[10px] font-bold text-white">
                        {picked.length > 1 ? order : <Check className="h-3 w-3" />}
                      </span>
                    )}
                  </div>
                );
              })}
              {!images.length && !loading && (
                <div className="col-span-full py-8 text-center text-sm text-muted-foreground">
                  {failed ? (
                    <div className="flex flex-col items-center gap-3">
                      <span>{ar ? "تعذّر تحميل صور R2." : "Couldn't load the R2 photos."}</span>
                      <Button variant="outline" size="sm" onClick={() => load()} data-testid="button-r2-images-retry">
                        {ar ? "إعادة المحاولة" : "Try again"}
                      </Button>
                    </div>
                  ) : ar ? "لا توجد صور في مكتبة R2 بعد." : "No photos in the R2 library yet."}
                </div>
              )}
            </div>
          )}
          {nextCursor && (
            <div className="flex justify-center pt-3">
              <Button variant="outline" size="sm" onClick={() => load(true, nextCursor)} disabled={loading}>
                {loading ? <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                {ar ? "تحميل المزيد" : "Load more photos"}
              </Button>
            </div>
          )}
        </div>

        <DialogFooter className="border-t pt-3">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {ar ? "إلغاء" : "Cancel"}
          </Button>
          <Button
            disabled={!picked.length}
            onClick={() => {
              onAdd(picked);
              onOpenChange(false);
            }}
            data-testid="button-r2-add-images"
          >
            <Check className="me-1.5 h-4 w-4" />
            {ar ? `إضافة${picked.length ? ` (${picked.length})` : ""}` : `Add${picked.length ? ` (${picked.length})` : ""}`}
          </Button>
        </DialogFooter>

        <Dialog open={!!preview} onOpenChange={(o) => { if (!o) setPreview(null); }}>
          <DialogContent className="max-w-lg gap-0 overflow-hidden border-0 bg-black p-0 sm:rounded-xl" aria-describedby={undefined}>
            <DialogTitle className="sr-only">{ar ? "معاينة الصورة" : "Photo preview"}</DialogTitle>
            {preview && <img src={preview.fullUrl} alt="" className="max-h-[80vh] w-full object-contain" />}
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
