import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { tx, useLanguage } from "@/i18n";
import { Check, CloudUpload, FileVideo, ImageIcon, Loader2, PauseCircle, RefreshCw, Upload, X } from "lucide-react";
import {
  clearFinishedR2Uploads,
  enqueueR2Files,
  markR2UploadPanelOpen,
  retryFailedR2Uploads,
  startR2UploadQueue,
  useR2UploadJobs,
  type R2UploadedMedia,
  type UploadJob,
} from "@/lib/r2UploadQueue";

export type { R2UploadedMedia } from "@/lib/r2UploadQueue";

function statusText(job: UploadJob) {
  switch (job.status) {
    case "queued":
      return <span className="text-muted-foreground">{tx("في الانتظار", "Queued")}</span>;
    case "uploading":
      return <span className="whitespace-nowrap text-muted-foreground">{job.progress}%</span>;
    case "processing":
      return (
        <span className="flex items-center gap-1 whitespace-nowrap text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          {tx("تجهيز…", "Processing…")}
        </span>
      );
    case "waiting":
      return (
        <span className="flex items-center gap-1 whitespace-nowrap text-amber-600">
          <PauseCircle className="h-3 w-3" />
          {job.error === "signin"
            ? tx("سجّل الدخول ليكمل", "Sign in to continue")
            : tx("متوقف مؤقتاً، سيُستأنف تلقائياً", "Paused, resumes by itself")}
        </span>
      );
    case "done":
      return job.result ? (
        <a href={job.result.url} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-primary underline">
          <Check className="me-1 inline h-3 w-3" />
          {tx("على R2", "On R2")}
        </a>
      ) : null;
    case "error":
      return (
        <span title={job.error} className="max-w-48 truncate text-destructive">
          {job.error === "file"
            ? tx("الملف لم يعد في المتصفح، اختره مرة أخرى", "File no longer in this browser, choose it again")
            : `${tx("فشل", "Failed")}: ${job.error}`}
        </span>
      );
  }
}

/**
 * Uploads to R2 through the shared queue (see lib/r2UploadQueue): the uploads keep going
 * when this page is left, and resume by themselves when the browser closed the page.
 * Finished photos join the R2 upload's list on their own; `onUploaded` is for pages that
 * want the files that finish while they are open.
 */
