import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, isSameMonth, isToday, isYesterday } from "date-fns";
import { HandCoins, Loader2, WifiOff, X } from "lucide-react";
import { mayCancelWithdrawal, withdrawalAmount, type Withdrawal } from "@shared/withdrawals";
import { useOutsidePress } from "@/hooks/use-outside-press";
import { useToast } from "@/hooks/use-toast";
import { ensureOnline, isNetworkError, isTimeoutError, timeoutSignal } from "@/lib/connection";
import { dropWithdrawal, keepWithdrawal, newClientRef, useOfflineQueue, type QueuedWithdrawal } from "@/lib/offline-pos";
import { enters, entersInto } from "@/lib/enterKey";
import { typedAmount } from "@/lib/typedAmount";

/**
 * Cash taken out of the till's drawer, by an employee or the admin: how much, and what for if it is said. The
 * cash count takes it off what the drawer should hold, and names it. One written by mistake is cancelled here.
 * With no connection it is kept on the till and sent later (lib/offline-pos.ts). The rules: shared/withdrawals.ts.
 */

const KEY = ["/api/pos/withdrawals"];
/** `waiting`: on this till only, not on the server yet. */
export type TakenOut = Withdrawal & { waiting?: boolean };

/** Everything that was taken out, newest first: what the server has, and what still waits on this till. */
export function useWithdrawals(enabled = true) {
  const { data = [], isLoading, isError, refetch } = useQuery<Withdrawal[]>({ queryKey: KEY, staleTime: 30_000, enabled });
  const queued = useOfflineQueue((s) => s.withdrawals);
  const list = useMemo(() => allTaken(data, queued), [data, queued]);
  return { list, loading: isLoading, failed: isError, refetch };
}

export function allTaken(sent: Withdrawal[], queued: QueuedWithdrawal[]): TakenOut[] {
  const there = new Set(sent.map((w) => w.clientRef));
  const waiting = queued.filter((w) => !there.has(w.clientRef)).map((w, i): TakenOut => ({
    id: -1 - i, amount: w.amount, reason: w.reason, byId: w.byId ?? null, byName: w.byName ?? null, createdAt: w.takenAt,
    cancelledAt: null, cancelledBy: null, clientRef: w.clientRef, waiting: true,
  }));
  return [...waiting, ...sent].sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
}

type Days = "today" | "yesterday" | "month" | "all";
const DAYS: { key: Days; ar: string; en: string; has: (at: Date) => boolean }[] = [
  { key: "today", ar: "اليوم", en: "Today", has: isToday },
  { key: "yesterday", ar: "أمس", en: "Yesterday", has: isYesterday },
  { key: "month", ar: "هذا الشهر", en: "This month", has: (at) => isSameMonth(at, new Date()) },
  { key: "all", ar: "الكل", en: "All", has: () => true },
];

/** What cash is taken out for most: a press writes it in the reason, another takes it back. */
const USUAL: { ar: string; en: string }[] = [
  { ar: "أكل", en: "Food" },
  { ar: "مشروبات", en: "Drinks" },
  { ar: "بضاعة", en: "Goods" },
  { ar: "شحن", en: "Shipping" },
];

const label = "mb-1.5 block text-xs font-semibold text-muted-foreground";
const small = "flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border px-3 text-[13px] font-semibold transition-colors active:scale-[0.98] disabled:opacity-50";

