import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Loader2, Minus, Package, Plus, RotateCcw, Truck, Undo2, X } from "lucide-react";
import type { ColorVariant, Product } from "@shared/schema";
import { invoiceLines, isDeliverySale, isPosCancelled, posMethod } from "@shared/posMath";
import { invoiceRevision, planReturn, standingReturns, type PaidBy, type PieceReturn, type ReturnRequest } from "@shared/posReturn";
import { useToast } from "@/hooks/use-toast";
import { isNetworkError } from "@/lib/connection";
import { translateColorName } from "@/lib/colorFamilies";
import { pieceCount } from "@/lib/counted";
import { itemName } from "@/lib/productNames";
import { optimizeCloudinaryUrl } from "@/lib/utils";
import { BackBy } from "@/components/pos/PayWindow";

/**
 * Pieces of an invoice that come back (admins only).
 *
 * `PieceReturnDialog` takes them in. A delivery that came back from the courier has everything ticked,
 * so an order nobody took is one press; when the customer kept a piece, its tick is taken off. Pieces
 * brought back to the shop are ticked one by one, and the window says how much to hand back. Either way
 * they go back into stock and leave the sales. `PieceReturnNote` tells it on the invoice and undoes it.
 * `DeliveryPickList` finds a delivery by its pieces: it prints no receipt to scan.
 * The rules are in shared/posReturn.ts.
 */

const money = (v: number | string) => `₪${(parseFloat(String(v)) || 0).toFixed(2)}`;
const when = (iso: unknown) => {
  const d = new Date(String(iso ?? ""));
  return Number.isNaN(d.getTime()) ? "" : format(d, "yyyy-MM-dd · hh:mm a");
};

const idOf = (line: any) => Number(line?.productId ?? line?.product_id) || 0;
function photoOf(line: any, products: Product[]): string {
  const product = products.find((p) => p.id === idOf(line));
  const variants = (product?.colorVariants as ColorVariant[] | undefined) || [];
  return variants.find((cv) => cv.name === line?.color)?.mainImage || product?.mainImage || "";
}

function Thumb({ src, className }: { src: string; className: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted ${className}`}>
      {src ? (
        <img src={optimizeCloudinaryUrl(src, 180) || src} alt="" className="h-full w-full object-cover" loading="lazy" onError={(e) => { e.currentTarget.src = "/placeholder-product.svg"; }} />
      ) : (
        <Package className="h-5 w-5 text-muted-foreground/40" />
      )}
    </span>
  );
}

function PieceText({ line, ar, children }: { line: any; ar: boolean; children?: ReactNode }) {
  return (
    <span className="block min-w-0 flex-1 text-start">
      <span className="line-clamp-2 text-sm font-semibold leading-snug">{itemName(line?.name, idOf(line)) || `#${idOf(line)}`}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        {line?.size && <span className="rounded-md bg-muted px-1.5 py-0.5 font-bold text-foreground ltr-num">{line.size}</span>}
        {line?.color && <span>{translateColorName(String(line.color), ar ? "ar" : "en")}</span>}
        {children}
      </span>
    </span>
  );
}

