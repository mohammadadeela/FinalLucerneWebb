import { tx, useLanguage } from "@/i18n";
import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Languages, Sparkles, Loader2, ChevronDown, ChevronUp, Check, RefreshCw, CheckCircle2, AlertTriangle, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

/* فحص اللغات: يعرض كل اسم ونص في الموقع بالعربي والإنجليزي جنباً إلى جنب، يحدد الناقص،
   ويكتب الناقص بالذكاء الاصطناعي — للكل، لنوع واحد، أو لما تختاره الإدارة فقط.
   كل خانة قابلة للتعديل باليد وتُحفظ عند الخروج منها. */

type Row = {
  key: string;
  kind: "category" | "subcategory" | "product" | "colour" | "text";
  field: "name" | "description" | "text";
  label: string;
  ar: string;
  en: string;
  missing: "en" | "ar" | null;
};

type Result = {
  written: { key: string; lang: "en" | "ar"; from: string; to: string }[];
  failed: number;
  total: number;
  stop: string | null;
  detail: string;
};

const GROUPS: { id: string; label: string; labelEn: string; match: (r: Row) => boolean }[] = [
  { id: "category", label: "الفئات", labelEn: "Categories", match: (r) => r.kind === "category" },
  { id: "subcategory", label: "الفئات الفرعية", labelEn: "Subcategories", match: (r) => r.kind === "subcategory" },
  { id: "product-name", label: "أسماء المنتجات", labelEn: "Product names", match: (r) => r.kind === "product" && r.field === "name" },
  { id: "product-description", label: "أوصاف المنتجات", labelEn: "Product descriptions", match: (r) => r.kind === "product" && r.field === "description" },
  { id: "colour", label: "أسماء الألوان", labelEn: "Colour names", match: (r) => r.kind === "colour" },
  { id: "text", label: "عناوين ونصوص الموقع", labelEn: "Site titles and texts", match: (r) => r.kind === "text" },
];

const STOP_TEXT_AR: Record<string, string> = {
  no_key: "مفتاح Gemini غير مضاف على الخادم (GEMINI_API_KEY).",
  no_credit: "نفد رصيد Gemini. اشحن الرصيد ثم أعد المحاولة. تم إيقاف إرسال الطلبات.",
  busy: "Gemini مشغول الآن. جرّب بعد دقيقة.",
  failed: "تعذّر إكمال الترجمة. ما تم حفظه بقي محفوظاً — أعد المحاولة للباقي.",
  network: "انقطع الاتصال بالخادم. ما تم حفظه بقي محفوظاً، واضغط مرة أخرى لإكمال الباقي.",
  cancelled: "أوقفتَ الكتابة. ما تم حفظه بقي محفوظاً.",
};
const STOP_TEXT_EN: Record<string, string> = {
  no_key: "The Gemini key is not set on the server (GEMINI_API_KEY).",
  no_credit: "Gemini credit has run out. Top it up and try again — we stopped sending requests.",
  busy: "Gemini is busy right now. Try again in a minute.",
  failed: "The translation could not be finished. What was saved stays saved — try again for the rest.",
  network: "The connection to the server dropped. What was saved stays saved — press again to finish the rest.",
  cancelled: "You stopped the writing. What was saved stays saved.",
};
/** The reason a run stopped, in the admin's language. */
const stopText = (code: string) => (useLanguage.getState().language === "ar" ? STOP_TEXT_AR : STOP_TEXT_EN)[code];

