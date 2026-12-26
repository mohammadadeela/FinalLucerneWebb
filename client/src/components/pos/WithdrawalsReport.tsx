import { useMemo, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { ChevronDown, HandCoins, Loader2, WifiOff } from "lucide-react";
import type { TakenOut } from "@/components/pos/CashWithdrawals";
import { counted } from "@/lib/counted";
import { takerOf, takers } from "@shared/withdrawals";

/**
 * In the till's statistics, for the admin: the cash that employees and admins took out of the drawer. Who, how much,
 * what for and when, with the sum of each, and the ones that were cancelled. Closed it is one line, with today's sum.
 */

const money = (n: number) => `₪${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const withdrawnSum = (list: TakenOut[]) => list.reduce((all, w) => all + (w.cancelledAt ? 0 : Number(w.amount) || 0), 0);
const dayOf = (at: TakenOut["createdAt"]) => (at ? format(new Date(at), "yyyy-MM-dd") : "");

export function WithdrawalsReport({ ar, list, today, dates, loading, failed, onOpen }: {
  ar: boolean;
  /** Of the dates that are chosen, newest first. */
  list: TakenOut[];
  /** Today's sum. */
  today: number;
  /** The till's own choice of dates. */
  dates: ReactNode;
  loading: boolean;
  failed: boolean;
  /** Opened, or to be tried again: the list is read anew. */
  onOpen: () => void;
}) {
  const t = (a: string, e: string) => (ar ? a : e);
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<string | null>(null);

  const people = useMemo(() => takers(list), [list]);
  const chosen = people.some((p) => p.key === who) ? who : null;
  const days = useMemo(() => {
    const all = new Map<string, TakenOut[]>();
    for (const w of list) if (!chosen || takerOf(w) === chosen) all.set(dayOf(w.createdAt), [...(all.get(dayOf(w.createdAt)) ?? []), w]);
    return [...all];
  }, [list, chosen]);

  const say = (options: Intl.DateTimeFormatOptions, at: Date) => new Intl.DateTimeFormat(ar ? "ar-u-nu-latn" : "en-GB", options).format(at);
  const clock = (at: Date) => say({ hour: "2-digit", minute: "2-digit", hour12: true }, at);
  const times = (n: number) => (ar ? counted(n, "سحب واحد", "سحبان", "سحوبات").replace(/^(\d+) سحب واحد$/, "$1 سحباً") : `${n} ${n === 1 ? "withdrawal" : "withdrawals"}`);
  const roleName = (role: string | null | undefined) => (role === "admin" ? t("مدير", "Admin") : role === "employee" ? t("موظف", "Employee") : "");

  /** One person's sum, or everybody's. Pressed, the list is his. */
  const sumCard = (key: string | null, name: ReactNode, role: string, total: number, count: number) => {
    const on = chosen === key;
    return (
      <button
        key={key ?? "all"}
        type="button"
        onClick={() => setWho(on ? null : key)}
        aria-pressed={on}
        className={`min-w-0 rounded-xl border p-3.5 text-start transition-colors ${on ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground/40"}`}
        data-testid={key ? `card-taker-${key}` : "card-taker-all"}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <bdi className="truncate text-sm font-semibold">{name}</bdi>
          {role && <span className={`shrink-0 text-xs ${on ? "text-background/70" : "text-muted-foreground"}`}>{role}</span>}
        </span>
        <span className="mt-1.5 block text-xl font-bold ltr-num">{money(total)}</span>
        <span className={`mt-0.5 block text-xs ${on ? "text-background/70" : "text-muted-foreground"}`}>{times(count)}</span>
      </button>
    );
  };

  const row = (w: TakenOut) => {
    const off = w.cancelledAt ? new Date(w.cancelledAt) : null, role = roleName(w.byRole);
    return (
      <li key={w.clientRef ?? w.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[5.5rem_minmax(0,13rem)_minmax(0,1fr)_auto]" data-testid={`withdrawal-row-${w.id}`} data-cancelled={!!off}>
        <span className="order-3 text-xs tabular-nums text-muted-foreground sm:order-none sm:text-sm">{w.createdAt && clock(new Date(w.createdAt))}</span>
        <span className="order-1 flex min-w-0 items-baseline gap-2 sm:order-none">
          <bdi className="truncate text-sm font-semibold">{w.byName || "—"}</bdi>
          {role && <span className="shrink-0 text-xs text-muted-foreground">{role}</span>}
        </span>
        <span className="order-4 col-span-2 min-w-0 text-sm sm:order-none sm:col-span-1">
          {w.reason ? <bdi className="break-words">{w.reason}</bdi> : <span className="text-muted-foreground">{t("بدون سبب", "No reason given")}</span>}
          {w.waiting && <span className="block text-xs font-medium text-amber-700 dark:text-amber-400">{t("بانتظار الإرسال", "Waiting to be sent")}</span>}
          {off && (
            <span className="block text-xs font-medium text-red-700 dark:text-red-400">
              {w.cancelledBy ? <>{t("ألغاه", "Cancelled by")} <bdi>{w.cancelledBy}</bdi></> : t("ملغى", "Cancelled")}
              {" · "}
              {dayOf(w.cancelledAt) !== dayOf(w.createdAt) && `${say({ day: "numeric", month: "long" }, off)}، `}
              {clock(off)}
            </span>
          )}
        </span>
        <span className={`order-2 text-end text-base font-bold ltr-num sm:order-none ${off ? "text-muted-foreground line-through" : ""}`}>{money(Number(w.amount) || 0)}</span>
      </li>
    );
  };

  return (
    <div className="border border-border rounded-xl overflow-hidden" data-testid="pos-withdrawals">
      <button
        type="button"
        onClick={() => { if (!open) onOpen(); setOpen(!open); }}
        aria-expanded={open}
        className={`w-full px-4 py-3 bg-muted/30 hover:bg-muted/50 transition-colors flex items-center justify-between gap-3 text-start ${open ? "border-b border-border" : ""}`}
        data-testid="button-toggle-pos-withdrawals"
      >
        <span className="font-semibold text-sm flex flex-wrap items-center gap-x-2">
          <HandCoins className="w-4 h-4" />
          {t("سحوبات نقطة البيع", "POS withdrawals")}
          {today > 0 && <span className="text-xs font-normal text-muted-foreground">({t("اليوم", "today")} <span className="ltr-num">{money(today)}</span>)</span>}
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-4 p-4">
          {dates}
          {days.length > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-5" data-testid="withdrawal-sums">
                {sumCard(null, t("المجموع", "Total"), "", withdrawnSum(list), list.filter((w) => !w.cancelledAt).length)}
                {people.map((p) => sumCard(p.key, p.name || "—", roleName(p.role), p.total, p.count))}
              </div>
              {days.map(([day, its]) => (
                <section key={day}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1">
                    <h4 className="text-sm font-semibold">{day && say({ weekday: "long", day: "numeric", month: "long", year: "numeric" }, new Date(`${day}T12:00:00`))}</h4>
                    <span className="text-sm font-bold ltr-num text-muted-foreground">{money(withdrawnSum(its))}</span>
                  </div>
                  <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">{its.map(row)}</ul>
                </section>
              ))}
            </>
          ) : loading ? (
            <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin text-muted-foreground" />
          ) : failed ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-muted-foreground">
              <WifiOff className="h-5 w-5" />
              {t("تعذّر تحميل السحوبات. تأكد من الاتصال بالإنترنت.", "The withdrawals couldn't be loaded. Check the connection.")}
              <button type="button" onClick={onOpen} className="h-10 rounded-xl border border-border bg-background px-4 font-semibold text-foreground transition-colors hover:bg-muted">{t("إعادة المحاولة", "Try again")}</button>
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground" data-testid="withdrawals-none">{t("لا توجد سحوبات في هذه الفترة.", "Nothing was taken out in this period.")}</p>
          )}
        </div>
      )}
    </div>
  );
}
