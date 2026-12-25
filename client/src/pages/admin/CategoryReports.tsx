import { Link } from "wouter";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Package, Wallet } from "lucide-react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Button } from "@/components/ui/button";
import { capitalRule, useCapital, type CapitalRow } from "@/hooks/use-capital";
import { useLanguage } from "@/i18n";
import { counted, pieceCount } from "@/lib/counted";
import { withSign } from "@/lib/withSign";

const money = (n: number) => withSign(n, (v) => `₪${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** The capital of every category and of its subcategories. A press on a category opens its full report. */
export default function CategoryReports() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const t = (a: string, e: string) => (ar ? a : e);
  const Next = ar ? ChevronLeft : ChevronRight;
  const Back = ar ? ArrowRight : ArrowLeft;
  const { data, isLoading, isError, refetch } = useCapital();

  const nameOf = (c: { name: string; nameAr: string }) => (ar ? c.nameAr || c.name : c.name);
  const holds = (c: { productCount: number; totalUnits: number }) =>
    `${ar ? counted(c.productCount, "منتج", "منتجين", "منتجات") : `${c.productCount} ${c.productCount === 1 ? "product" : "products"}`} · ${pieceCount(c.totalUnits, ar)}`;
  const share = (c: CapitalRow) => (data && data.total.capital > 0 ? (c.capital / data.total.capital) * 100 : 0);
  const total = data?.total;

  return (
    <AdminLayout>
      <AdminPageHeader
        title={t("رأس مال الفئات", "Capital by category")}
        description={t("رأس المال الموجود في بضاعة كل فئة. اضغط على الفئة لعرض مبيعاتها بالتفصيل.", "What each category has in stock, in money. Press one for its sales in detail.")}
        icon={Wallet}
        iconGradient="from-amber-500 to-orange-600"
        testId="text-category-reports-title"
        actions={
          <Link href="/admin/analytics" data-testid="link-back-to-reports">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Back className="h-4 w-4" />
              {t("تقرير المبيعات", "Sales report")}
            </Button>
          </Link>
        }
      />

      {isLoading ? (
        <div className="space-y-4">
          <div className="h-44 animate-pulse rounded-2xl bg-muted" />
          <div className="grid gap-4 lg:grid-cols-2">{[1, 2, 3, 4].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />)}</div>
        </div>
      ) : isError || !data || !total ? (
        <div className="py-20 text-center">
          <p className="text-muted-foreground">{t("تعذّر تحميل رأس المال.", "The capital could not be loaded.")}</p>
          <Button variant="outline" className="mt-4" onClick={() => void refetch()}>{t("جرّب مرة ثانية", "Try again")}</Button>
        </div>
      ) : (
        <>
          <div className="mb-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <p className="text-sm font-medium text-muted-foreground">{t("رأس المال بالمخزن", "Capital in stock")}</p>
            <p className="mt-1 text-3xl font-bold text-amber-600 dark:text-amber-400 sm:text-4xl" data-testid="value-total-capital"><span className="ltr-num">{money(total.capital)}</span></p>
            <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-border pt-4 sm:grid-cols-4">
              {[
                [t("قيمته بسعر البيع", "At selling price"), money(total.sellingValue)],
                [t("الربح المتوقع", "Expected profit"), money(total.expectedProfit)],
                [t("القطع", "Pieces"), total.totalUnits.toLocaleString("en-US")],
                [t("المنتجات", "Products"), total.productCount.toLocaleString("en-US")],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 text-[15px] font-semibold"><span className="ltr-num">{value}</span></dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{capitalRule(ar, data.inTwo)}</p>
          </div>

          {data.categories.length === 0 ? (
            <p className="py-16 text-center text-muted-foreground">{t("لا توجد فئات بعد", "No categories yet")}</p>
          ) : (
            <div className="grid items-start gap-4 lg:grid-cols-2">
              {data.categories.map((c) => (
                <section key={c.id} className="overflow-hidden rounded-2xl border border-border bg-card" data-testid={`card-capital-${c.id}`}>
                  <Link href={`/admin/reports/categories/${c.id}`} className="group flex items-center gap-3 p-4 transition-colors hover:bg-muted/40" data-testid={`link-category-report-${c.id}`}>
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted">
                      {c.image ? <img src={c.image} alt="" className="h-full w-full object-cover" loading="lazy" /> : <Package className="h-5 w-5 text-muted-foreground" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{nameOf(c)}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{holds(c)}</span>
                    </span>
                    <span className="shrink-0 text-end">
                      <span className="block text-lg font-bold text-amber-600 dark:text-amber-400" data-testid={`value-capital-${c.id}`}><span className="ltr-num">{money(c.capital)}</span></span>
                      <span className="mt-0.5 block text-xs text-muted-foreground"><span className="ltr-num">{share(c).toFixed(share(c) > 0 && share(c) < 10 ? 1 : 0)}%</span></span>
                    </span>
                    <Next className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-amber-500" />
                  </Link>
                  <span className="block h-1 bg-muted" aria-hidden="true"><span className="block h-full bg-amber-400" style={{ width: `${Math.min(100, share(c))}%` }} /></span>
                  {c.inside.length > 0 && (
                    <ul className="divide-y divide-border/60">
                      {c.inside.map((one) => (
                        <li key={one.id ?? "rest"} className={`flex items-center gap-3 px-4 py-3 text-sm ${one.id === null ? "text-muted-foreground" : ""}`}>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{nameOf(one)}</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">{holds(one)}</span>
                          </span>
                          <span className="shrink-0 pe-7 font-semibold" data-testid={`value-capital-sub-${one.id ?? `${c.id}-rest`}`}><span className="ltr-num">{money(one.capital)}</span></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </AdminLayout>
  );
}
