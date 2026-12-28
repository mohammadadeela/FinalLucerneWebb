import { dayCount, invoiceCount, pieceCount } from "@/lib/counted";
import { itemName, productLabel } from "@/lib/productNames";
import { typedProductNumber } from "@/lib/productNumber";
import { useScannedSearch } from "@/lib/scanner";
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, startOfDay, endOfDay, startOfWeek, startOfMonth, endOfMonth, subDays, subMonths } from "date-fns";
import ExcelJS from "exceljs";
import {
  Receipt,
  Banknote,
  CreditCard,
  Split,
  ArrowLeftRight,
  Search,
  Download,
  ChevronDown,
  Tag,
  ShoppingBag,
  CalendarDays,
  X,
  Undo2,
} from "lucide-react";
import { useLanguage, tx } from "@/i18n";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { posMethod, posSale } from "@shared/posMath";
import { standingReturns } from "@shared/posReturn";
import { withSign } from "@/lib/withSign";

/* The invoices this employee rang up, each with what it is worth now: what came back is not sold, whoever
   took it in, and it comes off the invoice it was sold on (the rules are in shared/posMath.ts, as in the
   till's page and the reports). */
const money = (n: number) => withSign(n, (v) => `₪${v.toFixed(2)}`);
type Piece = { productId: number; name?: string; size?: string; color?: string; barcode?: string | null; quantity: number; price: number; back?: boolean };
type Row = {
  order: any;
  date: Date;
  /** What was sold and stayed sold, and how it was paid. */
  amount: number;
  cash: number;
  card: number;
  discount: number;
  qty: number;
  /** What came back of it. */
  returned: number;
  returnedQty: number;
  /** Everything on it came back. */
  gone: boolean;
  method: "cash" | "card" | "split";
  exchange: boolean;
  items: Piece[];
  note?: string;
};
function buildRows(orders: any[], userId: number): Row[] {
  const byId = new Map(orders.map((o) => [Number(o.id), o] as const));
  const rows: Row[] = [];
  for (const o of orders) {
    if (Number(o.sellerId ?? o.seller_id ?? 0) !== userId) continue;
    const sale = posSale(o, (id) => byId.get(id));
    const pieceOf = (it: any, quantity: number, back = false): Piece => ({
      productId: Number(it.productId ?? it.product_id) || 0, name: it.name, size: it.size || undefined, color: it.color || undefined, barcode: it.barcode,
      quantity, price: parseFloat(it.price || 0) || 0, ...(back ? { back } : {}),
    });
    const events = standingReturns(o);
    const items = [
      ...sale.lines.filter((l) => l.out > 0).map((l) => pieceOf(l.line, l.out)),
      ...sale.lines.filter((l) => l.returned > 0).map((l) => pieceOf(l.line, l.returned, true)),
      ...events.flatMap((e) => e.items.map((it) => pieceOf(it, it.quantity, true))),
    ];
    rows.push({
      order: o, date: new Date(o.createdAt ?? o.created_at ?? 0),
      amount: sale.kept, cash: sale.keptCash, card: sale.keptCard, discount: Math.max(0, sale.gross - sale.net), qty: sale.units,
      returned: events.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0) + sale.lines.reduce((sum, l) => sum + l.returned * l.paid, 0),
      returnedQty: items.reduce((n, it) => n + (it.back ? it.quantity : 0), 0),
      gone: sale.cancelled, method: posMethod(o), exchange: sale.exchangeInvoice, items, note: o.note || undefined,
    });
  }
  return rows;
}

/* ── Filters ─────────────────────────────────────────────────────────── */
type Preset = "today" | "yesterday" | "week" | "month" | "lastMonth" | "all" | "custom";
type MethodFilter = "all" | "cash" | "card" | "split";
type TypeFilter = "all" | "sale" | "exchange" | "return";
type SortKey = "newest" | "oldest" | "highest" | "lowest";

function presetRange(p: Preset, now: Date): { from: Date | null; to: Date | null } {
  switch (p) {
    case "today": return { from: startOfDay(now), to: endOfDay(now) };
    case "yesterday": { const y = subDays(now, 1); return { from: startOfDay(y), to: endOfDay(y) }; }
    case "week": return { from: startOfWeek(now, { weekStartsOn: 6 }), to: endOfDay(now) };
    case "month": return { from: startOfMonth(now), to: endOfDay(now) };
    case "lastMonth": { const m = subMonths(now, 1); return { from: startOfMonth(m), to: endOfMonth(m) }; }
    default: return { from: null, to: null };
  }
}

