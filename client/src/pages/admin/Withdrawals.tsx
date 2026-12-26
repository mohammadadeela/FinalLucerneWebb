import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HandCoins, Loader2, WifiOff } from "lucide-react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useLanguage } from "@/i18n";
import { counted } from "@/lib/counted";
import { dayInShop, takerOf, takers, type Withdrawal } from "@shared/withdrawals";

/**
 * The cash that employees and admins took out of the till's drawer: who, how much, what for and when, with the sum of
 * each and the ones that were cancelled. It is written down at the till (components/pos/CashWithdrawals.tsx).
 */

const ZONE = "Asia/Hebron";
const money = (n: number) => `₪${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const sum = (list: Withdrawal[]) => list.reduce((all, w) => all + (w.cancelledAt ? 0 : Number(w.amount) || 0), 0);
/** The day before a day of the calendar. */
const dayBefore = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

type Period = "today" | "yesterday" | "month" | "all" | "range";
const PERIODS: { key: Period; ar: string; en: string }[] = [
  { key: "today", ar: "اليوم", en: "Today" },
  { key: "yesterday", ar: "أمس", en: "Yesterday" },
  { key: "month", ar: "هذا الشهر", en: "This month" },
  { key: "all", ar: "الكل", en: "All" },
  { key: "range", ar: "فترة محددة", en: "Dates" },
];

export default function Withdrawals() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const t = (a: string, e: string) => (ar ? a : e);
  // Asked again every minute: one that is taken now shows while the page is open.
  const { data = [], isLoading, isError, refetch } = useQuery<Withdrawal[]>({ queryKey: ["/api/pos/withdrawals"], staleTime: 0, refetchInterval: 60_000 });

  const today = dayInShop(new Date());
  const [period, setPeriod] = useState<Period>("month");
  const [dates, setDates] = useState({ from: `${today.slice(0, 8)}01`, to: today });
  const [who, setWho] = useState<string | null>(null);

  const [from, to] =
    period === "today" ? [today, today]
    : period === "yesterday" ? [dayBefore(today), dayBefore(today)]
    : period === "month" ? [`${today.slice(0, 8)}01`, today]
    : period === "range" ? [dates.from, dates.to]
    : ["", ""];
  const inPeriod = useMemo(
    () => data.map((w) => ({ ...w, day: w.createdAt ? dayInShop(new Date(w.createdAt)) : "" })).filter((w) => (!from || w.day >= from) && (!to || w.day <= to)),
    [data, from, to],
  );
  const people = useMemo(() => takers(inPeriod), [inPeriod]);
  const chosen = people.some((p) => p.key === who) ? who : null;
  const days = useMemo(() => {
    const all = new Map<string, typeof inPeriod>();
    for (const w of inPeriod) if (!chosen || takerOf(w) === chosen) all.set(w.day, [...(all.get(w.day) ?? []), w]);
    return [...all];
  }, [inPeriod, chosen]);

  const say = (options: Intl.DateTimeFormatOptions, at: Date, timeZone = ZONE) => new Intl.DateTimeFormat(ar ? "ar-u-nu-latn" : "en-GB", { timeZone, ...options }).format(at);
  const clock = (at: Date) => say({ hour: "2-digit", minute: "2-digit", hour12: true }, at);
  const dayName = (day: string) => say({ weekday: "long", day: "numeric", month: "long", year: "numeric" }, new Date(`${day}T12:00:00Z`), "UTC");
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
        className={`min-w-0 rounded-2xl border p-4 text-start transition-colors ${on ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:border-foreground/40"}`}
        data-testid={key ? `card-taker-${key}` : "card-taker-all"}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <bdi className="truncate text-sm font-semibold">{name}</bdi>
          {role && <span className={`shrink-0 text-xs ${on ? "text-background/70" : "text-muted-foreground"}`}>{role}</span>}
        </span>
        <span className="mt-2 block text-xl font-bold ltr-num sm:text-2xl">{money(total)}</span>
        <span className={`mt-0.5 block text-xs ${on ? "text-background/70" : "text-muted-foreground"}`}>{times(count)}</span>
      </button>
    );
  };

  const row = (w: Withdrawal) => {
    const off = w.cancelledAt ? new Date(w.cancelledAt) : null, role = roleName(w.byRole);
    return (
      <li key={w.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3.5 sm:grid-cols-[5.5rem_minmax(0,13rem)_minmax(0,1fr)_auto] sm:px-5" data-testid={`withdrawal-row-${w.id}`} data-cancelled={!!off}>
        <span className="order-3 text-xs tabular-nums text-muted-foreground sm:order-none sm:text-sm">{w.createdAt && clock(new Date(w.createdAt))}</span>
        <span className="order-1 flex min-w-0 items-baseline gap-2 sm:order-none">
          <bdi className="truncate text-sm font-semibold">{w.byName || "—"}</bdi>
          {role && <span className="shrink-0 text-xs text-muted-foreground">{role}</span>}
        </span>
        <span className="order-4 col-span-2 min-w-0 text-sm sm:order-none sm:col-span-1">
          {w.reason ? <bdi className="break-words">{w.reason}</bdi> : <span className="text-muted-foreground">{t("بدون سبب", "No reason given")}</span>}
          {off && (
            <span className="block text-xs font-medium text-red-700 dark:text-red-400">
              {w.cancelledBy ? <>{t("ألغاه", "Cancelled by")} <bdi>{w.cancelledBy}</bdi></> : t("ملغى", "Cancelled")}
              {" · "}
              {dayInShop(off) !== (w.createdAt ? dayInShop(new Date(w.createdAt)) : "") && `${say({ day: "numeric", month: "long" }, off)}، `}
              {clock(off)}
            </span>
          )}
        </span>
        <span className={`order-2 text-end text-base font-bold ltr-num sm:order-none ${off ? "text-muted-foreground line-through" : ""}`}>{money(Number(w.amount) || 0)}</span>
      </li>
    );
  };

  const dateField = (end: "from" | "to", name: string) => (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      {name}
      <input
        type="date"
        value={dates[end]}
        max={today}
        onChange={(e) => setDates({ ...dates, [end]: e.target.value })}
        className="h-10 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-foreground"
        data-testid={`input-withdrawals-${end}`}
      />
    </label>
  );

  return (
    <AdminLayout>
      <AdminPageHeader
        title={t("السحوبات", "Withdrawals")}
        description={t("النقد المسحوب من صندوق نقطة البيع.", "Cash taken out of the POS drawer.")}
        icon={HandCoins}
        iconGradient="from-amber-500 to-orange-600"
        testId="text-withdrawals-title"
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPeriod(p.key)}
            aria-pressed={period === p.key}
            className={`h-10 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors ${period === p.key ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:border-foreground/40"}`}
            data-testid={`button-withdrawals-${p.key}`}
          >
            {ar ? p.ar : p.en}
          </button>
        ))}
        {period === "range" && <div className="flex flex-wrap items-center gap-3">{dateField("from", t("من", "From"))}{dateField("to", t("إلى", "To"))}</div>}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : isError ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-5 py-14 text-center text-sm text-muted-foreground">
          <WifiOff className="h-5 w-5" />
          {t("تعذّر تحميل السحوبات. تأكد من الاتصال بالإنترنت.", "The withdrawals couldn't be loaded. Check the connection.")}
          <button type="button" onClick={() => void refetch()} className="h-10 rounded-xl border border-border bg-background px-4 font-semibold text-foreground transition-colors hover:bg-muted">{t("إعادة المحاولة", "Try again")}</button>
        </div>
      ) : days.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-5 py-14 text-center text-sm text-muted-foreground" data-testid="withdrawals-none">{t("لا توجد سحوبات في هذه الفترة.", "Nothing was taken out in this period.")}</p>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" data-testid="withdrawal-sums">
            {sumCard(null, t("المجموع", "Total"), "", sum(inPeriod), inPeriod.filter((w) => !w.cancelledAt).length)}
            {people.map((p) => sumCard(p.key, p.name || "—", roleName(p.role), p.total, p.count))}
          </div>
          {days.map(([day, list]) => (
            <section key={day} data-testid={`withdrawals-day-${day}`}>
              <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                <h2 className="text-sm font-semibold">{day && dayName(day)}</h2>
                <span className="text-sm font-bold ltr-num text-muted-foreground">{money(sum(list))}</span>
              </div>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{list.map(row)}</ul>
            </section>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}