export function CashWithdrawals({ ar, user, userName, lifted, onClose, onTaken }: {
  ar: boolean;
  user: { id: number; role: string };
  /** The name he signs in to the till with. */
  userName: string;
  /** The till's keyboard is on the screen: the window makes room above it. */
  lifted: boolean;
  onClose: () => void;
  /** It is written down. `waiting`: on this till, until the connection is back. */
  onTaken: (amount: number, reason: string, waiting: boolean) => void;
}) {
  const t = (a: string, e: string) => (ar ? a : e);
  const qc = useQueryClient();
  const { toast } = useToast();
  const isAdmin = user.role === "admin";
  const { list, loading, failed, refetch } = useWithdrawals();
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const amountRef = useRef<HTMLInputElement>(null), reasonRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [days, setDays] = useState<Days>("today");
  // The one whose cancelling is being asked about, and the one that is being cancelled.
  const [asked, setAsked] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const amount = withdrawalAmount(typed);
  const has = DAYS.find((d) => d.key === days)!.has;
  const shown = useMemo(() => list.filter((w) => w.createdAt != null && has(new Date(w.createdAt))), [list, has]);
  const total = shown.reduce((sum, w) => sum + (w.cancelledAt ? 0 : Number(w.amount) || 0), 0);
  const offline = (err: unknown) => isNetworkError(err) || isTimeoutError(err);

  const take = async () => {
    if (amount === null || saving) return;
    setSaving(true);
    const w: QueuedWithdrawal = {
      clientRef: newClientRef(), amount: amount.toFixed(2), reason: reason.trim() || null,
      takenAt: new Date().toISOString(), byId: user.id, byName: userName || undefined,
    };
    // Kept here with its own mark: if the server did get it, sending it again changes nothing.
    const keep = async () => {
      await keepWithdrawal(w);
      onTaken(amount, reason.trim(), true);
    };
    try {
      if (!(await ensureOnline())) return await keep();
      const { clientRef, reason: said } = w;
      const res = await fetch(KEY[0], {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", signal: timeoutSignal(15000),
        body: JSON.stringify({ clientRef, reason: said, amount: w.amount }),
      });
      if (!res.ok) throw new Error(res.status === 401 ? "signed_out" : "failed");
      await qc.invalidateQueries({ queryKey: KEY });
      onTaken(amount, reason.trim(), false);
    } catch (err: any) {
      if (offline(err)) return await keep();
      toast({
        title: t("لم يُسجَّل السحب", "Not saved"),
        description: err?.message === "signed_out" ? t("يرجى تسجيل الدخول من جديد.", "Please sign in again.") : t("يرجى المحاولة مرة أخرى.", "Please try again."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (w: TakenOut) => {
    if (cancelling) return;
    setCancelling(true);
    try {
      if (w.waiting && w.clientRef) await dropWithdrawal(w.clientRef);
      else {
        const res = await fetch(`${KEY[0]}/${w.id}/cancel`, { method: "POST", credentials: "include", signal: timeoutSignal(15000) });
        if (!res.ok) throw new Error(res.status === 403 ? "admin_only" : "failed");
        await qc.invalidateQueries({ queryKey: KEY });
      }
      setAsked(null);
    } catch (err: any) {
      toast({
        title: t("لم يُلغَ السحب", "Not cancelled"),
        description: offline(err) ? t("لا يوجد اتصال بالإنترنت. أعد المحاولة عند عودته.", "No connection. Try again when it is back.")
          : err?.message === "admin_only" ? t("إلغاء هذا السحب متاح للمدير فقط.", "Only an admin can cancel this one.")
          : t("يرجى المحاولة مرة أخرى.", "Please try again."),
        variant: "destructive",
      });
    } finally {
      setCancelling(false);
    }
  };

  // Beside what was typed, never instead of it.
  const said = reason.split(/[،,]/).map((part) => part.trim()).filter(Boolean);
  const pressUsual = (word: string) => setReason((said.includes(word) ? said.filter((part) => part !== word) : [...said, word]).join(ar ? "، " : ", "));

  const outside = useOutsidePress(() => { if (!saving && !typed) onClose(); });

  const row = (w: TakenOut) => {
    const key = w.clientRef ?? String(w.id), at = new Date(w.createdAt!);
    return (
      <li key={key} className="flex items-center gap-3 px-4 py-3" data-testid={`withdrawal-${w.id}`} data-cancelled={!!w.cancelledAt}>
        <div className={`min-w-0 flex-1 ${w.cancelledAt ? "opacity-55" : ""}`}>
          <p className="flex items-baseline gap-2">
            <span className={`shrink-0 text-base font-extrabold ltr-num ${w.cancelledAt ? "line-through" : ""}`}>₪{(Number(w.amount) || 0).toFixed(2)}</span>
            {w.reason && <bdi className="min-w-0 truncate text-sm font-medium" title={w.reason}>{w.reason}</bdi>}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {w.byName && <bdi>{w.byName}</bdi>}
            <span className="ltr-num">{format(at, isToday(at) ? "hh:mm a" : "yyyy-MM-dd hh:mm a")}</span>
            {w.waiting && <span className="font-semibold text-amber-700 dark:text-amber-400">· {t("بانتظار الإرسال", "Waiting to be sent")}</span>}
            {w.cancelledAt && <span className="font-semibold text-red-700 dark:text-red-400">· {t("ملغى", "Cancelled")}{w.cancelledBy && w.cancelledBy !== w.byName && <> (<bdi>{w.cancelledBy}</bdi>)</>}</span>}
          </p>
        </div>
        {mayCancelWithdrawal(w, user) && (asked === key ? (
          <>
            <button type="button" onClick={() => void cancel(w)} disabled={cancelling} className={`${small} border-red-600 bg-red-600 text-white`} data-testid={`button-withdrawal-cancel-yes-${w.id}`}>{cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : t("تأكيد الإلغاء", "Yes, cancel it")}</button>
            <button type="button" onClick={() => setAsked(null)} disabled={cancelling} className={`${small} border-border bg-background hover:bg-muted`} data-testid={`button-withdrawal-cancel-no-${w.id}`}>{t("تراجع", "No")}</button>
          </>
        ) : (
          <button type="button" onClick={() => setAsked(key)} className={`${small} border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground`} data-testid={`button-withdrawal-cancel-${w.id}`}>{t("إلغاء", "Cancel")}</button>
        ))}
      </li>
    );
  };

  return (
    <div className={`fixed inset-0 z-[70] flex justify-center bg-black/60 p-2 sm:p-4 ${lifted ? "items-start" : "items-start sm:items-center"}`} {...outside} data-testid="withdrawals-backdrop">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("سحوبات", "Withdrawals")}
        className={`flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl ${lifted ? "max-h-[max(11rem,calc(100dvh-25.5rem))] max-w-xl" : "max-h-[96dvh] max-w-4xl"}`}
        onClick={(e) => e.stopPropagation()}
        dir={ar ? "rtl" : "ltr"}
        data-testid="withdrawals"
      >
        <div className={`flex shrink-0 items-center justify-between gap-3 border-b border-border pe-2 ps-4 ${lifted ? "h-11" : "h-14"}`}>
          <h3 className="flex min-w-0 items-center gap-2 text-base font-bold"><HandCoins className="h-[18px] w-[18px] shrink-0" />{t("سحوبات", "Withdrawals")}</h3>
          <button type="button" onClick={onClose} disabled={saving} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label={t("إغلاق", "Close")} data-testid="button-withdrawals-close"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain md:flex-row md:overflow-hidden">
          <form className={`shrink-0 space-y-4 p-4 md:overflow-y-auto md:overscroll-contain ${lifted ? "w-full" : "md:w-[21rem]"}`} data-pad="end" onSubmit={(e) => e.preventDefault()}>
            <label className="block">
              <span className={label}>{t("المبلغ", "Amount")}</span>
              <span className="flex h-16 items-center gap-2 rounded-2xl border-2 border-border bg-background px-4 focus-within:border-foreground" dir="ltr">
                <span className="text-xl font-bold text-muted-foreground">₪</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={typed}
                  onChange={(e) => setTyped(typedAmount(e.target.value).slice(0, 9))}
                  onKeyDown={amount === null ? undefined : entersInto(reasonRef)}
                  enterKeyHint="next"
                  ref={amountRef}
                  placeholder="0"
                  autoComplete="off"
                  autoFocus
                  aria-label={t("المبلغ", "Amount")}
                  className="w-0 min-w-0 flex-1 bg-transparent text-end !text-3xl font-extrabold tabular-nums outline-none placeholder:text-muted-foreground/40"
                  data-testid="input-withdrawal-amount"
                />
              </span>
            </label>
            <div>
              <label className="block">
                <span className={label}>{t("السبب (اختياري)", "What for (optional)")}</span>
                <input
                  ref={reasonRef}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  onKeyDown={amount === null ? entersInto(amountRef) : enters(() => void take())}
                  enterKeyHint="done"
                  maxLength={200}
                  autoComplete="off"
                  className="h-12 w-full rounded-xl border-2 border-border bg-background px-3.5 text-base outline-none focus:border-foreground"
                  data-testid="input-withdrawal-reason"
                />
              </label>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {USUAL.map((usual) => {
                  const word = ar ? usual.ar : usual.en, on = said.includes(word);
                  return (
                    <button key={usual.en} type="button" onClick={() => pressUsual(word)} aria-pressed={on} className={`h-10 whitespace-nowrap rounded-full border text-[13px] font-semibold transition-colors active:scale-[0.98] ${on ? "border-foreground bg-foreground text-background" : "border-border bg-background hover:border-foreground/40"}`} data-testid={`button-withdrawal-usual-${usual.en.toLowerCase()}`}>{word}</button>
                  );
                })}
              </div>
            </div>
            <button type="button" onClick={() => void take()} disabled={amount === null || saving} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-foreground px-5 text-base font-bold text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30" data-testid="button-withdraw">
              {saving && <Loader2 className="h-5 w-5 animate-spin" />}
              {t("تسجيل السحب", "Save")}
            </button>
          </form>

          {!lifted && (
            <section className="flex min-h-56 min-w-0 flex-col border-t border-border bg-muted/20 md:min-h-[22rem] md:flex-1 md:border-s md:border-t-0">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                {isAdmin ? (
                  <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
                    {DAYS.map((d) => (
                      <button key={d.key} type="button" onClick={() => setDays(d.key)} aria-pressed={days === d.key} className={`h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition-colors ${days === d.key ? "border-foreground bg-foreground text-background" : "border-border bg-background hover:border-foreground/40"}`} data-testid={`button-withdrawal-days-${d.key}`}>{ar ? d.ar : d.en}</button>
                    ))}
                  </div>
                ) : (
                  <h4 className="text-sm font-bold">{t("سحوبات اليوم", "Taken out today")}</h4>
                )}
                {total > 0 && <span className="text-lg font-extrabold ltr-num" data-testid="text-withdrawals-total">₪{total.toFixed(2)}</span>}
              </div>
              {shown.length > 0 ? (
                <ul className="min-h-0 flex-1 divide-y divide-border md:overflow-y-auto md:overscroll-contain" data-testid="withdrawal-list">{shown.map(row)}</ul>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm font-medium text-muted-foreground" data-testid="withdrawals-empty">
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : failed ? (
                    <>
                      <WifiOff className="h-5 w-5" />
                      <span>{t("تعذّر تحميل السحوبات. تأكد من الاتصال بالإنترنت.", "The list couldn't be loaded. Check the connection.")}</span>
                      <button type="button" onClick={() => void refetch()} className={`${small} border-border bg-background text-foreground hover:bg-muted`}>{t("إعادة المحاولة", "Try again")}</button>
                    </>
                  ) : t("لا توجد سحوبات", "Nothing was taken out")}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