/** Sends a return (or its undoing) and gives the changed invoice back, or an error in plain words. */
async function send(order: any, path: "return" | "return/undo", body: { pieces?: ReturnRequest[]; paidBy?: PaidBy }, ar: boolean): Promise<any> {
  const t = (a: string, e: string) => (ar ? a : e);
  let res: Response;
  try {
    res = await fetch(`/api/pos/orders/${order.id}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ ...body, seen: invoiceRevision(order) }),
    });
  } catch (err) {
    throw new Error(isNetworkError(err) ? t("ما في اتصال بالإنترنت. جرّب لما يرجع.", "No connection. Try again when it is back.") : String((err as any)?.message || err));
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  const said: Record<string, string> = {
    return_out_of_stock: t(`${data?.piece ? `${data.piece}: ` : ""}انباعت بعد ما رجعت، والموجود منها ${Number(data?.available) || 0}`, `${data?.piece ? `${data.piece}: ` : ""}sold since it came back (${Number(data?.available) || 0} left)`),
    return_changed: t("الفاتورة تغيّرت من شاشة ثانية. سكّر النافذة وافتحها من جديد.", "The invoice was changed on another screen. Close this and open it again."),
    return_none: t("ما في إشي يتراجع عنه بهالفاتورة.", "There is nothing to undo on this invoice."),
    return_exchanged: t("انعمل تبديل على هالفاتورة بفاتورة ثانية، فما بترجع من هون.", "This invoice was exchanged on a second one, so it can't be returned here."),
    return_admin_only: t("الترجيع للأدمن بس.", "Only an admin can take pieces back."),
    return_order_not_found: t("الفاتورة مش موجودة.", "Invoice not found."),
  };
  throw new Error(said[String(data?.message)] || t("ما زبطت، جرّب مرة ثانية.", "That didn't work, try again."));
}

/** Pieces that couldn't go back into stock: their colour or product was deleted since. */
const leftOut = (event: PieceReturn | undefined) => (event?.items ?? []).filter((it) => it.stocked < it.quantity);

export function PieceReturnDialog({ order, products, ar, onClose, onDone }: {
  order: any;
  products: Product[];
  ar: boolean;
  onClose: () => void;
  /** The changed invoice, as the server has it, and at the shop what to hand back. */
  onDone: (updated: any, money?: { change: number; cardBack: number; note: string }) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const t = (a: string, e: string) => (ar ? a : e);
  // The invoice as it was when the window opened: a refresh behind it can't change what is on the screen.
  const [invoice] = useState(order);
  const delivery = isDeliverySale(invoice);
  const lines = useMemo(() => invoiceLines(invoice).filter((l) => l.out > 0), [invoice]);
  const all = lines.reduce((sum, l) => sum + l.out, 0);
  // A delivery comes back whole most times; at the shop she says which piece (with a single one there is nothing to choose).
  const [back, setBack] = useState<Record<number, number>>(() => Object.fromEntries(lines.map((l) => [l.index, delivery || all === 1 ? l.out : 0])));
  const [saving, setSaving] = useState(false);
  // Paid by card and given back in cash.
  const [inCash, setInCash] = useState(false);
  const paidBy = inCash && !delivery && posMethod(invoice) !== "cash" ? "cash" as const : undefined;
  const wanted = lines.map((l) => ({ index: l.index, quantity: back[l.index] ?? 0 }));
  const plan = useMemo(() => {
    try { return planReturn(invoice, wanted, paidBy); } catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice, back, paidBy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || saving) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, saving]);

  const confirm = async () => {
    if (!plan || saving) return;
    setSaving(true);
    try {
      const updated = await send(invoice, "return", { ...(plan.whole ? {} : { pieces: wanted.filter((w) => w.quantity > 0) }), paidBy }, ar);
      const event = standingReturns(updated).pop(), missing = leftOut(event);
      // At the shop the next window says it all, unless a piece could not go back into stock.
      if (delivery || missing.length) toast({
        title: plan.whole && delivery ? t(`تم إلغاء طلب التوصيل #${invoice.id}`, `Delivery #${invoice.id} cancelled`) : t(`رجعت ${pieceCount(plan.pieces, true)} من ${delivery ? "الطلب" : "الفاتورة"} #${invoice.id}`, `${pieceCount(plan.pieces, false)} of #${invoice.id} taken back`),
        description: missing.length
          ? t(`هاي ما رجعت للمخزون لأنها انحذفت من المنتجات: ${missing.map((it) => [itemName(it.name ?? "", it.productId), it.size].filter(Boolean).join(" ")).join("، ")}`, `Not back in stock, no longer among the products: ${missing.map((it) => [itemName(it.name ?? "", it.productId), it.size].filter(Boolean).join(" ")).join(", ")}`)
          : plan.pieces === 1 ? t("القطعة رجعت للمخزون", "The piece is back in stock") : plan.pieces > 1 ? t("القطع رجعت للمخزون", "The pieces are back in stock") : undefined,
      });
      const card = parseFloat(event?.card ?? "0") || 0, all = parseFloat(event?.amount ?? plan.amount) || 0;
      onDone(updated, delivery ? undefined : {
        change: all - card, cardBack: card,
        note: plan.pieces > 0 ? t(`${pieceCount(plan.pieces, true)} رجعت للمخزون.`, `${pieceCount(plan.pieces, false)} back in stock.`) : "",
      });
    } catch (err: any) {
      toast({ title: t("ما انحفظ الترجيع", "The return was not saved"), description: err?.message, variant: "destructive" });
      // Opened again, the invoice is as it is now (it may have been changed on another screen).
      qc.invalidateQueries({ queryKey: ["/api/pos/orders"] });
      setSaving(false);
    }
  };

  const title = delivery ? t("رجع طلب التوصيل", "A delivery came back") : t("مرتجع من الفاتورة", "Return on invoice");
  const byCard = plan ? parseFloat(plan.card) || 0 : 0;
  const step = "flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-background transition-colors hover:bg-muted disabled:opacity-35";
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={() => { if (!saving) onClose(); }} data-testid="delivery-return-backdrop">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        dir={ar ? "rtl" : "ltr"}
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-background shadow-2xl sm:max-w-md sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="delivery-return-dialog"
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3.5 sm:px-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300"><Undo2 className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold leading-tight">{title} <span className="ltr-num">#{invoice.id}</span></h3>
            <p className="mt-1 text-xs text-muted-foreground"><span className="ltr-num">{when(invoice.createdAt ?? invoice.created_at)}</span></p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="-me-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label={t("إغلاق", "Close")} data-testid="button-delivery-return-close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {all > 1 && <p className="pb-0.5 text-sm leading-relaxed text-muted-foreground">{delivery ? t("القطعة اللي ضلّت مع الزبونة شيل عنها الإشارة.", "Untick any piece the customer kept.") : t("حدد شو رجّعت الزبونة.", "Mark what the customer brought back.")}</p>}
          {all === 0 && <p className="py-3 text-center text-sm leading-relaxed text-muted-foreground">{t("قطعها رجعت للمخزون من قبل. ضل بس تنشال من المبيعات.", "Its pieces are back in stock already. It only has to leave the sales.")}</p>}
          {lines.map((l) => {
            const n = back[l.index] ?? 0;
            const set = (value: number) => setBack((prev) => ({ ...prev, [l.index]: Math.max(0, Math.min(l.out, value)) }));
            const body = (
              <>
                <Thumb src={photoOf(l.line, products)} className="h-[3.75rem] w-[3.75rem]" />
                <PieceText line={l.line} ar={ar}><span className="ltr-num font-semibold text-foreground">{money(l.line.price as string)}</span></PieceText>
              </>
            );
            const look = `flex w-full items-center gap-3 rounded-2xl border p-2.5 transition-colors ${n > 0 ? "border-orange-300 bg-orange-50/60 dark:border-orange-800 dark:bg-orange-950/20" : "border-border opacity-60"}`;
            if (l.out === 1) {
              return all === 1 ? (
                <div key={l.index} className={look} data-testid={`delivery-return-line-${l.index}`}>{body}</div>
              ) : (
                <button key={l.index} type="button" role="checkbox" aria-checked={n > 0} disabled={saving} onClick={() => set(n > 0 ? 0 : 1)} className={look} data-testid={`delivery-return-line-${l.index}`}>
                  {body}
                  <span className={`me-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 transition-colors ${n > 0 ? "border-orange-600 bg-orange-600 text-white" : "border-foreground/25 bg-background"}`}>{n > 0 && <Check className="h-4 w-4" strokeWidth={3} />}</span>
                </button>
              );
            }
            return (
              <div key={l.index} className={`${look} flex-wrap sm:flex-nowrap`} data-testid={`delivery-return-line-${l.index}`}>
                {body}
                <span className="flex w-full shrink-0 items-center justify-between gap-1.5 sm:w-auto sm:justify-end">
                  <span className="text-xs text-muted-foreground sm:hidden">{t("كم وحدة رجعت؟", "How many came back?")}</span>
                  <span className="flex items-center gap-1">
                    <button type="button" className={step} disabled={saving || n <= 0} onClick={() => set(n - 1)} aria-label={t("أقل", "Fewer")} data-testid={`delivery-return-minus-${l.index}`}><Minus className="h-4 w-4" /></button>
                    <span className="w-12 text-center text-sm font-bold ltr-num" data-testid={`delivery-return-count-${l.index}`}>{n} / {l.out}</span>
                    <button type="button" className={step} disabled={saving || n >= l.out} onClick={() => set(n + 1)} aria-label={t("أكثر", "More")} data-testid={`delivery-return-plus-${l.index}`}><Plus className="h-4 w-4" /></button>
                  </span>
                </span>
              </div>
            );
          })}
        </div>

        <div className="shrink-0 border-t border-border bg-muted/20 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3.5 sm:px-5 sm:pb-5">
          <dl className="mb-3.5 grid grid-cols-2 gap-2.5 text-center">
            <div className="rounded-2xl bg-background px-2 py-2.5 ring-1 ring-border">
              <dt className="text-xs text-muted-foreground">{t("بترجع للمخزون", "Back into stock")}</dt>
              <dd className="mt-1 text-base font-bold leading-tight" data-testid="delivery-return-pieces">{plan && plan.pieces > 0 ? pieceCount(plan.pieces, ar) : t("ولا قطعة", "None")}</dd>
            </div>
            <div className="rounded-2xl bg-background px-2 py-2.5 ring-1 ring-border">
              <dt className="text-xs text-muted-foreground">{!delivery ? t("بترجع للزبونة", "Goes back to the customer") : !plan || plan.whole ? t("بتنشال من المبيعات", "Leaves the sales") : t("بضل على الفاتورة", "Stays on the invoice")}</dt>
              <dd className="mt-1 text-base font-bold leading-tight" data-testid="delivery-return-money"><span className="ltr-num">{money(!plan ? 0 : !delivery || plan.whole ? plan.amount : plan.remaining)}</span></dd>
            </div>
          </dl>
          {!delivery && plan && parseFloat(plan.amount) > 0 && posMethod(invoice) !== "cash" && (
            <div className="-mt-1.5 mb-3.5">
              <BackBy order={invoice} cash={inCash} ar={ar} onChange={setInCash} />
              {posMethod(invoice) === "split" && byCard > 0 && <p className="mt-2 text-center text-xs text-muted-foreground" data-testid="return-by-card">{t("منها", "of it")} <span className="ltr-num font-semibold">{money(byCard)}</span> {t("عالبطاقة", "to the card")}</p>}
            </div>
          )}
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={confirm}
              disabled={!plan || saving}
              className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl px-4 text-[15px] font-bold text-white transition-colors disabled:opacity-45 ${delivery && plan?.whole ? "bg-red-600 hover:bg-red-700" : "bg-orange-600 hover:bg-orange-700"}`}
              data-testid="button-confirm-delivery-return"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {!plan ? t("اختار شو رجع", "Choose what came back") : plan.whole && delivery ? t("إلغاء الطلب", "Cancel the order") : plan.pieces === 0 ? t("شيلها من المبيعات", "Take it out of the sales") : t(`ترجيع ${pieceCount(plan.pieces, true)}`, `Take back ${pieceCount(plan.pieces, false)}`)}
            </button>
            {/* "رجوع", never "إلغاء": next to "cancel the order" that word would say two things. */}
            <button type="button" onClick={onClose} disabled={saving} className="h-12 rounded-2xl border border-border bg-background px-5 text-sm font-semibold transition-colors hover:bg-muted">{t("رجوع", "Back")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** On the invoice: that it came back, or what came back of it, with the way to undo the last one. */
export function PieceReturnNote({ order, products, ar, onDone }: { order: any; products: Product[]; ar: boolean; onDone: (updated: any) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const t = (a: string, e: string) => (ar ? a : e);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const revision = invoiceRevision(order);
  useEffect(() => setAsking(false), [order?.id, revision]);
  const events = standingReturns(order);
  // Taken in by the returns button of before: noted beside the invoice, with nothing to undo from here.
  const before = invoiceLines(order).filter((l) => l.returned > 0);
  if (events.length === 0 && before.length === 0) return null;
  const delivery = isDeliverySale(order);
  const last = events.at(-1);
  const parts = events.filter((e) => !e.whole);
  const missing = events.flatMap(leftOut);

  const undo = async () => {
    setSaving(true);
    try {
      const updated = await send(order, "return/undo", {}, ar);
      toast({ title: last?.whole ? t(`${delivery ? "الطلب" : "الفاتورة"} #${order.id} ${delivery ? "رجع" : "رجعت"} للمبيعات`, `#${order.id} counts again`) : t(`القطع رجعت على الفاتورة #${order.id}`, `The pieces are on invoice #${order.id} again`) });
      onDone(updated);
    } catch (err: any) {
      toast({ title: t("ما زبط التراجع", "It could not be undone"), description: err?.message, variant: "destructive" });
      qc.invalidateQueries({ queryKey: ["/api/pos/orders"] });
    } finally {
      setSaving(false);
    }
  };
  const undoing = asking ? (
    <div className="mt-3 rounded-xl bg-background p-3 ring-1 ring-border" data-testid="delivery-return-undo-ask">
      <p className="text-sm leading-relaxed">{t("القطع بتنخصم من المخزون مرة ثانية. متأكد؟", "The pieces go out of stock again. Are you sure?")}</p>
      <div className="mt-2.5 flex gap-2">
        <button type="button" onClick={undo} disabled={saving} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-foreground px-3 text-sm font-bold text-background disabled:opacity-60" data-testid="button-confirm-undo-delivery-return">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("متأكد", "Yes")}
        </button>
        <button type="button" onClick={() => setAsking(false)} disabled={saving} className="h-11 rounded-xl border border-border px-5 text-sm font-semibold">{t("لا", "No")}</button>
      </div>
    </div>
  ) : (
    <button type="button" onClick={() => setAsking(true)} className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-background px-3.5 text-[13px] font-semibold transition-colors hover:bg-muted" data-testid="button-undo-delivery-return">
      <RotateCcw className="h-4 w-4" />
      {last?.whole && delivery ? t("تراجع عن الإلغاء", "Undo the cancellation") : t("تراجع عن الترجيع", "Undo this return")}
    </button>
  );

  return (
    <div className="m-4 mb-2 space-y-2.5">
      {last?.whole && isPosCancelled(order) && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 dark:border-red-900 dark:bg-red-950/25" data-testid="delivery-cancelled-note">
          <p className="flex items-center gap-2 text-[15px] font-bold text-red-700 dark:text-red-300"><Undo2 className="h-4 w-4 shrink-0" />{delivery ? t("الطلب رجع وانلغى", "It came back and was cancelled") : t("الفاتورة رجعت كلها", "Everything on it was returned")}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-foreground/75">
            {delivery ? t("مش محسوب بالمبيعات والأرباح.", "It counts in no sales or profit.") : <>{t("مش محسوبة بالمبيعات والأرباح. رجع للزبونة", "It counts in no sales or profit. Given back:")} <span className="ltr-num font-semibold">{money(last.amount)}</span></>}
          </p>
          <p className="mt-1 text-xs text-muted-foreground"><span className="ltr-num">{when(last.at)}</span>{last.byName && <> · <bdi>{last.byName}</bdi></>}</p>
          {undoing}
        </div>
      )}
      {parts.length + before.length > 0 && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50/60 p-3.5 dark:border-orange-900 dark:bg-orange-950/15" data-testid="delivery-part-back-note">
          <p className="flex items-center gap-2 text-sm font-bold text-orange-800 dark:text-orange-200"><Undo2 className="h-4 w-4 shrink-0" />{delivery ? t("رجع من هالطلب", "Came back from this order") : t("رجع من هالفاتورة", "Returned from this invoice")}</p>
          {parts.map((event, i) => (
            <div key={i} className="mt-2.5 space-y-2">
              {event.items.map((it, k) => (
                <div key={k} className="flex items-center gap-2.5 rounded-xl bg-background p-2 ring-1 ring-orange-200/70 dark:ring-orange-900">
                  <Thumb src={photoOf(it, products)} className="h-11 w-11" />
                  <PieceText line={it} ar={ar} />
                  <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-bold text-orange-800 ltr-num dark:bg-orange-900 dark:text-orange-100">× {it.quantity}</span>
                </div>
              ))}
              <p className="text-xs text-muted-foreground"><span className="ltr-num">{when(event.at)}</span>{event.byName && <> · <bdi>{event.byName}</bdi></>} · {delivery ? t("نزل عن الفاتورة", "off the invoice") : t("رجع للزبونة", "given back")} <span className="ltr-num">{money(event.amount)}</span></p>
            </div>
          ))}
          {before.map((l) => (
            <div key={`before-${l.index}`} className="mt-2 flex items-center gap-2.5 rounded-xl bg-background p-2 ring-1 ring-orange-200/70 dark:ring-orange-900">
              <Thumb src={photoOf(l.line, products)} className="h-11 w-11" />
              <PieceText line={l.line} ar={ar} />
              <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-bold text-orange-800 ltr-num dark:bg-orange-900 dark:text-orange-100">× {l.returned}</span>
            </div>
          ))}
          {last && !last.whole && undoing}
        </div>
      )}
      {missing.length > 0 && (
        <p className="flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-[13px] leading-relaxed text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="delivery-return-missing">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t("ما رجعت للمخزون لأن المنتج أو لونه انحذف. زيدها بإيدك:", "Not back in stock because the product or its colour was deleted. Add by hand:")} {missing.map((it) => [itemName(it.name ?? "", it.productId), it.size, it.color].filter(Boolean).join(" · ")).join(ar ? "، " : ", ")}</span>
        </p>
      )}
    </div>
  );
}

