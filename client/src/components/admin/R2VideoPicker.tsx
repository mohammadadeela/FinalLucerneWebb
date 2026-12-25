import { useCallback, useEffect, useState } from "react";
import { Check, Film, Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

/** A video in the R2 library, as /api/admin/r2/videos lists it. */
export interface R2Video {
  publicId: string;
  url: string;
  poster: string;
  duration?: number | null;
}

const fmtDuration = (s?: number | null) => {
  if (!s) return null;
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};

/**
 * Plays one video (with its controls and its own sound) on top of whatever is open.
 * Only for the admin looking at a video before choosing it; the shop itself never plays sound.
 */
export function VideoPreviewDialog({
  video,
  onClose,
  ar = false,
}: {
  video: { url: string; poster?: string } | null;
  onClose: () => void;
  ar?: boolean;
}) {
  return (
    <Dialog open={!!video} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        className="max-w-md gap-0 overflow-hidden border-0 bg-black p-0 sm:rounded-xl"
        aria-describedby={undefined}
        data-testid="dialog-video-preview"
      >
        <DialogTitle className="sr-only">{ar ? "معاينة الفيديو" : "Video preview"}</DialogTitle>
        {video && (
          <video
            key={video.url}
            src={video.url}
            poster={video.poster}
            controls
            autoPlay
            playsInline
            className="max-h-[80vh] w-full bg-black"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Pick one or more videos from the R2 library (the ones uploaded before, or by the R2 upload)
 * and hand them back. Every video can be played before it is chosen.
 */
export function R2VideoPickerDialog({
  open,
  onOpenChange,
  ar = false,
  addedUrls,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  ar?: boolean;
  /** Videos the product already has: shown as added and not selectable again. */
  addedUrls?: Set<string>;
  onAdd: (videos: R2Video[]) => void;
}) {
  const { toast } = useToast();
  const [videos, setVideos] = useState<R2Video[]>([]);
  const [loading, setLoading] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [picked, setPicked] = useState<R2Video[]>([]);
  const [preview, setPreview] = useState<R2Video | null>(null);

  const load = useCallback(
    (append = false, cursor?: string | null) => {
      setLoading(true);
      const p = new URLSearchParams({ max_results: "100" });
      if (cursor) p.set("next_cursor", cursor);
      fetch(`/api/admin/r2/videos?${p}`)
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json();
        })
        .then((d) => {
          setVideos((prev) => (append ? [...prev, ...(d.resources || [])] : d.resources || []));
          setNextCursor(d.nextCursor || null);
        })
        .catch(() => toast({ title: ar ? "تعذّر تحميل الفيديوهات" : "Failed to load videos", variant: "destructive" }))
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

  const toggle = (v: R2Video) =>
    setPicked((prev) => (prev.some((p) => p.url === v.url) ? prev.filter((p) => p.url !== v.url) : [...prev, v]));

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col" data-testid="dialog-r2-video-picker">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Film className="h-4 w-4" /> {ar ? "فيديوهات R2" : "R2 videos"}
            </DialogTitle>
          </DialogHeader>
          <p className="-mt-2 text-xs text-muted-foreground">
            {ar
              ? "اضغط على الصورة لاختيار الفيديو، وعلى زر التشغيل لمشاهدته. يمكنك اختيار أكثر من فيديو."
              : "Tap a video to choose it, or its play button to watch it. You can choose more than one."}
          </p>

          <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
            {loading && !videos.length ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="me-2 h-5 w-5 animate-spin" /> {ar ? "جاري تحميل الفيديوهات…" : "Loading videos…"}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                {videos.map((v, i) => {
                  const added = !!addedUrls?.has(v.url);
                  const sel = picked.some((p) => p.url === v.url);
                  const dur = fmtDuration(v.duration);
                  return (
                    <div
                      key={v.publicId}
                      className={cn(
                        "relative aspect-video overflow-hidden rounded-lg border-2 bg-black transition-all",
                        sel ? "border-emerald-500 ring-2 ring-emerald-500/30" : "border-transparent hover:border-border",
                        added && "opacity-60",
                      )}
                    >
                      <button
                        type="button"
                        disabled={added}
                        onClick={() => toggle(v)}
                        aria-label={ar ? "اختيار الفيديو" : "Choose video"}
                        className="absolute inset-0 h-full w-full"
                        data-testid={`button-r2-pick-${i}`}
                      >
                        <img src={v.poster} alt="" className="h-full w-full object-cover opacity-90" loading="lazy" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreview(v)}
                        title={ar ? "تشغيل" : "Play"}
                        aria-label={ar ? "تشغيل الفيديو" : "Play video"}
                        className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white transition-transform hover:scale-110 hover:bg-black/80"
                        data-testid={`button-r2-play-${i}`}
                      >
                        <Play className="h-4 w-4 fill-white" />
                      </button>
                      {dur && (
                        <span className="pointer-events-none absolute bottom-1 end-1 rounded bg-black/70 px-1 text-[9px] text-white">{dur}</span>
                      )}
                      {added && (
                        <span className="pointer-events-none absolute bottom-1 start-1 rounded bg-amber-500 px-1 text-[9px] leading-tight text-white">
                          {ar ? "مضاف" : "Added"}
                        </span>
                      )}
                      {sel && (
                        <span className="pointer-events-none absolute end-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                  );
                })}
                {!videos.length && !loading && (
                  <div className="col-span-full py-8 text-center text-sm text-muted-foreground">
                    {ar ? "لا توجد مقاطع فيديو في مكتبة R2 بعد." : "No videos in the R2 library yet."}
                  </div>
                )}
              </div>
            )}
            {nextCursor && (
              <div className="flex justify-center pt-3">
                <Button variant="outline" size="sm" onClick={() => load(true, nextCursor)} disabled={loading}>
                  {loading ? <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  {ar ? "تحميل المزيد" : "Load more videos"}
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
              data-testid="button-r2-add-videos"
            >
              <Check className="me-1.5 h-4 w-4" />
              {ar ? `إضافة${picked.length ? ` (${picked.length})` : ""}` : `Add${picked.length ? ` (${picked.length})` : ""}`}
            </Button>
          </DialogFooter>
          <VideoPreviewDialog video={preview} onClose={() => setPreview(null)} ar={ar} />
        </DialogContent>
      </Dialog>
    </>
  );
}
