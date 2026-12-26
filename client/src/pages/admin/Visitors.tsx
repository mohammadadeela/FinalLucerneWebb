import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Radar, RefreshCw, Users, MousePointerClick, UserPlus, ShoppingBag, Bot, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useLanguage } from "@/i18n";

// Real visits to the shop and where they came from (see server/visitors.ts).

interface SourceRow { source: string; visits: number; visitors: number; paidVisits: number; productVisits: number; orders: number }
interface VisitorsReport {
  range: string;
  totals: { visits: number; visitors: number; newVisitors: number; returningVisitors: number; pageviews: number; productVisits: number; orders: number };
  previous: { visits: number; visitors: number };
  sources: SourceRow[];
  aiEngines: { name: string; visits: number; orders: number }[];
  referrers: { name: string; source: string; visits: number }[];
  daily: { day: string; total: number; bySource: Record<string, number> }[];
  landings: { path: string; visits: number }[];
  devices: { device: string; visits: number }[];
  countries: { country: string; visits: number }[];
  recent: { at: string; source: string; detail: string; paid: boolean; landing: string; device: string; country: string; pageviews: number; isNew: boolean; ordered: boolean }[];
}

const SOURCE_LABELS: Record<string, { ar: string; en: string }> = {
  ai: { ar: "الذكاء الاصطناعي", en: "AI assistants" },
  instagram: { ar: "إنستغرام", en: "Instagram" },
  facebook: { ar: "فيسبوك", en: "Facebook" },
  tiktok: { ar: "تيك توك", en: "TikTok" },
  whatsapp: { ar: "واتساب", en: "WhatsApp" },
  snapchat: { ar: "سناب شات", en: "Snapchat" },
  google: { ar: "جوجل", en: "Google" },
  search: { ar: "محركات بحث أخرى", en: "Other search engines" },
  social: { ar: "منصات أخرى", en: "Other social" },
  referral: { ar: "مواقع أخرى", en: "Other websites" },
  direct: { ar: "دخول مباشر", en: "Direct" },
};

// One fixed colour per source, in this stacking order; everything else is grey "Other".
const CHART_SOURCES = ["facebook", "ai", "google", "direct", "instagram"] as const;
const SOURCE_COLORS: Record<string, string> = {
  facebook: "#257de0",
  ai: "#f47230",
  google: "#00b894",
  direct: "#f2a600",
  instagram: "#ee7fac",
};
const OTHER_COLOR = "#9c9c9c";
const colorOf = (source: string): string => SOURCE_COLORS[source] || OTHER_COLOR;

const RANGES: { value: string; ar: string; en: string }[] = [
  { value: "today", ar: "اليوم", en: "Today" },
  { value: "7", ar: "آخر 7 أيام", en: "Last 7 days" },
  { value: "30", ar: "آخر 30 يوماً", en: "Last 30 days" },
  { value: "90", ar: "آخر 90 يوماً", en: "Last 90 days" },
];

const card = "rounded-xl border border-border bg-card p-4 sm:p-5";
const cardTitle = "text-sm font-semibold text-foreground";
const muted = "text-xs text-muted-foreground";