/** The latest deliveries, by what is in them, to pick the one that came back. */
export function DeliveryPickList({ orders, products, ar, onPick }: { orders: any[]; products: Product[]; ar: boolean; onPick: (order: any) => void }) {
  const Next = ar ? ChevronLeft : ChevronRight;
  return (
    <div data-testid="delivery-pick-list">
      <p className="mb-2.5 flex items-center gap-2 text-sm font-bold"><Truck className="h-4 w-4 text-orange-600" />{ar ? "رجع طلب توصيل؟ اختاره من هون" : "A delivery came back? Pick it here"}</p>
      <div className="max-h-[46dvh] space-y-2 overflow-y-auto overscroll-contain pe-0.5">
        {orders.map((order) => {
          const items: any[] = Array.isArray(order.items) ? order.items : [];
          const first = items[0];
          return (
            <button
              key={order.id}
              type="button"
              onClick={() => onPick(order)}
              className="flex w-full items-center gap-3 rounded-2xl border border-border p-2.5 text-start transition-colors hover:bg-muted/50 active:bg-muted"
              data-testid={`delivery-pick-${order.id}`}
            >
              <Thumb src={first ? photoOf(first, products) : ""} className="h-14 w-14" />
              <span className="min-w-0 flex-1">
                {/* The size first: it is what tells two pairs of one model apart, and a long name can't push it out. */}
                {items.slice(0, 2).map((it, i) => (
                  <span key={i} className="mb-1 flex min-w-0 items-center gap-1.5 text-[13px] font-semibold leading-snug">
                    {it.size && <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs font-bold ltr-num">{it.size}</span>}
                    <span className="truncate">{itemName(it.name, idOf(it)) || `#${idOf(it)}`}</span>
                  </span>
                ))}
                <span className="block text-xs text-muted-foreground">
                  {items.length > 2 && <span className="font-semibold">+{items.length - 2} · </span>}
                  <span className="ltr-num">#{order.id} · {when(order.createdAt ?? order.created_at)}</span>
                </span>
              </span>
              <span className="shrink-0 text-sm font-bold ltr-num">{money(order.totalAmount ?? order.total_amount)}</span>
              <Next className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