export default function LanguageCheckCard() {
  useLanguage(); // re-render when the admin language changes
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState("category");
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [shown, setShown] = useState(60);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const cancelRef = useRef(false);

  const { data, isLoading, refetch, isFetching } = useQuery<{ rows: Row[]; aiReady: boolean }>({
    queryKey: ["/api/admin/translations"],
    queryFn: async () => {
      const res = await fetch("/api/admin/translations", { credentials: "include" });
      if (!res.ok) throw new Error("failed");
      return (await res.json()).data;
    },
    staleTime: 0,
  });
  const rows = data?.rows || [];
  const missingAll = rows.filter((r) => r.missing).length;
  const counts = useMemo(() => Object.fromEntries(GROUPS.map((g) => [g.id, rows.filter((r) => g.match(r) && r.missing).length])), [rows]);
  const current = GROUPS.find((g) => g.id === group)!;
  const inGroup = rows.filter(current.match);
  const visible = inGroup.filter((r) => !onlyMissing || r.missing || picked.has(r.key));

  // Writes the chosen rows in small groups, one request each, so progress is real and a
  // slow connection or a billing problem stops cleanly without losing what was already saved.
  const generate = async (keys: string[] | null, label: string, overwrite = false) => {
    if (busy) return;
    const target = (keys ? rows.filter((r) => keys.includes(r.key)) : rows.filter((r) => r.missing)).filter((r) => overwrite || r.missing);
    if (!target.length) {
      toast({ title: tx("لا يوجد شيء ناقص هنا", "Nothing is missing here") });
      return;
    }
    const groups: Row[][] = [];
    const names = target.filter((r) => r.field === "name");
    const longer = target.filter((r) => r.field !== "name");
    for (let i = 0; i < names.length; i += 20) groups.push(names.slice(i, i + 20));
    for (let i = 0; i < longer.length; i += 6) groups.push(longer.slice(i, i + 6));

    setBusy(label);
    setResult(null);
    setProgress({ done: 0, total: target.length });
    const written: Result["written"] = [];
    let failed = 0;
    let stop: string | null = null;
    let detail = "";
    cancelRef.current = false;
    for (const group of groups) {
      if (cancelRef.current) { stop = "cancelled"; break; }
      try {
        const res = await fetch("/api/admin/translations/generate", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keys: group.map((r) => r.key), overwrite }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.success) throw new Error(body?.message || "server " + res.status);
        const data = body.data as { done: { key: string; lang: "en" | "ar"; value: string }[]; failed?: string[]; stopped: string | null; message?: string };
        for (const d of data.done) {
          const row = group.find((r) => r.key === d.key);
          if (row) written.push({ key: d.key, lang: d.lang, from: d.lang === "en" ? row.ar : row.en, to: d.value });
        }
        failed += data.failed?.length || 0;
        if (data.stopped) { stop = data.stopped; detail = data.message || ""; }
      } catch (err: any) {
        stop = "network";
        detail = String(err?.message || "");
      }
      setProgress({ done: written.length + failed, total: target.length });
      if (stop) break;
    }
    setPicked(new Set());
    await refetch();
    qc.invalidateQueries({ predicate: (q) => /product|categor|settings/i.test(JSON.stringify(q.queryKey)) && !String(q.queryKey[0]).includes("translations") });
    setResult({ written, failed, total: target.length, stop, detail });
    setProgress(null);
    setBusy(null);
  };

  const saveOne = async (row: Row, lang: "en" | "ar", value: string) => {
    const before = lang === "en" ? row.en : row.ar;
    if (value.trim() === before.trim() || !value.trim()) return;
    const res = await fetch("/api/admin/translations", {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: row.key, lang, value }),
    });
    if (res.ok) {
      toast({ title: tx("تم الحفظ", "Saved") });
      refetch();
    } else {
      toast({ title: tx("تعذّر الحفظ", "Could not save"), variant: "destructive" });
    }
  };

  const toggle = (key: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  const pickedHere = visible.filter((r) => picked.has(r.key)).length;
  const allPicked = visible.length > 0 && pickedHere === visible.length;

  return (
    <div className="border border-border rounded-xl overflow-hidden shadow-sm" data-testid="section-language-check">
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between px-5 py-4 bg-foreground/[0.03] hover:bg-foreground/[0.06] transition-colors" data-testid="button-toggle-language-check">
        <span className="flex items-center gap-3 text-start">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary"><Languages className="h-[18px] w-[18px]" /></span>
          <span>
            <span className="block text-sm font-bold">{tx("فحص اللغات — عربي / إنجليزي", "Language check — Arabic / English")}</span>
            <span className="block text-xs text-muted-foreground">
              {isLoading ? tx("جارٍ الفحص…", "Checking…") : missingAll ? tx(`${missingAll} اسم أو نص ناقص بإحدى اللغتين`, `${missingAll} names or texts missing in one of the two languages`) : tx("كل الأسماء والنصوص موجودة باللغتين", "Every name and text exists in both languages")}
            </span>
          </span>
        </span>
        <span className="flex items-center gap-2">
          {!isLoading && missingAll > 0 && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">{missingAll}</span>}
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {open && (
        <div className="p-4 sm:p-5 space-y-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {tx("يرى العميل الموقع بالإنجليزية افتراضياً ويمكنه تحويله إلى العربية. هنا يظهر كل اسم بالعربية ومقابله الإنجليزي الحالي. الأصفر يعني أنه ناقص. اضغط «اكتب الناقص» ليكتبه الذكاء الاصطناعي، أو عدّل أي خانة يدوياً (تُحفظ عند مغادرتها). ولا يغيّر الذكاء الاصطناعي أي اسم عربي موجود.", "Customers see the site in English by default and can switch it to Arabic. Here you see every Arabic name next to its current English one. Yellow = missing. Press “Write the missing” to have AI write it, or edit any field by hand (it saves when you leave the field). AI never changes an existing Arabic name.")}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!!busy || !missingAll || !data?.aiReady}
              onClick={() => generate(null, "all")}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-40"
              data-testid="button-generate-all"
            >
              {busy === "all" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {tx("اكتب كل الناقص في الموقع (", "Write everything missing on the site (")}{missingAll})
            </button>
            <button type="button" onClick={() => refetch()} disabled={isFetching} className="inline-flex h-10 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium" data-testid="button-recheck">
              <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
              {tx("افحص من جديد", "Check again")}
            </button>
            {data && !data.aiReady && <span className="text-xs font-medium text-destructive">{stopText("no_key")}</span>}
          </div>

          {progress && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-4" role="status" data-testid="panel-language-progress">
              <div className="mb-2 flex items-center justify-between gap-3 text-sm font-semibold">
                <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-primary" />{tx("يكتب الآن… ", "Writing… ")}{progress.done}{tx(" من ", " of ")}{progress.total}</span>
                <button type="button" onClick={() => { cancelRef.current = true; }} className="rounded-full border border-border px-3 py-1 text-xs font-semibold hover:bg-background" data-testid="button-stop-generate">{tx("إيقاف", "Stop")}</button>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-background" dir="ltr">
                <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.max(3, Math.round((progress.done / progress.total) * 100))}%` }} />
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">{tx("كل مجموعة تُحفظ فور كتابتها. لا تغلق الصفحة حتى ينتهي.", "Each batch is saved as soon as it is written. Do not close the page until it finishes.")}</p>
            </div>
          )}

          {result && !progress && (
            <div className={`rounded-xl border p-4 ${result.stop ? "border-amber-300 bg-amber-50" : "border-emerald-300 bg-emerald-50"}`} data-testid="panel-language-result">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  {result.stop ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />}
                  <div>
                    <p className={`text-sm font-bold ${result.stop ? "text-amber-900" : "text-emerald-900"}`}>
                      {result.written.length === result.total
                        ? tx(`تمت كتابة وحفظ ${result.written.length} نص بنجاح`, `${result.written.length} texts written and saved`)
                        : tx(`تمت كتابة وحفظ ${result.written.length} من ${result.total}`, `${result.written.length} of ${result.total} written and saved`)}
                    </p>
                    {result.stop && <p className="mt-1 text-xs text-amber-900">{stopText(result.stop) || stopText("failed")}{result.detail ? ` (${result.detail})` : ""}</p>}
                    {!result.stop && result.failed > 0 && <p className="mt-1 text-xs text-amber-800">{result.failed}{tx(" نص لم يُكتب بشكل صحيح وبقي في قائمة الناقص — اضغط مرة ثانية أو اكتبه بيدك.", " texts were not written correctly and stay in the missing list — press again or write them by hand.")}</p>}
                  </div>
                </div>
                <button type="button" onClick={() => setResult(null)} aria-label={tx("إغلاق", "Close")} className="rounded-full p-1 hover:bg-black/5" data-testid="button-close-language-result"><X className="h-4 w-4" /></button>
              </div>
              {result.written.length > 0 && (
                <div className="mt-3 max-h-56 space-y-1 overflow-y-auto rounded-lg bg-white/70 p-2">
                  {result.written.slice(0, 80).map((w) => (
                    <div key={w.key + w.lang} className="grid grid-cols-2 gap-3 border-b border-black/5 px-1 py-1.5 text-[13px] last:border-0">
                      <span className="truncate text-muted-foreground" dir="auto">{w.from}</span>
                      <span className="truncate font-semibold" dir="auto">{w.to}</span>
                    </div>
                  ))}
                  {result.written.length > 80 && <p className="px-1 py-1 text-[11px] text-muted-foreground">{tx("و ", "and ")}{result.written.length - 80}{tx(" غيرها — كلها تظهر في القوائم بالأسفل.", " more — all of them appear in the lists below.")}</p>}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2" role="tablist">
            {GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={group === g.id}
                onClick={() => { setGroup(g.id); setShown(60); }}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${group === g.id ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:border-foreground/40"}`}
                data-testid={`tab-language-${g.id}`}
              >
                {tx(g.label, g.labelEn)}
                {counts[g.id] > 0 ? (
                  <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">{counts[g.id]}</span>
                ) : (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                )}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
            <label className="flex items-center gap-2 text-[13px] font-medium">
              <input
                type="checkbox"
                checked={allPicked}
                onChange={() => setPicked((prev) => { const next = new Set(prev); visible.forEach((r) => (allPicked ? next.delete(r.key) : next.add(r.key))); return next; })}
                className="h-4 w-4 accent-pink-600"
                data-testid="checkbox-pick-all"
              />
              {tx("تحديد الكل (", "Select all (")}{visible.length})
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className="h-4 w-4 accent-pink-600" data-testid="checkbox-only-missing" />
              {tx("الناقص فقط", "Missing only")}
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!!busy || !counts[group] || !data?.aiReady}
                onClick={() => generate(inGroup.filter((r) => r.missing).map((r) => r.key), "group")}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-primary px-3.5 text-[13px] font-semibold text-primary disabled:opacity-40"
                data-testid="button-generate-group"
              >
                {busy === "group" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {tx("اكتب الناقص في «", "Write the missing in «")}{tx(current.label, current.labelEn)}»
              </button>
              <button
                type="button"
                disabled={!!busy || !pickedHere || !data?.aiReady}
                onClick={() => generate(visible.filter((r) => picked.has(r.key)).map((r) => r.key), "picked", true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-[13px] font-semibold text-background disabled:opacity-40"
                data-testid="button-generate-picked"
              >
                {busy === "picked" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {tx("اكتب للمحدد (", "Write for selected (")}{pickedHere})
              </button>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">{tx("«اكتب للمحدد» يعيد كتابة الإنجليزي حتى لو كان موجوداً — استخدمه لما اسم إنجليزي ما يعجبك.", "“Write for selected” rewrites the English even if it already exists — use it when you don't like an English name.")}</p>

          {isLoading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : visible.length === 0 ? (
            <p className="rounded-lg bg-emerald-50 px-4 py-6 text-center text-sm font-medium text-emerald-700" data-testid="text-language-complete">
              {tx("لا يوجد شيء ناقص في «", "Nothing is missing in «")}{tx(current.label, current.labelEn)}{tx("». أزل علامة «الناقص فقط» لترى كل الأسماء وتعدّلها.", "». Untick “Missing only” to see and edit all the names.")}
            </p>
          ) : (
            <div className="space-y-2">
              <div className="hidden sm:grid grid-cols-[28px_1fr_1fr] gap-3 px-2 text-[11px] font-bold text-muted-foreground">
                <span />
                <span>{tx("العربي", "Arabic")}</span>
                <span>{tx("الإنجليزية (ما يراه العميل في الموقع الإنجليزي)", "English (what customers see on the English site)")}</span>
              </div>
              {visible.slice(0, shown).map((r) => {
                const long = r.field !== "name";
                const cell = "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15";
                const Field: any = long ? "textarea" : "input";
                return (
                  <div key={r.key} className={`grid grid-cols-[28px_1fr] sm:grid-cols-[28px_1fr_1fr] items-start gap-x-3 gap-y-1.5 rounded-lg border p-2 ${r.missing ? "border-amber-300 bg-amber-50/60" : "border-border"}`} data-testid={`row-language-${r.key}`}>
                    <input type="checkbox" checked={picked.has(r.key)} onChange={() => toggle(r.key)} className="mt-2.5 h-4 w-4 accent-pink-600" aria-label={tx("تحديد", "Select")} data-testid={`checkbox-language-${r.key}`} />
                    <div className="min-w-0">
                      {r.label && <p className="mb-1 truncate text-[11px] text-muted-foreground">{r.kind === "colour" ? r.label.replace(/ منتج$/, tx(" منتج", " products")) : r.label}</p>}
                      <Field
                        key={r.key + ":ar:" + r.ar}
                        defaultValue={r.ar}
                        dir="rtl"
                        rows={long ? 3 : undefined}
                        placeholder={r.missing === "ar" ? tx("ناقص بالعربية", "Missing — no Arabic yet") : ""}
                        onBlur={(e: any) => saveOne(r, "ar", e.target.value)}
                        className={`${cell} ${r.missing === "ar" ? "border-amber-400" : "border-border"}`}
                        data-testid={`input-ar-${r.key}`}
                      />
                    </div>
                    <div className="col-start-2 min-w-0 sm:col-start-3">
                      {r.label && <p className="mb-1 hidden text-[11px] sm:block">&nbsp;</p>}
                      <Field
                        key={r.key + ":en:" + r.en}
                        defaultValue={r.en}
                        dir="ltr"
                        rows={long ? 3 : undefined}
                        placeholder={r.missing === "en" ? tx("ناقص بالإنجليزية", "Missing — no English yet") : ""}
                        onBlur={(e: any) => saveOne(r, "en", e.target.value)}
                        className={`${cell} text-left ${r.missing === "en" ? "border-amber-400" : "border-border"}`}
                        data-testid={`input-en-${r.key}`}
                      />
                    </div>
                  </div>
                );
              })}
              {visible.length > shown && (
                <button type="button" onClick={() => setShown((n) => n + 100)} className="w-full rounded-lg border border-dashed border-border py-2.5 text-[13px] font-semibold text-muted-foreground hover:border-foreground/40" data-testid="button-show-more-language">
                  {tx("اعرض المزيد (", "Show more (")}{visible.length - shown}{tx(" باقي)", " left)")}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
