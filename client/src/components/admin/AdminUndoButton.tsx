import { useCallback, useEffect, useState } from "react";
import { History, RotateCcw, Loader2, AlertTriangle, Check, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "@/components/ui/dialog";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/i18n";

type Change = {
  field: string;
  labelAr?: string;
  labelEn?: string;
  /** The product a change belongs to, when one action changed several products. */
  item?: string;
  itemEn?: string;
  before: string | null;
  after: string | null;
  beforeEn?: string | null;
  afterEn?: string | null;
};

type HistoryItem = {
  id: string | number;
  createdAt: string;
  undoneAt: string | null;
  entityType: "product" | "category" | "subcategory" | "setting";
  operation: "create" | "update" | "delete";
  entityName: string | null;
  /** How many items the action touched (several for a bulk edit or a bulk publish). */
  itemCount?: number;
  /** What changed: the old value and the new one, per field or setting. */
  changes?: Change[];
};

const isImage = (v: string | null) => !!v && /^(https?:\/\/|\/)\S+$/.test(v) && (/\.(jpe?g|png|webp|gif|avif|svg)(\?|#|$)/i.test(v) || /\/media\/images\//.test(v));
const isVideo = (v: string | null) => !!v && /^(https?:\/\/|\/)\S+$/.test(v) && (/\.(mp4|webm|mov)(\?|#|$)/i.test(v) || /\/media\/videos\//.test(v));

/** One side of a change: a photo, a video, or the text itself. */
function ChangeValue({ value, empty }: { value: string | null; empty: string }) {
  if (value === null) return <span className="text-xs italic text-muted-foreground">{empty}</span>;
  if (isVideo(value)) {
    return <video src={value} muted playsInline controls preload="metadata" className="h-24 w-full max-w-[150px] rounded-md bg-black object-cover" />;
  }
  if (isImage(value)) {
    return (
      <a href={value} target="_blank" rel="noreferrer">
        <img src={value} alt="" loading="lazy" className="h-24 w-full max-w-[150px] rounded-md border object-cover" />
      </a>
    );
  }
  return <span className="block max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-xs" dir="auto">{value}</span>;
}

export function AdminUndoButton() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [revertingId, setRevertingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/undo-history", { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(ar ? "تعذّر تحميل سجل التراجع" : "Could not load undo history");
      const history = await response.json();
      setItems(Array.isArray(history) ? history : []);
    } catch (error: any) {
      toast({ title: ar ? "خطأ في السجل" : "History error", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [ar, toast]);

  useEffect(() => {
    if (open) void reload();
    else setConfirmId(null);
  }, [open, reload]);

  const undo = async (id: string) => {
    setRevertingId(id);
    try {
      const response = await fetch("/api/admin/undo-history/" + encodeURIComponent(id) + "/undo", {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json().catch(() => ({}));
      // The server explains why an undo can't be done, in both languages.
      if (!response.ok) {
        throw new Error((ar ? data.messageAr : data.message) || data.message
          || (ar ? "تعذّر التراجع عن هذه العملية." : "This action couldn't be undone."));
      }
      setConfirmId(null);
      await Promise.all([reload(), queryClient.invalidateQueries()]);
      toast({ title: ar ? "تم التراجع عن التعديل" : "Change successfully undone" });
    } catch (error: any) {
      toast({
        title: ar ? "تعذر التراجع" : "Unable to undo",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setRevertingId(null);
    }
  };

  /** Several products in one action (a bulk edit or a bulk publish). */
  const productCount = (item: HistoryItem): number => {
    if (item.entityType !== "product") return 0;
    const fromName = Number(String(item.entityName || "").match(/^(\d+) products$/)?.[1] || 0);
    const count = Math.max(item.itemCount || 0, fromName);
    return count > 1 ? count : 0;
  };

  const actionLabel = (item: HistoryItem) => {
    const many = productCount(item);
    if (many) {
      if (item.operation === "create") return ar ? `إضافة ${many} منتج` : `Added ${many} products`;
      return ar ? `تعديل ${many} منتج` : `Edited ${many} products`;
    }
    const target = item.entityType === "setting"
      ? (ar ? "إعدادات / محتوى" : "settings / content")
      : item.entityType === "product"
      ? (ar ? "منتج" : "product")
      : item.entityType === "category"
        ? (ar ? "فئة" : "category")
        : (ar ? "فئة فرعية" : "subcategory");
    const action = item.operation === "create"
      ? (ar ? "إضافة" : "Added")
      : item.operation === "delete"
        ? (ar ? "حذف" : "Deleted")
        : (ar ? "تعديل" : "Edited");
    return action + " " + target;
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!revertingId) setOpen(next); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-2" aria-label={ar ? "التراجع عن تعديل" : "Undo changes"} title={ar ? "التراجع عن تعديل" : "Undo changes"} data-testid="button-admin-undo-history">
          <History className="w-4 h-4" />
          <span className="hidden xl:inline">{ar ? "التراجع عن تعديل" : "Undo changes"}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%-1.5rem)] sm:max-w-lg rounded-lg max-h-[88vh] overflow-hidden flex flex-col" dir={ar ? "rtl" : "ltr"}>
        <DialogHeader className="text-start">
          <DialogTitle className="flex items-center gap-2">
            <History className="w-5 h-5" />
            {ar ? "سجل التراجع" : "Undo history"}
          </DialogTitle>
          <DialogDescription className="text-start">
            {ar ? "اختر عملية محددة لاستعادة حالتها السابقة بأمان." : "Choose a specific change to safely restore its previous state."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between text-xs text-muted-foreground border-b pb-3 gap-2">
          <span>{ar ? "آخر 120 عملية مسجلة" : "Most recent 120 recorded changes"}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => void reload()} disabled={loading || !!revertingId} className="gap-1.5 h-8">
            <RefreshCw className={loading ? "w-3.5 h-3.5 animate-spin" : "w-3.5 h-3.5"} />
            {ar ? "تحديث" : "Refresh"}
          </Button>
        </div>
        <div className="overflow-y-auto min-h-20 flex-1 space-y-2 py-1">
          {loading && items.length === 0 && (
            <div className="flex items-center justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          )}
          {!loading && items.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-8">
              {ar ? "لا توجد تغييرات قابلة للتراجع حتى الآن." : "No undoable changes have been recorded yet."}
            </p>
          )}
          {items.map((item) => {
            const key = String(item.id);
            const confirming = confirmId === key;
            const undone = !!item.undoneAt;
            const dateLabel = new Date(item.createdAt).toLocaleString(ar ? "ar-PS" : "en-GB");
            return (
              <div key={key} className={`border rounded-lg p-3 ${undone ? "opacity-60 bg-muted/20" : "bg-card"}`}>
                <div className="flex gap-3 items-center justify-between">
                  <div className="min-w-0">
                    <p className="font-medium text-sm">
                      {actionLabel(item)}
                      {!productCount(item) && item.entityName && (
                        <span className="font-normal text-muted-foreground"> · <bdi>{item.entityName}</bdi></span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">{dateLabel}</p>
                    {!!item.changes?.length && (
                      <button type="button" onClick={() => setDetailsId(detailsId === key ? null : key)} className="mt-1 text-xs font-semibold underline underline-offset-2" data-testid={`button-undo-details-${key}`}>
                        {detailsId === key ? (ar ? "إخفاء التفاصيل" : "Hide details") : (ar ? `عرض ما تغيّر (${item.changes.length})` : `Show what changed (${item.changes.length})`)}
                      </button>
                    )}
                  </div>
                  {undone ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Check className="w-3.5 h-3.5" />{ar ? "تم التراجع" : "Undone"}</span>
                  ) : (
                    <Button type="button" variant={confirming ? "default" : "outline"} size="sm" className="gap-1.5 shrink-0"
                      onClick={() => setConfirmId(confirming ? null : key)} disabled={!!revertingId}>
                      <RotateCcw className="w-3.5 h-3.5" />{ar ? "تراجع" : "Undo"}
                    </Button>
                  )}
                </div>
                {detailsId === key && !!item.changes?.length && (
                  <div className="mt-3 space-y-2 border-t pt-3" data-testid={`panel-undo-details-${key}`}>
                    {item.changes.map((change, index) => {
                      const label = (ar ? change.labelAr : change.labelEn) || change.field;
                      const before = ar ? change.before : (change.beforeEn !== undefined ? change.beforeEn : change.before);
                      const after = ar ? change.after : (change.afterEn !== undefined ? change.afterEn : change.after);
                      const itemLabel = ar ? change.item : (change.itemEn || change.item);
                      return (
                        <div key={`${change.item || ""}-${change.field}-${index}`} className="rounded-md bg-muted/40 p-2">
                          <p className="mb-1.5 break-words text-[11px] font-semibold text-muted-foreground" dir="auto">
                            {itemLabel ? <><bdi>{itemLabel}</bdi> · </> : null}{label}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <p className="mb-1 text-[10px] font-bold text-muted-foreground">{ar ? "قبل" : "Before"}</p>
                              <ChangeValue value={before} empty={ar ? "فارغ" : "empty"} />
                            </div>
                            <div>
                              <p className="mb-1 text-[10px] font-bold text-muted-foreground">{ar ? "بعد" : "After"}</p>
                              <ChangeValue value={after} empty={ar ? "فارغ" : "empty"} />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {confirming && !undone && (
                  <div className="mt-3 pt-3 border-t space-y-3">
                    <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      {ar ? "يُرجع فقط ما غيّرته هذه العملية، ويترك المخزون وأي تعديل أحدث كما هو. إذا تغيّر الشيء نفسه مرة أخرى بعدها، سيظهر لك السبب ولن يتغيّر شيء."
                          : "Puts back only what this action changed; stock and newer edits stay as they are. If the same thing changed again later, you'll see why and nothing is changed."}
                    </p>
                    <div className="flex gap-2 justify-end">
                      <Button variant="outline" size="sm" onClick={() => setConfirmId(null)} disabled={!!revertingId}>
                        {ar ? "إلغاء" : "Cancel"}
                      </Button>
                      <Button size="sm" onClick={() => void undo(key)} disabled={!!revertingId} className="gap-1.5">
                        {revertingId === key && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {ar ? "تأكيد التراجع" : "Confirm undo"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground border-t pt-3">
          {ar ? "يشمل إضافة وتعديل المنتجات والفئات (والتعديل الجماعي والنشر الجماعي من R2)، وكل تعديلات صفحة المحتوى والإعدادات (صور، فيديوهات، نصوص، أسعار التوصيل). لا يشمل الحذف أو الفواتير أو حركات مخزون المبيعات."
              : "Covers product and category additions/edits (including bulk edits and bulk publishing from R2) and every content-page and settings edit (photos, videos, texts, delivery prices). Deletions, invoices, and sales stock movements are not reversible."}
        </p>
      </DialogContent>
    </Dialog>
  );
}