export function R2MediaUploader({ onUploaded }: { onUploaded?: (items: R2UploadedMedia[]) => void }) {
  useLanguage(); // re-render when the admin language changes
  const { toast } = useToast();
  const imagePicker = useRef<HTMLInputElement>(null);
  const videoPicker = useRef<HTMLInputElement>(null);
  const jobs = useR2UploadJobs();
  const [dragging, setDragging] = useState(false);
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    startR2UploadQueue();
    return markR2UploadPanelOpen();
  }, []);

  useEffect(() => {
    const done = jobs.filter((job) => job.status === "done" && job.result);
    if (!seen.current) {
      seen.current = new Set(done.map((job) => job.id));
      return;
    }
    const fresh = done.filter((job) => !seen.current!.has(job.id));
    if (!fresh.length) return;
    fresh.forEach((job) => seen.current!.add(job.id));
    onUploadedRef.current?.(fresh.map((job) => job.result!));
  }, [jobs]);

  const enqueue = (files: File[]) => {
    if (!files.length) return;
    const rejected = enqueueR2Files(files);
    if (rejected.length) {
      toast({
        title: tx(`تم تخطي ${rejected.length} ملف`, `${rejected.length} file(s) skipped`),
        description: rejected.slice(0, 2).join("; "),
        variant: "destructive",
      });
    }
  };

  const queued = jobs.filter((job) => job.status === "queued").length;
  const finished = jobs.filter((job) => job.status === "done").length;
  const failed = jobs.filter((job) => job.status === "error").length;
  const paused = jobs.filter((job) => job.status === "waiting").length;
  const active = jobs.some((job) => job.status === "uploading" || job.status === "processing");
  const totalProgress = jobs.length
    ? Math.round(jobs.reduce((sum, job) => sum + (job.status === "done" ? 100 : job.progress), 0) / jobs.length)
    : 0;

  return (
    <div className="bg-card border border-border rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold flex items-center gap-2"><CloudUpload className="w-4 h-4" /> {tx("الرفع إلى R2", "Upload to R2")}</h3>
          <p className="text-xs text-muted-foreground mt-1">
            {tx(
              "ارفع صوراً أو فيديوهات كثيرة مرة واحدة. تُجهّز الصور للمتجر، وتأخذ الفيديوهات غلافاً ونسخة MP4 للويب.",
              "Add many photos or videos at once. Photos are optimized for the storefront; videos get a poster and web-ready MP4.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={imagePicker} type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.avif,.heic,.heif" multiple className="hidden"
            onChange={(e) => { enqueue(Array.from(e.target.files || [])); e.target.value = ""; }} />
          <input ref={videoPicker} type="file" accept=".mp4,.mov,.webm,.avi,.mkv,.m4v" multiple className="hidden"
            onChange={(e) => { enqueue(Array.from(e.target.files || [])); e.target.value = ""; }} />
          <Button type="button" size="sm" onClick={() => imagePicker.current?.click()}>
            <ImageIcon className="w-4 h-4 me-1.5" /> {tx("رفع صور", "Upload Photos")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => videoPicker.current?.click()}>
            <FileVideo className="w-4 h-4 me-1.5" /> {tx("رفع فيديوهات", "Upload Videos")}
          </Button>
        </div>
      </div>
      <div
        onDragEnter={(e) => { e.preventDefault(); setDragging(true); }}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={(e) => { e.preventDefault(); if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
        onDrop={(e) => { e.preventDefault(); setDragging(false); enqueue(Array.from(e.dataTransfer.files)); }}
        className={`rounded-lg border border-dashed px-4 py-3 text-center text-xs transition-colors ${dragging ? "border-primary bg-primary/5" : "border-border text-muted-foreground"}`}
      >
        <Upload className="w-4 h-4 inline-block me-1.5 align-middle" />
        {tx("اسحب الصور والفيديوهات وأفلتها هنا، أو استعمل الأزرار.", "Drag and drop photos and videos here, or use the buttons above.")}
        <span className="block mt-1 text-[11px]">
          {tx(
            "الصورة حتى 25 ميغا والفيديو حتى 500 ميغا. يمكن مغادرة الصفحة أثناء الرفع، وإذا أُغلق المتصفح يُستأنف الرفع تلقائياً عند الرجوع.",
            "Images up to 25 MB, videos up to 500 MB. You can leave this page: uploads keep going, and resume by themselves if the browser closes.",
          )}
        </span>
      </div>
      {jobs.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium">
              {tx(`${finished} تم رفعها · ${queued} في الانتظار`, `${finished} uploaded · ${queued} queued`)}
              {active ? tx(" · جاري الرفع", " · uploading") : ""}
              {paused ? tx(` · ${paused} متوقفة مؤقتاً`, ` · ${paused} paused`) : ""}
              {failed ? tx(` · ${failed} فشلت`, ` · ${failed} failed`) : ""}
            </span>
            <div className="flex gap-2">
              {failed > 0 && (
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={retryFailedR2Uploads}>
                  <RefreshCw className="w-3 h-3 me-1" /> {tx("إعادة الفاشلة", "Retry failed")}
                </Button>
              )}
              {(finished > 0 || failed > 0) && (
                <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={clearFinishedR2Uploads}>
                  <X className="w-3 h-3 me-1" /> {tx("مسح المنتهية", "Clear finished")}
                </Button>
              )}
            </div>
          </div>
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-primary transition-all" style={{ width: `${totalProgress}%` }} />
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-border border border-border rounded-lg">
            {jobs.map((job) => (
              <div key={job.id} className="flex items-center gap-2 py-2 px-3 text-xs">
                {job.type === "image"
                  ? <ImageIcon className="w-4 h-4 text-muted-foreground shrink-0" />
                  : <FileVideo className="w-4 h-4 text-muted-foreground shrink-0" />}
                <span className="truncate flex-1" title={job.name}>{job.name}</span>
                {statusText(job)}
              </div>
            ))}
          </div>
          {finished > 0 && (
            <p className="text-xs text-muted-foreground">
              {tx(
                "الصور المرفوعة تظهر في متصفح صور R2 وتُختار تلقائياً. الفيديوهات تُضاف للمنتجات من زر الفيديو بعد توليد التفاصيل.",
                "Uploaded photos appear in the R2 image browser, selected. Videos can be attached to products with the video picker after generating product details.",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