export default function AdminVisitors() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const tr = (ar: string, en: string) => (isAr ? ar : en);
  const [range, setRange] = useState("7");

  const { data, isLoading, isFetching, error, refetch } = useQuery<VisitorsReport>({
    queryKey: ["/api/admin/visitors", range],
    queryFn: async () => {
      const res = await fetch(`/api/admin/visitors?range=${range}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load visitors");
      return res.json();
    },
    staleTime: 30_000,
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
  });

  const number = useMemo(() => new Intl.NumberFormat(isAr ? "ar-EG-u-nu-latn" : "en-US"), [isAr]);
  const regionNames = useMemo(() => {
    try { return new Intl.DisplayNames([isAr ? "ar" : "en"], { type: "region" }); } catch { return null; }
  }, [isAr]);
  const sourceName = (key: string) => SOURCE_LABELS[key]?.[isAr ? "ar" : "en"] || key;
  const percent = (part: number, whole: number) => {
    if (whole <= 0 || part <= 0) return "0%";
    const share = (part / whole) * 100;
    return share < 1 ? "<1%" : `${Math.round(share)}%`;
  };
  // The 48 area is "the Interior" everywhere on the site.
  const countryName = (code: string) => (code === "IL" ? tr("الداخل", "Interior") : regionNames?.of(code) || code);
  const deviceName = (device: string) => ({ mobile: tr("جوّال", "Phone"), tablet: tr("تابلت", "Tablet"), desktop: tr("كمبيوتر", "Computer") } as Record<string, string>)[device] || device;

  const chartData = useMemo(() => (data?.daily || []).map((d) => {
    const row: Record<string, number | string> = { day: d.day };
    let named = 0;
    for (const key of CHART_SOURCES) { row[key] = d.bySource[key] || 0; named += d.bySource[key] || 0; }
    row.other = Math.max(0, d.total - named);
    return row;
  }), [data]);
  const dayLabel = (day: string) => {
    const date = new Date(`${day}T12:00:00`);
    return Number.isNaN(date.getTime()) ? day : new Intl.DateTimeFormat(isAr ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short" }).format(date);
  };

  const totals = data?.totals;
  const aiVisits = data?.sources.find((s) => s.source === "ai")?.visits || 0;
  const change = (now: number, before: number): number | null => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
  const visitorsChange = totals && data ? change(totals.visitors, data.previous.visitors) : null;

  const rangeSelect = (
    <div className="flex items-center gap-2">
      <select
        data-testid="select-visitors-range"
        value={range}
        onChange={(e) => setRange(e.target.value)}
        className="h-9 rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring min-w-[150px]"
        dir={isAr ? "rtl" : "ltr"}
      >
        {RANGES.map((r) => <option key={r.value} value={r.value}>{isAr ? r.ar : r.en}</option>)}
      </select>
      <button
        type="button"
        onClick={() => refetch()}
        disabled={isFetching}
        aria-label={tr("تحديث", "Refresh")}
        data-testid="button-refresh-visitors"
        className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
      >
        <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
      </button>
    </div>
  );

  const header = (
    <AdminPageHeader
      title={tr("الزوار", "Visitors")}
      description={tr("عدد الزبائن الحقيقيين الذين دخلوا الموقع ومن أين جاؤوا", "How many real shoppers visited the site and where they came from")}
      icon={Radar}
      testId="text-visitors-title"
      actions={rangeSelect}
    />
  );

  if (isLoading) {
    return (
      <AdminLayout>
        {header}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-muted/60" />)}
        </div>
      </AdminLayout>
    );
  }
  if (error || !data || !totals) {
    return (
      <AdminLayout>
        {header}
        <div className="p-6 text-destructive" data-testid="text-visitors-error">{tr("تعذّر تحميل بيانات الزوار", "Could not load the visitors data.")}</div>
      </AdminLayout>
    );
  }

  const tiles = [
    {
      icon: Users, label: tr("زوار حقيقيون", "Real visitors"), value: number.format(totals.visitors), testId: "stat-visitors",
      note: visitorsChange == null
        ? tr("أشخاص مختلفون دخلوا الموقع", "Different people who came")
        : tr(`${visitorsChange >= 0 ? "+" : ""}${visitorsChange}% عن الفترة السابقة`, `${visitorsChange >= 0 ? "+" : ""}${visitorsChange}% vs the period before`),
      trend: visitorsChange,
    },
    { icon: MousePointerClick, label: tr("الزيارات", "Visits"), value: number.format(totals.visits), testId: "stat-visits", note: tr(`${number.format(totals.pageviews)} صفحة شوهدت`, `${number.format(totals.pageviews)} pages viewed`) },
    { icon: UserPlus, label: tr("زوار جدد", "New visitors"), value: number.format(totals.newVisitors), testId: "stat-new", note: tr(`${number.format(totals.returningVisitors)} عادوا مرة أخرى`, `${number.format(totals.returningVisitors)} came back`) },
    { icon: ShoppingBag, label: tr("زيارات انتهت بطلب", "Visits that ordered"), value: number.format(totals.orders), testId: "stat-orders", note: tr(`${percent(totals.orders, totals.visits)} من الزيارات`, `${percent(totals.orders, totals.visits)} of visits`) },
  ];

  const empty = totals.visits === 0;
  const topSourceVisits = Math.max(1, ...data.sources.map((s) => s.visits));
  const listRow = "flex items-center justify-between gap-3 py-2 text-sm";

  return (
    <AdminLayout>
      {header}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.testId} className={card} data-testid={tile.testId}>
            <div className="flex items-center gap-2 text-muted-foreground">
              <tile.icon className="h-4 w-4" strokeWidth={1.8} />
              <span className="text-xs font-medium">{tile.label}</span>
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground sm:text-3xl">{tile.value}</p>
            <p className={`${muted} mt-1 flex items-center gap-1`}>
              {tile.trend != null && (tile.trend >= 0 ? <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" /> : <ArrowDownRight className="h-3.5 w-3.5 text-red-600" />)}
              {tile.note}
            </p>
          </div>
        ))}
      </div>

      {empty ? (
        <div className={`${card} mt-4 text-center`} data-testid="text-visitors-empty">
          <p className="text-sm font-semibold text-foreground">{tr("لا زيارات في هذه الفترة بعد", "No visits in this period yet")}</p>
          <p className={`${muted} mt-1`}>{tr("العدّ يبدأ من لحظة تشغيل هذه الصفحة على الموقع، والأرقام تظهر مع أول الزوار.", "Counting starts when this page goes live on the site; numbers appear with the first visitors.")}</p>
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Where visitors came from */}
            <div className={`${card} lg:col-span-2`} data-testid="card-visitor-sources">
              <h2 className={cardTitle}>{tr("من أين جاء الزوار", "Where visitors came from")}</h2>
              <div className="mt-3 divide-y divide-border/60">
                {data.sources.map((s) => (
                  <div key={s.source} className="py-2.5" data-testid={`row-source-${s.source}`}>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(s.source) }} />
                        <span className="truncate">{sourceName(s.source)}</span>
                        {s.paidVisits > 0 && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{tr(`${number.format(s.paidVisits)} من إعلان`, `${number.format(s.paidVisits)} from ads`)}</span>}
                      </span>
                      <span className="shrink-0 tabular-nums text-foreground">
                        <strong className="font-semibold">{number.format(s.visits)}</strong>
                        <span className="text-muted-foreground"> · {percent(s.visits, totals.visits)}</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, (s.visits / topSourceVisits) * 100)}%`, background: colorOf(s.source) }} />
                    </div>
                    <p className={`${muted} mt-1`}>
                      {tr(
                        `${number.format(s.visitors)} زائر · ${percent(s.productVisits, s.visits)} فتحوا منتجاً · ${number.format(s.orders)} طلب`,
                        `${number.format(s.visitors)} visitors · ${percent(s.productVisits, s.visits)} opened a product · ${number.format(s.orders)} orders`,
                      )}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* AI assistants */}
            <div className={`${card} lg:self-start`} data-testid="card-ai-visitors">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-muted-foreground" strokeWidth={1.8} />
                <h2 className={cardTitle}>{tr("من الذكاء الاصطناعي", "From AI assistants")}</h2>
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground sm:text-3xl" data-testid="stat-ai-visits">{number.format(aiVisits)}</p>
              <p className={muted}>{tr(`${percent(aiVisits, totals.visits)} من كل الزيارات`, `${percent(aiVisits, totals.visits)} of all visits`)}</p>
              {data.aiEngines.length > 0 ? (
                <div className="mt-3 divide-y divide-border/60">
                  {data.aiEngines.map((engine) => (
                    <div key={engine.name} className={listRow}>
                      <span className="truncate font-medium text-foreground">{engine.name}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        <strong className="font-semibold text-foreground">{number.format(engine.visits)}</strong>
                        {engine.orders > 0 && <> · {tr(`${number.format(engine.orders)} طلب`, `${number.format(engine.orders)} orders`)}</>}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={`${muted} mt-3`}>{tr("لا زيارات من ChatGPT أو Perplexity أو Gemini في هذه الفترة.", "No visits from ChatGPT, Perplexity or Gemini in this period.")}</p>
              )}
              <p className={`${muted} mt-3 border-t border-border/60 pt-3`}>{tr("إجابات جوجل بالذكاء الاصطناعي تُحسب ضمن «جوجل» لأن جوجل لا يفصلها.", "Google's AI answers are counted under “Google”: Google does not separate them.")}</p>
            </div>
          </div>

          {/* Visits per day */}
          {data.daily.length > 1 && (
            <div className={`${card} mt-4`} data-testid="card-visitors-daily">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h2 className={cardTitle}>{tr("الزيارات يوماً بيوم", "Visits day by day")}</h2>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {[...CHART_SOURCES, "other"].map((key) => (
                    <span key={key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(key) }} />
                      {key === "other" ? tr("أخرى", "Other") : sourceName(key)}
                    </span>
                  ))}
                </div>
              </div>
              <div className="mt-4 h-64" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} barCategoryGap="22%">
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 3" />
                    <XAxis dataKey="day" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} minTickGap={16} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                    <Tooltip
                      cursor={{ fill: "hsl(var(--muted))", opacity: 0.5 }}
                      labelFormatter={(day) => dayLabel(String(day))}
                      formatter={(value: number, key: string) => [number.format(value), key === "other" ? tr("أخرى", "Other") : sourceName(key)]}
                      contentStyle={{ borderRadius: 10, border: "1px solid hsl(var(--border))", background: "hsl(var(--card))", color: "hsl(var(--foreground))", fontSize: 12 }}
                      itemStyle={{ color: "hsl(var(--foreground))" }}
                    />
                    {CHART_SOURCES.map((key) => (
                      <Bar key={key} dataKey={key} stackId="visits" fill={colorOf(key)} stroke="hsl(var(--card))" strokeWidth={1.5} isAnimationActive={false} />
                    ))}
                    <Bar dataKey="other" stackId="visits" fill={OTHER_COLOR} stroke="hsl(var(--card))" strokeWidth={1.5} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className={card} data-testid="card-visitors-landings">
              <h2 className={cardTitle}>{tr("أول صفحة فتحوها", "First page they opened")}</h2>
              <div className="mt-2 divide-y divide-border/60">
                {data.landings.map((l) => (
                  <div key={l.path} className={listRow}>
                    <a href={l.path} target="_blank" rel="noopener noreferrer" dir="ltr" className="truncate text-foreground hover:underline">{l.path}</a>
                    <span className="shrink-0 font-semibold tabular-nums text-foreground">{number.format(l.visits)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className={card} data-testid="card-visitors-referrers">
              <h2 className={cardTitle}>{tr("مواقع ومنصات أخرى", "Other sites and platforms")}</h2>
              {data.referrers.length > 0 ? (
                <div className="mt-2 divide-y divide-border/60">
                  {data.referrers.map((r) => (
                    <div key={`${r.source}-${r.name}`} className={listRow}>
                      <span className="truncate text-foreground" dir="ltr">{r.name}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-foreground">{number.format(r.visits)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={`${muted} mt-3`}>{tr("لا زيارات من مواقع أخرى في هذه الفترة.", "No visits from other websites in this period.")}</p>
              )}
            </div>

            <div className={card} data-testid="card-visitors-devices">
              <h2 className={cardTitle}>{tr("الجهاز والمنطقة", "Device and area")}</h2>
              <div className="mt-2 divide-y divide-border/60">
                {data.devices.map((d) => (
                  <div key={d.device} className={listRow}>
                    <span className="text-foreground">{deviceName(d.device)}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground"><strong className="font-semibold text-foreground">{number.format(d.visits)}</strong> · {percent(d.visits, totals.visits)}</span>
                  </div>
                ))}
                {data.countries.map((c) => (
                  <div key={c.country} className={listRow}>
                    <span className="truncate text-foreground">{countryName(c.country)}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground"><strong className="font-semibold text-foreground">{number.format(c.visits)}</strong> · {percent(c.visits, totals.visits)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Latest visits */}
          <div className={`${card} mt-4`} data-testid="card-visitors-recent">
            <h2 className={cardTitle}>{tr("آخر الزيارات", "Latest visits")}</h2>
            <div className="mt-2 overflow-x-auto">
              <table className="phone-cards w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-border/60 text-xs text-muted-foreground">
                    <th className="py-2 text-start font-medium">{tr("الوقت", "Time")}</th>
                    <th className="py-2 text-start font-medium">{tr("المصدر", "Source")}</th>
                    <th className="py-2 text-start font-medium">{tr("أول صفحة", "First page")}</th>
                    <th className="py-2 text-start font-medium">{tr("الجهاز", "Device")}</th>
                    <th className="py-2 text-end font-medium">{tr("صفحات", "Pages")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.recent.map((v, index) => (
                    <tr key={`${v.at}-${index}`} data-testid={`row-recent-visit-${index}`}>
                      <td className="whitespace-nowrap py-2 pe-3 tabular-nums text-muted-foreground">
                        {new Intl.DateTimeFormat(isAr ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(v.at))}
                      </td>
                      <td data-label={tr("المصدر", "Source")} className="py-2 pe-3">
                        <span className="flex items-center gap-2 text-foreground">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf(v.source) }} />
                          {v.source === "ai" || v.source === "referral" || v.source === "social" || v.source === "search" ? (v.detail || sourceName(v.source)) : sourceName(v.source)}
                          {v.paid && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{tr("إعلان", "Ad")}</span>}
                          {v.ordered && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">{tr("طلب", "Ordered")}</span>}
                        </span>
                      </td>
                      <td data-label={tr("أول صفحة", "First page")} className="max-w-[220px] truncate py-2 pe-3 text-muted-foreground"><bdi dir="ltr" className="inline-block">{v.landing}</bdi></td>
                      <td data-label={tr("الجهاز", "Device")} className="whitespace-nowrap py-2 pe-3 text-muted-foreground">{deviceName(v.device)}{v.country ? ` · ${countryName(v.country)}` : ""}</td>
                      <td data-label={tr("صفحات", "Pages")} className="py-2 text-end tabular-nums text-foreground">{number.format(v.pageviews)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <p className={`${muted} mt-4`} data-testid="text-visitors-how">
        {tr(
          "تُحسب زيارات الزبائن فقط: لا تُحسب الروبوتات ومحركات البحث، ولا لوحة الإدارة، ولا أي متصفح فُتحت منه لوحة الإدارة. الزيارة تنتهي بعد 30 دقيقة بلا حركة.",
          "Only shoppers are counted: no bots or search-engine crawlers, not the admin area, and not any browser the admin area was opened in. A visit ends after 30 minutes without activity.",
        )}
      </p>
    </AdminLayout>
  );
}