interface Props {
  user: { id: number; fullName: string | null; email: string } | null;
  onClose: () => void;
}

const selectCls = "h-9 text-sm rounded-md border border-border bg-background px-2.5 focus:outline-none focus:ring-2 focus:ring-ring";

export function EmployeeSalesDialog({ user, onClose }: Props) {
  const { language } = useLanguage();
  const ar = language === "ar";

  const [preset, setPreset] = useState<Preset>("month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [method, setMethod] = useState<MethodFilter>("all");
  const [type, setType] = useState<TypeFilter>("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useScannedSearch(searchRef, setSearch);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showDaily, setShowDaily] = useState(false);

  const { data: allOrders = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/pos/orders"],
    enabled: !!user,
  });

  const mine = useMemo(() => (user ? buildRows(allOrders, user.id) : []), [allOrders, user]);

  const range = useMemo(() => {
    if (preset !== "custom") return presetRange(preset, new Date());
    const from = customFrom ? startOfDay(new Date(customFrom)) : null;
    const to = customTo ? endOfDay(new Date(customTo)) : null;
    return { from: from && !isNaN(+from) ? from : null, to: to && !isNaN(+to) ? to : null };
  }, [preset, customFrom, customTo]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = mine.filter((r) => {
      if (range.from && r.date < range.from) return false;
      if (range.to && r.date > range.to) return false;
      if (type === "sale" && (r.gone || r.exchange)) return false;
      if (type === "exchange" && !r.exchange) return false;
      if (type === "return" && r.returnedQty === 0) return false;
      if (method !== "all" && r.method !== method) return false;
      if (q) {
        const inId = String(r.order.id).includes(q);
        const typedId = typedProductNumber(q);
        const inItems = r.items.some((it: any) => String(it.name || "").toLowerCase().includes(q) || itemName(it.name, it.productId).toLowerCase().includes(q) || String(it.barcode || "").toLowerCase().includes(q) || (typedId !== null && Number(it.productId) === typedId));
        const inNote = String(r.note || "").toLowerCase().includes(q);
        if (!inId && !inItems && !inNote) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sort === "newest") return +b.date - +a.date;
      if (sort === "oldest") return +a.date - +b.date;
      if (sort === "highest") return b.amount - a.amount;
      return a.amount - b.amount;
    });
    return list;
  }, [mine, range, method, type, search, sort]);

  const stats = useMemo(() => {
    let net = 0, cash = 0, card = 0, discount = 0, items = 0, returns = 0;
    let saleCount = 0, cashCount = 0, cardCount = 0, splitCount = 0, exchangeCount = 0, returnCount = 0, returnedQty = 0;
    for (const r of filtered) {
      if (r.returnedQty > 0) { returns += r.returned; returnCount++; returnedQty += r.returnedQty; }
      if (r.gone) continue;
      net += r.amount; cash += r.cash; card += r.card; discount += r.discount; items += r.qty; saleCount++;
      if (r.method === "cash") cashCount++; else if (r.method === "card") cardCount++; else splitCount++;
      if (r.exchange) exchangeCount++;
    }
    return { net, sales: net + returns, cash, card, discount, items, returns, saleCount, cashCount, cardCount, splitCount, exchangeCount, returnCount, returnedQty, avg: saleCount ? net / saleCount : 0 };
  }, [filtered]);

  const daily = useMemo(() => {
    const map = new Map<string, { date: string; count: number; items: number; cash: number; card: number; returns: number; total: number }>();
    for (const r of filtered) {
      const key = format(r.date, "yyyy-MM-dd");
      const row = map.get(key) || { date: key, count: 0, items: 0, cash: 0, card: 0, returns: 0, total: 0 };
      if (!r.gone) { row.count++; row.items += r.qty; row.cash += r.cash; row.card += r.card; row.total += r.amount; }
      row.returns += r.returned;
      map.set(key, row);
    }
    return Array.from(map.values()).sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [filtered]);

  const rangeLabel =
    preset === "all" || (preset === "custom" && !range.from && !range.to)
      ? (ar ? "كل الفترات" : "All time")
      : `${range.from ? format(range.from, "yyyy-MM-dd") : "…"} → ${range.to ? format(range.to, "yyyy-MM-dd") : "…"}`;

  const exportExcel = async () => {
    if (!user) return;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(ar ? "مبيعات الموظف" : "Employee sales");
    ws.addRow([ar ? "الموظف" : "Employee", user.fullName || user.email]);
    ws.addRow([ar ? "الفترة" : "Period", rangeLabel]);
    ws.addRow([]);
    ws.addRow([ar ? "عدد الفواتير" : "Invoices", stats.saleCount, ar ? "القطع المباعة" : "Items sold", stats.items]);
    ws.addRow([ar ? "نقدي" : "Cash", stats.cash.toFixed(2), ar ? "بطاقة (فيزا)" : "Card (Visa)", stats.card.toFixed(2)]);
    ws.addRow([ar ? "الخصومات" : "Discounts", stats.discount.toFixed(2), ar ? "المبيعات" : "Sales", stats.sales.toFixed(2)]);
    ws.addRow([ar ? "إرجاع" : "Returns", stats.returns.toFixed(2), ar ? "الصافي" : "Net", stats.net.toFixed(2)]);
    ws.addRow([]);
    ws.addRow(ar
      ? ["النوع", "رقم الفاتورة", "التاريخ", "الوقت", "طريقة الدفع", "القطع", "الخصم", "نقدي", "بطاقة", "المبلغ", "المُعاد منها", "المنتجات", "ملاحظة"]
      : ["Type", "Invoice", "Date", "Time", "Payment", "Items", "Discount", "Cash", "Card", "Amount", "Returned", "Products", "Note"]);
    for (const r of filtered) {
      ws.addRow([
        r.gone ? (ar ? "مُعادة بالكامل" : "Returned") : r.exchange ? (ar ? "تبديل" : "Exchange") : (ar ? "بيع" : "Sale"),
        r.order.id, format(r.date, "yyyy-MM-dd"), format(r.date, "hh:mm a"),
        methodLabel(r.method), r.qty, r.discount.toFixed(2), r.cash.toFixed(2), r.card.toFixed(2), r.amount.toFixed(2), r.returned.toFixed(2),
        r.items.filter((i) => !i.back).map((i) => `${itemName(i.name, i.productId) || i.productId}×${i.quantity}`).join(", "), r.note || "",
      ]);
    }
    ws.columns.forEach((c) => { c.width = 16; });
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sales-${(user.fullName || user.email).replace(/\s+/g, "_")}-${format(new Date(), "yyyy-MM-dd")}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const methodColor = (m: "cash" | "card" | "split") =>
    m === "card" ? "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
      : m === "split" ? "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300"
        : "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300";
  const methodLabel = (m: "cash" | "card" | "split") =>
    m === "card" ? (ar ? "بطاقة" : "Card") : m === "split" ? (ar ? "مختلط" : "Split") : (ar ? "نقدي" : "Cash");

  const typeTabs: { key: TypeFilter; label: string; count: number }[] = [
    { key: "all", label: ar ? "الكل" : "All", count: mine.length },
    { key: "sale", label: ar ? "بيع" : "Sales", count: mine.filter((r) => !r.gone && !r.exchange).length },
    { key: "exchange", label: ar ? "تبديل" : "Exchanges", count: mine.filter((r) => r.exchange).length },
    { key: "return", label: ar ? "المُعاد منها" : "Returned", count: mine.filter((r) => r.returnedQty > 0).length },
  ].filter((t) => t.count > 0 || t.key !== "exchange") as { key: TypeFilter; label: string; count: number }[];

  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100%-1rem)] sm:max-w-5xl max-h-[90vh] overflow-hidden flex flex-col p-0 gap-0">
        {/* Header */}
        <DialogHeader className="shrink-0 px-5 pt-5 pb-3 border-b border-border">
          <DialogTitle className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold truncate">{ar ? "مبيعات" : "Sales of"} {user?.fullName || user?.email}</p>
              <p className="text-xs text-muted-foreground font-normal">{user?.email}</p>
            </div>
            <button
              onClick={exportExcel}
              disabled={filtered.length === 0}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-border hover:bg-muted disabled:opacity-40"
              data-testid="button-export-employee-sales"
            >
              <Download className="w-3.5 h-3.5" />
              Excel
            </button>
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Type tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-muted/60 w-fit max-w-full overflow-x-auto">
            {typeTabs.map((t) => (
              <button
                key={t.key}
                onClick={() => setType(t.key)}
                className={`px-3.5 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors ${type === t.key ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                data-testid={`filter-type-${t.key}`}
              >
                {t.label}
                <span className={`ms-1.5 text-[11px] ${type === t.key ? "text-muted-foreground" : "text-muted-foreground/70"}`}>{t.count}</span>
              </button>
            ))}
          </div>

          {/* Filters row */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-muted-foreground" />
              <select value={preset} onChange={(e) => setPreset(e.target.value as Preset)} className={selectCls} data-testid="select-sales-period">
                <option value="today">{ar ? "اليوم" : "Today"}</option>
                <option value="yesterday">{ar ? "أمس" : "Yesterday"}</option>
                <option value="week">{ar ? "هذا الأسبوع" : "This week"}</option>
                <option value="month">{ar ? "هذا الشهر" : "This month"}</option>
                <option value="lastMonth">{ar ? "الشهر الماضي" : "Last month"}</option>
                <option value="all">{ar ? "كل الفترات" : "All time"}</option>
                <option value="custom">{ar ? "فترة مخصصة…" : "Custom…"}</option>
              </select>
            </div>
            {preset === "custom" && (
              <div className="flex items-center gap-1.5">
                <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="h-9 w-36 text-sm" data-testid="input-sales-from" />
                <span className="text-muted-foreground text-xs">→</span>
                <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="h-9 w-36 text-sm" data-testid="input-sales-to" />
              </div>
            )}
            <select value={method} onChange={(e) => setMethod(e.target.value as MethodFilter)} className={selectCls} data-testid="select-sales-method">
              <option value="all">{ar ? "كل طرق الدفع" : "All payments"}</option>
              <option value="cash">{ar ? "نقدي" : "Cash"}</option>
              <option value="card">{ar ? "بطاقة (فيزا)" : "Card (Visa)"}</option>
              <option value="split">{ar ? "مختلط" : "Split"}</option>
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={selectCls} data-testid="select-sales-sort">
              <option value="newest">{ar ? "الأحدث أولاً" : "Newest first"}</option>
              <option value="oldest">{ar ? "الأقدم أولاً" : "Oldest first"}</option>
              <option value="highest">{ar ? "الأعلى مبلغاً" : "Highest amount"}</option>
              <option value="lowest">{ar ? "الأقل مبلغاً" : "Lowest amount"}</option>
            </select>
            <div className="relative w-full sm:ms-auto sm:w-auto">
              <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <Input ref={searchRef} enterKeyHint="search" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ar ? "رقم فاتورة / منتج / باركود" : "Invoice # / product / barcode"} className="h-10 w-full ps-8 text-sm sm:h-9 sm:w-56" data-testid="input-sales-search" />
              {search && <button onClick={() => setSearch("")} className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground"><X className="w-3 h-3" /></button>}
            </div>
          </div>

          {/* Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <Stat label={ar ? "الصافي" : "Net"} value={money(stats.net)} sub={stats.returns > 0 ? `${money(stats.sales)} − ${money(stats.returns)}` : undefined} strong />
            <Stat label={ar ? "نقدي" : "Cash"} value={money(stats.cash)} sub={invoiceCount(stats.cashCount, ar)} tone="green" />
            <Stat label={ar ? "بطاقة (فيزا)" : "Card (Visa)"} value={money(stats.card)} sub={`${invoiceCount(stats.cardCount, ar)}${stats.splitCount ? ` · ${stats.splitCount} ${ar ? "مختلط" : "split"}` : ""}`} tone="blue" />
            <Stat label={ar ? "إرجاع" : "Returns"} value={money(stats.returns)} sub={`${invoiceCount(stats.returnCount, ar)} · ${pieceCount(stats.returnedQty, ar)}`} tone={stats.returns > 0 ? "red" : undefined} />
            <Stat label={ar ? "فواتير" : "Invoices"} value={`${stats.saleCount}`} sub={`${pieceCount(stats.items, ar)}${stats.exchangeCount ? ` · ${stats.exchangeCount} ${ar ? "تبديل" : "exchange"}` : ""}`} />
            <Stat label={ar ? "خصومات" : "Discounts"} value={money(stats.discount)} sub={`${ar ? "متوسط الفاتورة" : "Average invoice"} ${money(stats.avg)}`} tone={stats.discount > 0 ? "red" : undefined} />
          </div>

          {/* Daily breakdown */}
          {daily.length > 1 && (
            <div className="border border-border rounded-lg overflow-hidden">
              <button onClick={() => setShowDaily((s) => !s)} className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold bg-muted/40 hover:bg-muted/70">
                <span>{ar ? "ملخص يومي" : "Daily summary"} · {dayCount(daily.length, ar)}</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showDaily ? "rotate-180" : ""}`} />
              </button>
              {showDaily && (
                <div className="max-h-56 overflow-y-auto max-md:max-h-80 max-md:px-3">
                  <table className="phone-cards w-full text-xs">
                    <thead className="sticky top-0 bg-background border-b border-border text-muted-foreground">
                      <tr>
                        <th className="text-start px-3 py-1.5 font-medium">{ar ? "اليوم" : "Day"}</th>
                        <th className="text-center px-2 py-1.5 font-medium">{ar ? "فواتير" : "Inv."}</th>
                        <th className="text-center px-2 py-1.5 font-medium">{ar ? "قطع" : "Items"}</th>
                        <th className="text-end px-2 py-1.5 font-medium">{ar ? "نقدي" : "Cash"}</th>
                        <th className="text-end px-2 py-1.5 font-medium">{ar ? "بطاقة" : "Card"}</th>
                        <th className="text-end px-2 py-1.5 font-medium">{ar ? "إرجاع" : "Returns"}</th>
                        <th className="text-end px-3 py-1.5 font-medium">{ar ? "الصافي" : "Net"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {daily.map((d) => (
                        <tr key={d.date} className="border-b border-border/60 last:border-0">
                          <td className="px-3 py-1.5"><span className="ltr-num">{d.date}</span></td>
                          <td data-label={ar ? "فواتير" : "Inv."} className="px-2 py-1.5 text-center"><span className="ltr-num">{d.count}</span></td>
                          <td data-label={ar ? "قطع" : "Items"} className="px-2 py-1.5 text-center"><span className="ltr-num">{d.items}</span></td>
                          <td data-label={ar ? "نقدي" : "Cash"} className="px-2 py-1.5 text-end text-green-700 dark:text-green-400"><span className="ltr-num">{money(d.cash)}</span></td>
                          <td data-label={ar ? "بطاقة" : "Card"} className="px-2 py-1.5 text-end text-blue-700 dark:text-blue-400"><span className="ltr-num">{money(d.card)}</span></td>
                          <td data-label={ar ? "إرجاع" : "Returns"} className="px-2 py-1.5 text-end text-red-600 dark:text-red-400"><span className="ltr-num">{d.returns > 0 ? `-${money(d.returns)}` : "—"}</span></td>
                          <td data-label={ar ? "الصافي" : "Net"} className="px-3 py-1.5 text-end font-semibold"><span className="ltr-num">{money(d.total)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Ledger */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground mb-2">
              {invoiceCount(filtered.length, ar)} · <span className="font-normal ltr-num">{rangeLabel}</span>
            </p>
            {isLoading ? (
              <p className="text-sm text-muted-foreground py-8 text-center">{ar ? "جارٍ التحميل..." : "Loading..."}</p>
            ) : filtered.length === 0 ? (
              <div className="py-10 text-center text-muted-foreground">
                <ShoppingBag className="w-8 h-8 mx-auto mb-2 opacity-40" />
                <p className="text-sm">{mine.length === 0 ? (ar ? "لا توجد عمليات مسجّلة لهذا الموظف بعد" : "No activity recorded for this employee yet") : (ar ? "لا توجد نتائج تطابق الفلاتر" : "Nothing matches the filters")}</p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {filtered.map((r) => {
                  const key = String(r.order.id);
                  const open = expanded === key;
                  return (
                    <div key={key} className={`border rounded-lg overflow-hidden ${r.gone ? "border-red-200 dark:border-red-900/60" : "border-border"}`} data-testid={`employee-invoice-${r.order.id}`}>
                      <button onClick={() => setExpanded(open ? null : key)} className="w-full flex items-center gap-3 px-3 py-2.5 text-start hover:bg-muted/40">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${r.gone ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" : methodColor(r.method)}`}>
                          {r.gone ? <Undo2 className="w-3.5 h-3.5" /> : r.method === "card" ? <CreditCard className="w-3.5 h-3.5" /> : r.method === "split" ? <Split className="w-3.5 h-3.5" /> : <Banknote className="w-3.5 h-3.5" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold ltr-num">#{r.order.id}</span>
                            {!r.gone && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${methodColor(r.method)}`}>{methodLabel(r.method)}</span>}
                            {r.returnedQty > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300">
                                <Undo2 className="w-2.5 h-2.5" />{r.gone ? (ar ? "مُعادة بالكامل" : "Returned") : ar ? "المُعاد منها" : "Returned"} <span className="ltr-num">{money(r.returned)}</span>
                              </span>
                            )}
                            {r.exchange && (
                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"><ArrowLeftRight className="w-2.5 h-2.5" />{ar ? "تبديل" : "Exchange"}</span>
                            )}
                            {r.discount > 0.004 && (
                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"><Tag className="w-2.5 h-2.5" />-{money(r.discount)}</span>
                            )}
                            <span className="text-[11px] text-muted-foreground"><span aria-hidden="true">· </span><span className="ltr-num">{format(r.date, "yyyy-MM-dd · hh:mm a")}</span></span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                            {pieceCount(r.gone ? r.returnedQty : r.qty, ar)}{r.items.length > 0 && ` · ${r.items.slice(0, 3).map((it) => itemName(it.name, it.productId) || `#${it.productId}`).join(tx("، ", ", "))}${r.items.length > 3 ? "…" : ""}`}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <p className={`text-sm font-bold ${r.gone ? "text-muted-foreground" : ""}`}><span className="ltr-num">{money(r.amount)}</span></p>
                          {r.method === "split" && !r.gone && <p className="text-[9px] text-muted-foreground"><span className="ltr-num">{money(r.cash)} + {money(r.card)}</span></p>}
                        </div>
                        <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
                      </button>
                      {open && (
                        <div className="border-t border-border bg-muted/20 px-3 py-2">
                          <table className="w-full text-xs">
                            <tbody>
                              {r.items.map((it, i) => (
                                <tr key={i} className={`border-b border-border/50 last:border-0 ${it.back ? "text-red-600 dark:text-red-400" : ""}`}>
                                  <td className="py-1.5 pe-2">
                                    {itemName(it.name, it.productId) || `#${it.productId}`}
                                    {(it.size || it.color) && <span className={it.back ? "" : "text-muted-foreground"}> · {[it.size, it.color].filter(Boolean).join(" · ")}</span>}
                                    {it.back && <span className="ms-1.5 text-[10px] font-bold">{ar ? "مُعادة" : "returned"}</span>}
                                  </td>
                                  <td className={`py-1.5 px-2 text-center ${it.back ? "" : "text-muted-foreground"}`}><span className="ltr-num">×{it.quantity}</span></td>
                                  <td className={`py-1.5 ps-2 text-end font-medium ${it.back ? "line-through" : ""}`}><span className="ltr-num">{money(it.price * it.quantity)}</span></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 mt-2 text-[11px] text-muted-foreground">
                            {r.discount > 0.004 && <span>{ar ? "خصم" : "Discount"}: <b className="text-amber-700 ltr-num">-{money(r.discount)}</b></span>}
                            {r.returned > 0 && <span>{ar ? "المُعاد للزبون" : "Given back"}: <b className="text-red-600 ltr-num">{money(r.returned)}</b></span>}
                            {!r.gone && <span>{ar ? "نقدي" : "Cash"}: <b className="ltr-num">{money(r.cash)}</b></span>}
                            {!r.gone && <span>{ar ? "بطاقة" : "Card"}: <b className="ltr-num">{money(r.card)}</b></span>}
                            <span>{ar ? "الإجمالي" : "Total"}: <b className="text-foreground ltr-num">{money(r.amount)}</b></span>
                          </div>
                          {r.note && <p className="mt-2 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 rounded px-2 py-1 whitespace-pre-wrap">{r.note}</p>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value, sub, tone, strong }: { label: string; value: string; sub?: string; tone?: "green" | "blue" | "purple" | "red"; strong?: boolean }) {
  const toneCls =
    tone === "green" ? "text-green-700 dark:text-green-400"
      : tone === "blue" ? "text-blue-700 dark:text-blue-400"
        : tone === "purple" ? "text-purple-700 dark:text-purple-400"
          : tone === "red" ? "text-red-600 dark:text-red-400"
            : "text-foreground";
  return (
    <div className={`rounded-lg border px-3 py-2 ${strong ? "border-foreground/30 bg-foreground/5" : "border-border bg-muted/20"}`}>
      <p className="text-[10px] text-muted-foreground truncate">{label}</p>
      <p className={`text-base font-bold leading-tight ${toneCls}`}><span className="ltr-num">{value}</span></p>
      {sub && <p className="mt-0.5 text-[10px] text-muted-foreground"><bdi>{sub}</bdi></p>}
    </div>
  );
}
