import { useEffect } from "react";
import { useLocation } from "wouter";
import { CloudUpload, Loader2, PauseCircle } from "lucide-react";
import { useLanguage } from "@/i18n";
import { r2BulkDraft } from "@/lib/r2BulkDraft";
import { startR2UploadQueue, useR2UploadJobs, useR2UploadPanelOpen } from "@/lib/r2UploadQueue";

/**
 * A small status at the bottom of every admin page while files go up to R2, so the admin
 * sees the uploads keep going on other pages. Tapping it opens the R2 upload.
 * Hidden on the page that already shows the upload list.
 */
export function R2UploadStatusPill() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [, navigate] = useLocation();
  const jobs = useR2UploadJobs();
  const panelOpen = useR2UploadPanelOpen();

  useEffect(() => {
    void r2BulkDraft.sync();
    startR2UploadQueue();
  }, []);

  const left = jobs.filter((job) => ["queued", "uploading", "processing", "waiting"].includes(job.status));
  const failed = jobs.filter((job) => job.status === "error").length;
  if (panelOpen || (!left.length && !failed)) return null;

  const done = jobs.filter((job) => job.status === "done").length;
  const total = done + left.length + failed;
  const paused = left.length > 0 && left.every((job) => job.status === "waiting");
  const current = jobs.find((job) => job.status === "uploading" || job.status === "processing");

  const label = left.length
    ? paused
      ? ar ? `الرفع متوقف مؤقتاً (${done} من ${total})، سيُستأنف تلقائياً` : `Upload paused (${done} of ${total}), resumes by itself`
      : ar ? `جاري الرفع إلى R2: ${done} من ${total}` : `Uploading to R2: ${done} of ${total}`
    : ar ? `${failed} ملف لم يُرفع، اضغط للمتابعة` : `${failed} file(s) not uploaded, tap to see`;

  return (
    <button
      type="button"
      onClick={() => navigate("/admin/products?view=r2")}
      className="fixed bottom-4 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-card/95 px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur transition-colors hover:border-primary"
      data-testid="button-r2-upload-status"
    >
      {paused ? (
        <PauseCircle className="h-4 w-4 shrink-0 text-amber-600" />
      ) : left.length ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
      ) : (
        <CloudUpload className="h-4 w-4 shrink-0 text-destructive" />
      )}
      <span className="truncate">{label}</span>
      {current && !paused && <span className="shrink-0 tabular-nums text-muted-foreground">{current.progress}%</span>}
    </button>
  );
}
