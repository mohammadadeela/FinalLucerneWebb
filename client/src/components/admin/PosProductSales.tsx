import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ar as arLocale, enUS } from "date-fns/locale";
import { ArrowLeftRight, ChevronDown, ChevronLeft, ChevronRight, Globe, Loader2, PackageOpen, ReceiptText, RotateCcw, Store, Truck, Undo2, X } from "lucide-react";
import type { ColorVariant, Product } from "@shared/schema";
import { sortSizes } from "@/lib/utils";
import { opens } from "@/lib/opens";
import { withSign } from "@/lib/withSign";
import { numberLabel } from "@/lib/offline-pos";
import { useOrderWindow } from "@/components/pos/OrderWindow";

/**
 * The sales button on the POS product window (admins only, beside the cost lock).
 *
 * Pressing it opens every invoice and sale of the product, one colour at a time: shop and
 * delivery invoices from the POS and the website orders, newest first, with the size, pieces,
 * what was paid and what came back. Totals at the top; tap a channel or a size to narrow the
 * list; tap a line to open its invoice (POS) or order (website).
 *
 * The list is the final result: only pieces that went out to a customer and stayed out. A piece
 * that left in an exchange (exchange invoice, or swapped onto a delivery invoice) is listed and
 * marked "exchange". What did not end as a sale — a website order not delivered yet, a piece
 * swapped for another one on its invoice, a piece that came back — sits under the list, closed,
 * so its invoice can still be found.
 */

type Channel = "store" | "delivery" | "web";

interface SaleRow {
  key: string;
  source: "pos" | "web";
  orderId: number;
  offlineNumber: string | null;
  createdAt: string;
  channel: Channel;
  status: string | null;
  counted: boolean;
  exchangeInvoice: boolean;
  swappedIn: boolean;
  swappedOut: boolean;
  /** pieces that came back and left the invoice (a delivery nobody took, or a return at the shop) */
  cameBack: boolean;
  customer: string | null;
  city: string | null;
  seller: string | null;
  payment: string;
  size: string | null;
  color: string | null;
  qty: number;
  unitPrice: number;
  paidUnit: number;
  exchanged: number;
  returned: number;
  kept: number;
  amount: number;
  /** when pieces of this line came back (exchange, return or swap); null when none did */
  backAt?: string | null;
}

interface SalesAnswer {
  productId: number;
  rows: SaleRow[];
  summary: {
    pieces: number;
    amount: number;
    invoices: number;
    exchanged: number;
    returned: number;
    pendingPieces: number;
    pendingOrders: number;
    store: { pieces: number; amount: number };
    delivery: { pieces: number; amount: number };
    web: { pieces: number; amount: number };
    bySize: { size: string; pieces: number }[];
    firstSale: string | null;
    lastSale: string | null;
  };
}

const money = (n: number) => withSign(n, (v) => `₪${(Math.round(v * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);

const PAGE = 60;

export function PosProductSales({
  product,
  initialColor,
  ar,
  onOpenInvoice,
}: {
  product: Product;
  /** The colour open in the product window, shown first. */
  initialColor?: string;
  ar: boolean;
  /** Opens a POS invoice in the invoice list (the window closes). */
  onOpenInvoice?: (invoiceId: number) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={ar ? "جميع مبيعات هذا المنتج" : "Every sale of this product"}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-2 border-border px-2.5 text-xs font-bold text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground active:scale-95"
        data-testid="pos-product-sales-button"
      >
        <ReceiptText className="h-4 w-4" />
        {ar ? "المبيعات" : "Sales"}
      </button>
      {open &&
        createPortal(
          <SalesWindow
            product={product}
            initialColor={initialColor}
            ar={ar}
            onClose={() => setOpen(false)}
            onOpenInvoice={
              onOpenInvoice
                ? (id) => {
                    setOpen(false);
                    onOpenInvoice(id);
                  }
                : undefined
            }
          />,
          document.body,
        )}
    </>
  );
}

/** A sale, or a piece that went out in an exchange (exchange invoice / swapped onto an invoice). */
const isExchangeOut = (r: SaleRow) => r.exchangeInvoice || r.swappedIn;
/** The final result: the piece went out to a customer and stayed out. */
const isFinal = (r: SaleRow) => r.counted && r.kept > 0;

interface ColorGroup {
  key: string;
  name: string;
  image: string;
  code: string | null;
  sizes: string[];
  rows: SaleRow[];
}

function SalesWindow({
  product,
  initialColor,
  ar,
  onClose,
  onOpenInvoice,
}: {
  product: Product;
  initialColor?: string;
  ar: boolean;
  onClose: () => void;
  onOpenInvoice?: (invoiceId: number) => void;
}) {
  const { data, isLoading, isError, refetch } = useQuery<SalesAnswer>({
    queryKey: ["/api/admin/products", product.id, "sales"],
    staleTime: 0,
  });
  const [channel, setChannel] = useState<"all" | Channel>("all");
  const [size, setSize] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [showOthers, setShowOthers] = useState(false);

  // Escape closes this window only, not the product window under it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  useEffect(() => { setShown(PAGE); setShowOthers(false); }, [channel, size]);

  /* ── one group per colour: the product's colours in their order, then any colour that only
        shows on old invoices. A sale with no colour belongs to the main (first) colour. ── */
  const groups = useMemo<ColorGroup[]>(() => {
    const variants = ((product.colorVariants as ColorVariant[] | undefined) || []).filter((v) => v?.name);
    const main = variants[0]?.name ?? "";
    const byKey = new Map<string, ColorGroup>();
    const make = (name: string, v?: ColorVariant): ColorGroup => ({
      key: name,
      name,
      image: v?.mainImage || product.mainImage || "",
      code: v?.colorCode || null,
      sizes: v ? v.sizes || [] : variants.length ? [] : ((product.sizes as string[]) || []),
      rows: [],
    });
    if (variants.length) for (const v of variants) byKey.set(v.name, make(v.name, v));
    else byKey.set("", make(""));
    for (const r of data?.rows ?? []) {
      const k = variants.length ? (r.color && r.color.trim() ? r.color : main) : "";
      if (!byKey.has(k)) byKey.set(k, make(k));
      byKey.get(k)!.rows.push(r);
    }
    return Array.from(byKey.values());
  }, [data, product]);
  const [colorKey, setColorKey] = useState<string>(() => {
    const variants = (product.colorVariants as ColorVariant[] | undefined) || [];
    return initialColor && variants.some((v) => v.name === initialColor) ? initialColor : variants[0]?.name ?? "";
  });
  const group = groups.find((g) => g.key === colorKey) ?? groups[0];
  const many = groups.length > 1;
  useEffect(() => {
    setChannel("all");
    setSize(null);
  }, [colorKey]);

  /* ── the picked colour's totals: pieces sold, pieces that went out in exchanges, money ── */
  const s = useMemo(() => {
    const all = group?.rows ?? [];
    const counted = all.filter((r) => r.counted);
    const sold = counted.filter((r) => !isExchangeOut(r));
    const swapped = counted.filter(isExchangeOut);
    const sum = (list: SaleRow[], f: (r: SaleRow) => number) => list.reduce((acc, r) => acc + f(r), 0);
    // Per size: pieces sold, pieces that went out in an exchange, and pieces that were sold but
    // came back (brought back for an exchange, swapped on their invoice, or returned).
    type SizeCount = { sold: number; exchanged: number; back: number; returned: number };
    const bySize = new Map<string, SizeCount>();
    const at = (r: SaleRow) => {
      const k = r.size || "";
      const b = bySize.get(k) ?? { sold: 0, exchanged: 0, back: 0, returned: 0 };
      bySize.set(k, b);
      return b;
    };
    for (const r of counted) {
      if (r.kept > 0) {
        if (isExchangeOut(r)) at(r).exchanged += r.kept;
        else at(r).sold += r.kept;
      }
      if (r.exchanged > 0) at(r).back += r.exchanged;
      if (r.returned > 0) at(r).returned += r.returned;
    }
    const swappedAway = all.filter((r) => r.swappedOut);
    for (const r of swappedAway) at(r).back += r.qty;
    const cameBack = all.filter((r) => r.cameBack);
    for (const r of cameBack) at(r).returned += r.qty;
    const pending = all.filter((r) => r.source === "web" && !r.counted);
    const channelPieces = (c: Channel) => sum(counted.filter((r) => r.channel === c), (r) => r.kept);
    return {
      out: sum(counted, (r) => r.kept),
      pieces: sum(sold, (r) => r.kept),
      exchangedOut: sum(swapped, (r) => r.kept),
      amount: sum(counted, (r) => r.amount),
      invoices: new Set(counted.filter((r) => r.kept > 0).map((r) => `${r.source}-${r.orderId}`)).size,
      returned: sum(counted, (r) => r.returned) + sum(cameBack, (r) => r.qty),
      exchangedBack: sum(counted, (r) => r.exchanged) + sum(swappedAway, (r) => r.qty),
      pendingPieces: sum(pending, (r) => r.qty),
      pendingOrders: new Set(pending.map((r) => r.orderId)).size,
      store: channelPieces("store"),
      delivery: channelPieces("delivery"),
      web: channelPieces("web"),
      bySize: sortSizes(Array.from(bySize.keys())).concat(bySize.has("") ? [""] : []).map((k) => ({ size: k, ...bySize.get(k)! })),
      lastSale: counted.length ? counted[0].createdAt : null,
    };
  }, [group]);

  /* ── A piece that came back and then sold again ──
     Per size of this colour, in date order: a piece that comes back (brought back for an exchange,
     returned, or swapped on its invoice) waits; the next sale of that size takes it. Both lines are
     then marked, so the list shows it came back on one invoice and sold again on another. */
  const resale = useMemo(() => {
    const from = new Map<string, number[]>();
    const to = new Map<string, number[]>();
    const bySizeCount = new Map<string, number>();
    const add = (m: Map<string, number[]>, k: string, id: number) => {
      const list = m.get(k) ?? [];
      if (!list.includes(id)) list.push(id);
      m.set(k, list);
    };
    type Ev = { at: string; back: boolean; row: SaleRow; n: number };
    const bySize = new Map<string, Ev[]>();
    for (const r of group?.rows ?? []) {
      const k = r.size || "";
      const list = bySize.get(k) ?? [];
      bySize.set(k, list);
      const back = r.swappedOut || r.cameBack ? r.qty : r.counted ? r.exchanged + r.returned : 0;
      if (back > 0) list.push({ at: r.backAt || r.createdAt, back: true, row: r, n: back });
      if (isFinal(r)) list.push({ at: r.createdAt, back: false, row: r, n: r.kept });
    }
    bySize.forEach((list, k) => {
      list.sort((a, b) => a.at.localeCompare(b.at) || (a.back === b.back ? 0 : a.back ? -1 : 1));
      const pool: { row: SaleRow; n: number }[] = [];
      for (const ev of list) {
        if (ev.back) {
          pool.push({ row: ev.row, n: ev.n });
          continue;
        }
        let need = ev.n;
        while (need > 0 && pool.length) {
          const p = pool[0];
          const take = Math.min(need, p.n);
          p.n -= take;
          need -= take;
          add(from, ev.row.key, p.row.orderId);
          add(to, p.row.key, ev.row.orderId);
          bySizeCount.set(k, (bySizeCount.get(k) || 0) + take);
          if (p.n === 0) pool.shift();
        }
      }
    });
    return { from, to, bySize: bySizeCount };
  }, [group]);

  const rows = useMemo(
    () =>
      (group?.rows ?? []).filter(
        (r) => (channel === "all" || r.channel === channel) && (size === null || (r.size || "") === size),
      ),
    [group, channel, size],
  );
  const finals = useMemo(() => rows.filter(isFinal), [rows]);
  const others = useMemo(() => rows.filter((r) => !isFinal(r)), [rows]);
  const listTotals = useMemo(() => {
    const c = rows.filter((r) => r.counted);
    return {
      pieces: c.filter((r) => !isExchangeOut(r)).reduce((acc, r) => acc + r.kept, 0),
      exchanged: c.filter(isExchangeOut).reduce((acc, r) => acc + r.kept, 0),
      amount: c.reduce((acc, r) => acc + r.amount, 0),
    };
  }, [rows]);

  const locale = ar ? arLocale : enUS;
  const when = (iso: string) => format(new Date(iso), "d MMM yyyy · HH:mm", { locale });
  const channels = (["store", "delivery", "web"] as const).filter((c) => (group?.rows ?? []).some((r) => r.channel === c));
  const channelLabel = (c: Channel) => (c === "store" ? (ar ? "المتجر" : "Shop") : c === "delivery" ? (ar ? "توصيل" : "Delivery") : ar ? "الموقع" : "Website");
  const ChannelIcon = ({ c, className }: { c: Channel; className?: string }) =>
    c === "store" ? <Store className={className} /> : c === "delivery" ? <Truck className={className} /> : <Globe className={className} />;
  const paymentLabel = (r: SaleRow) => {
    if (r.source === "web") return r.payment.toLowerCase() === "cash on delivery" ? (ar ? "عند الاستلام" : "On delivery") : ar ? "دفع إلكتروني" : "Online";
    return r.payment === "card" ? (ar ? "بطاقة" : "Card") : r.payment === "split" ? (ar ? "مختلط" : "Split") : ar ? "نقدي" : "Cash";
  };
  const statusLabel = (st: string) =>
    ({
      Pending: ar ? "قيد الانتظار" : "Pending",
      ReadyForPickup: ar ? "جاهز للاستلام" : "Ready for pickup",
      OnTheWay: ar ? "في الطريق" : "On the way",
    })[st] ?? (ar ? "لم يصل بعد" : "Not delivered yet");
  const Back = ar ? ChevronLeft : ChevronRight;

  const { openOrder, orderWindow } = useOrderWindow();
  const openRow = (r: SaleRow) => {
    if (r.source === "pos") onOpenInvoice?.(r.orderId);
    else void openOrder(r.orderId);
  };

  /** Why a line is not a sale, in plain words. */
  const whyNot = (r: SaleRow): string => {
    if (r.source === "web" && !r.counted) return ar ? "لم يصل إلى الزبون بعد، ويُحتسب عند استلامه" : "Not delivered yet — counts once delivered";
    if (r.cameBack && r.channel === "delivery") return ar ? "أُعيدت مع التوصيل، ولم تُبَع" : "Came back with the courier — not sold";
    if (r.cameBack) return ar ? "أُعيدت إلى المتجر، ولم تُبَع" : "Brought back to the shop — not sold";
    if (r.swappedOut) return ar ? "استُبدلت بقطعة أخرى على الفاتورة نفسها، ولم تُبَع" : "Swapped for another piece on the invoice — not sold";
    if (r.exchanged > 0 && r.returned > 0) return ar ? "أُعيدت كاملةً (تبديل وإرجاع)، ولم تُبَع" : "All came back (exchange and return) — not sold";
    if (r.exchanged > 0) return ar ? "أُعيدت واستُبدلت بقطعة أخرى، ولم تُبَع" : "Brought back for an exchange — not sold";
    if (r.returned > 0) return ar ? "أُعيدت، ولم تُبَع" : "Returned — not sold";
    return ar ? "غير محتسبة" : "Not counted";
  };

  const renderRow = (r: SaleRow) => {
                    const clickable = r.source === "web" || !!onOpenInvoice;
                    return (
                      <button
                        key={r.key}
                        type="button"
                        disabled={!clickable}
                        onClick={() => openRow(r)}
                        className={`w-full rounded-2xl border border-border p-3 text-start transition-colors ${
                          clickable ? "hover:border-foreground/30 hover:bg-muted/40 active:scale-[0.99]" : ""
                        } ${!isFinal(r) ? "opacity-75" : ""}`}
                        data-testid={`pos-sales-row-${r.key}`}
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              r.channel === "store"
                                ? "bg-pink-50 text-pink-600 dark:bg-pink-950/30"
                                : r.channel === "delivery"
                                  ? "bg-sky-50 text-sky-600 dark:bg-sky-950/30"
                                  : "bg-violet-50 text-violet-600 dark:bg-violet-950/30"
                            }`}
                          >
                            <ChannelIcon c={r.channel} className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="ltr-num font-bold" dir="ltr">
                                #{r.orderId}
                              </span>
                              {r.offlineNumber && (
                                <span className="ltr-num text-[11px] text-muted-foreground" dir="ltr">
                                  {numberLabel(r.offlineNumber)}
                                </span>
                              )}
                              <span className="text-xs text-muted-foreground">
                                {channelLabel(r.channel)} · {paymentLabel(r)}
                              </span>
                              {r.exchangeInvoice && (
                                <Tag tone="violet">
                                  <ArrowLeftRight className="h-3 w-3" />
                                  {ar ? "خرجت ضمن تبديل" : "Out in an exchange"}
                                </Tag>
                              )}
                              {r.swappedIn && !r.exchangeInvoice && (
                                <Tag tone="violet">
                                  <ArrowLeftRight className="h-3 w-3" />
                                  {ar ? "خرجت ضمن تبديل على الفاتورة" : "Swapped onto the invoice"}
                                </Tag>
                              )}
                              {r.source === "web" && !r.counted && r.status && <Tag tone="amber">{statusLabel(r.status)}</Tag>}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                              <span>{when(r.createdAt)}</span>
                              {(r.customer || r.city) && <span>· {[r.customer, r.city].filter(Boolean).join("، ")}</span>}
                              {r.seller && <span>· {ar ? "البائع" : "By"} {r.seller}</span>}
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              {r.size && (
                                <span className="rounded-lg bg-foreground px-2 py-0.5 text-xs font-bold text-background">
                                  {ar ? "مقاس" : "Size"} {r.size}
                                </span>
                              )}
                              {r.color && !many && <span className="rounded-lg bg-muted px-2 py-0.5 text-xs font-semibold">{r.color}</span>}
                              {!isFinal(r) ? (
                                <Tag tone="muted">{whyNot(r)}</Tag>
                              ) : (
                                <span className="ltr-num text-xs font-semibold" dir="ltr">
                                  {r.kept} × {money(r.paidUnit)}
                                  {Math.abs(r.paidUnit - r.unitPrice) > 0.009 && (
                                    <span className="ms-1 font-normal text-muted-foreground line-through">{money(r.unitPrice)}</span>
                                  )}
                                </span>
                              )}
                              {isFinal(r) && r.returned > 0 && (
                                <Tag tone="red">
                                  <Undo2 className="h-3 w-3" />
                                  {ar ? `أُعيد منها ${r.returned}` : `${r.returned} returned`}
                                </Tag>
                              )}
                              {isFinal(r) && r.exchanged > 0 && (
                                <Tag tone="amber">
                                  <ArrowLeftRight className="h-3 w-3" />
                                  {ar ? `استُبدل منها ${r.exchanged}` : `${r.exchanged} exchanged back`}
                                </Tag>
                              )}
                              {resale.from.has(r.key) && (
                                <Tag tone="emerald">
                                  <RotateCcw className="h-3 w-3" />
                                  {ar
                                    ? `بيعت من جديد بعد إرجاعها من ${resale.from.get(r.key)!.map((id) => `#${id}`).join("، ")}`
                                    : `Sold again after it came back from ${resale.from.get(r.key)!.map((id) => `#${id}`).join(", ")}`}
                                </Tag>
                              )}
                              {resale.to.has(r.key) && (
                                <Tag tone="emerald">
                                  <RotateCcw className="h-3 w-3" />
                                  {ar
                                    ? `أُعيدت وبيعت من جديد على ${resale.to.get(r.key)!.map((id) => `#${id}`).join("، ")}`
                                    : `Came back, sold again on ${resale.to.get(r.key)!.map((id) => `#${id}`).join(", ")}`}
                                </Tag>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1 self-center">
                            {isFinal(r) && (
                              <span className="ltr-num text-base font-bold" dir="ltr">
                                {money(r.amount)}
                              </span>
                            )}
                            {clickable && <Back className="h-4 w-4 text-muted-foreground" />}
                          </div>
                        </div>
                      </button>
                    );
                    };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      dir={ar ? "rtl" : "ltr"}
    >
      <div
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-background shadow-2xl sm:max-w-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="pos-product-sales"
      >
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-border p-4 sm:p-5">
          {group?.image || product.mainImage ? (
            <img {...opens(group?.image || product.mainImage, (ar && (product as any).nameAr) || product.name)} src={group?.image || product.mainImage} alt="" className="h-14 w-12 shrink-0 rounded-xl object-cover" />
          ) : (
            <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-muted">
              <ReceiptText className="h-5 w-5 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-muted-foreground">{ar ? "كل مبيعات" : "Every sale of"}</p>
            <h3 className="truncate text-lg font-bold leading-tight">
              {(ar && (product as any).nameAr) || product.name}
              {many && group?.name ? <span className="text-muted-foreground"> · {group.name}</span> : null}
            </h3>
            {s?.lastSale && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {ar ? "آخر المبيعات" : "Last sale"} {when(s.lastSale)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border-2 border-border text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground active:scale-95"
            aria-label={ar ? "إغلاق" : "Close"}
            data-testid="pos-product-sales-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {isLoading ? (
            <div className="flex items-center justify-center py-20 text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : isError || !data || !group ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
              {ar ? "تعذّر تحميل المبيعات" : "Couldn't load the sales"}
              <button type="button" onClick={() => refetch()} className="rounded-xl border-2 border-border px-4 py-2 text-xs font-bold text-foreground active:scale-95">
                {ar ? "إعادة المحاولة" : "Try again"}
              </button>
            </div>
          ) : data.rows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center" data-testid="pos-sales-empty">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted">
                <PackageOpen className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="font-semibold">{ar ? "لا توجد مبيعات لهذا المنتج بعد" : "No sales of this product yet"}</p>
            </div>
          ) : (
            <div className="space-y-4 p-4 sm:p-5">
              {/* Colours: each one on its own */}
              {many && (
                <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 sm:-mx-5 sm:px-5">
                  {groups.map((g) => {
                    const on = g.key === group.key;
                    const pcs = g.rows.filter(isFinal).reduce((acc, r) => acc + r.kept, 0);
                    return (
                      <button
                        key={g.key || "-"}
                        type="button"
                        onClick={() => setColorKey(g.key)}
                        className="flex w-[3.75rem] shrink-0 flex-col items-center gap-1"
                        data-testid={`pos-sales-color-${g.key}`}
                      >
                        <span
                          className={`relative block h-[4.5rem] w-[3.75rem] overflow-hidden rounded-2xl border-2 transition-all ${
                            on ? "border-foreground shadow-md" : "border-transparent opacity-60 hover:opacity-90"
                          }`}
                        >
                          {g.image ? (
                            <img src={g.image} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <span className="block h-full w-full" style={{ background: g.code || "hsl(var(--muted))" }} />
                          )}
                          <span
                            className={`absolute bottom-1 end-1 min-w-[1.25rem] rounded-full px-1 text-center text-[11px] font-extrabold leading-5 shadow-sm ${
                              on ? "bg-foreground text-background" : "bg-background text-foreground"
                            }`}
                          >
                            {pcs}
                          </span>
                        </span>
                        <span className={`w-full truncate text-center text-[11px] leading-tight ${on ? "font-bold" : "text-muted-foreground"}`}>{g.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {group.rows.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
                    <PackageOpen className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <p className="text-sm font-semibold text-muted-foreground">{ar ? "لا توجد مبيعات لهذا اللون بعد" : "No sales of this colour yet"}</p>
                </div>
              ) : (
              <>
              {/* Totals */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat
                  label={ar ? "قطع مباعة" : "Pieces sold"}
                  value={String(s.pieces)}
                  note={s.exchangedOut > 0 ? (ar ? `+ ${s.exchangedOut} خرجت ضمن تبديل` : `+ ${s.exchangedOut} out in exchanges`) : undefined}
                  strong
                />
                <Stat label={ar ? "المبلغ" : "Amount"} value={money(s.amount)} />
                <Stat label={ar ? "فواتير" : "Invoices"} value={String(s.invoices)} />
                <Stat
                  label={ar ? "مُعادة / مستبدلة" : "Returned / exchanged"}
                  value={s.returned + s.exchangedBack > 0 ? `${s.returned} / ${s.exchangedBack}` : "—"}
                />
              </div>

              {s.pendingOrders > 0 && (
                <p className="rounded-2xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                  {ar
                    ? `${s.pendingOrders} ${s.pendingOrders === 1 ? "طلب" : "طلبات"} من الموقع لم تصل بعد (${s.pendingPieces} ${s.pendingPieces === 1 ? "قطعة" : "قطع"}) — غير محتسبة في المجموع`
                    : `${s.pendingOrders} website ${s.pendingOrders === 1 ? "order" : "orders"} not delivered yet (${s.pendingPieces} pcs) — not in the totals`}
                </p>
              )}

              {/* Channel */}
              {channels.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  <Chip active={channel === "all"} onClick={() => setChannel("all")}>
                    {ar ? "الكل" : "All"}
                    <span className="opacity-60">{s.out}</span>
                  </Chip>
                  {channels.map((c) => (
                    <Chip key={c} active={channel === c} onClick={() => setChannel(c)}>
                      <ChannelIcon c={c} className="h-3.5 w-3.5" />
                      {channelLabel(c)}
                      <span className="opacity-60">{s[c]}</span>
                    </Chip>
                  ))}
                </div>
              )}

              {/* Sizes */}
              {s.bySize.length > 0 && !(s.bySize.length === 1 && !s.bySize[0].size) && (
                <div>
                  <p className="mb-1.5 text-xs font-bold text-muted-foreground">{ar ? "حسب المقاس" : "By size"}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {s.bySize.map((b) => (
                      <button
                        key={b.size || "-"}
                        type="button"
                        onClick={() => setSize(size === b.size ? null : b.size)}
                        className={`flex min-w-[3.5rem] flex-col items-center rounded-xl border-2 px-2.5 py-1 leading-tight transition-colors active:scale-95 ${
                          size === b.size
                            ? "border-foreground bg-foreground text-background"
                            : b.sold + b.exchanged === 0
                              ? "border-dashed border-amber-300 hover:border-amber-500 dark:border-amber-700"
                              : "border-border hover:border-foreground/40"
                        }`}
                        data-testid={`pos-sales-size-${b.size || "none"}`}
                      >
                        <span className="text-sm font-bold">{b.size || (ar ? "بدون" : "None")}</span>
                        {(b.sold > 0 || b.exchanged + b.back + b.returned === 0) && (
                          <span className={`text-[11px] ${size === b.size ? "opacity-80" : "text-muted-foreground"}`}>
                            {ar ? `مباع ${b.sold}` : `${b.sold} sold`}
                          </span>
                        )}
                        {b.back > 0 && (
                          <span className={`text-[10.5px] font-semibold ${size === b.size ? "text-amber-200" : "text-amber-700 dark:text-amber-400"}`}>
                            {ar ? `بيعت واستُبدلت ${b.back}` : `${b.back} sold, swapped back`}
                          </span>
                        )}
                        {b.returned > 0 && (
                          <span className={`text-[10.5px] font-semibold ${size === b.size ? "text-rose-200" : "text-rose-600 dark:text-rose-400"}`}>
                            {ar ? `بيعت وأُعيدت ${b.returned}` : `${b.returned} sold, returned`}
                          </span>
                        )}
                        {(resale.bySize.get(b.size || "") || 0) > 0 && (
                          <span className={`text-[10.5px] font-semibold ${size === b.size ? "text-emerald-200" : "text-emerald-700 dark:text-emerald-400"}`}>
                            {ar ? `بيعت من جديد ${resale.bySize.get(b.size || "")}` : `${resale.bySize.get(b.size || "")} sold again`}
                          </span>
                        )}
                        {b.exchanged > 0 && (
                          <span className={`text-[10px] font-semibold ${size === b.size ? "text-violet-200" : "text-violet-600 dark:text-violet-400"}`}>
                            {ar ? `بدل ${b.exchanged}` : `${b.exchanged} exch.`}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Lines */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-muted-foreground">
                  <span>
                    {listTotals.pieces + listTotals.exchanged} {ar ? (listTotals.pieces + listTotals.exchanged === 1 ? "قطعة خرجت" : "قطع خرجت") : listTotals.pieces + listTotals.exchanged === 1 ? "piece out" : "pieces out"}
                    {listTotals.exchanged > 0 && (ar ? ` · ${listTotals.pieces} مباعة · ${listTotals.exchanged} بديلة` : ` · ${listTotals.pieces} sold · ${listTotals.exchanged} exch.`)}
                  </span>
                  {(channel !== "all" || size !== null) && <span className="ltr-num">{money(listTotals.amount)}</span>}
                </div>
                {finals.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                    {others.length > 0
                      ? ar ? "لم تبقَ أي قطعة مباعة هنا، والتفاصيل في الأسفل" : "No piece stayed sold here — details below"
                      : ar ? "لم تُبَع أي قطعة هنا" : "Nothing sold here"}
                  </p>
                ) : (
                  <div className="space-y-2">{finals.slice(0, shown).map((r) => renderRow(r))}</div>
                )}
                {finals.length > shown && (
                  <button
                    type="button"
                    onClick={() => setShown((n) => n + PAGE)}
                    className="mt-3 w-full rounded-2xl border-2 border-border py-2.5 text-sm font-bold text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground active:scale-[0.99]"
                  >
                    {ar ? `عرض المزيد (${finals.length - shown})` : `Show more (${finals.length - shown})`}
                  </button>
                )}

                {/* What did not end as a sale: closed, so the list above is the final result */}
                {others.length > 0 && (
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => setShowOthers((v) => !v)}
                      className="flex w-full items-center justify-between rounded-2xl bg-muted/60 px-3 py-2.5 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
                      aria-expanded={showOthers || finals.length === 0}
                      data-testid="pos-sales-others-toggle"
                    >
                      <span>
                        {ar ? `غير محتسبة ضمن المبيعات (${others.length})` : `Not counted as sales (${others.length})`}
                        <span className="ms-1.5 font-medium opacity-80">
                          {ar ? "— قيد التوصيل أو مستبدلة أو مُعادة" : "— on the way, swapped or returned"}
                        </span>
                      </span>
                      <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${showOthers || finals.length === 0 ? "rotate-180" : ""}`} />
                    </button>
                    {(showOthers || finals.length === 0) && <div className="mt-2 space-y-2">{others.map((r) => renderRow(r))}</div>}
                  </div>
                )}
              </div>
              </>
              )}
            </div>
          )}
        </div>
      </div>
      {/* (React passes a press in it on to this window, which would close.) */}
      {orderWindow && <div onClick={(e) => e.stopPropagation()}>{orderWindow}</div>}
    </div>
  );
}

function Stat({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl px-3 py-2.5 ${strong ? "bg-foreground text-background" : "bg-muted/60"}`}>
      <p className={`text-[11px] font-semibold ${strong ? "opacity-75" : "text-muted-foreground"}`}>{label}</p>
      <p className="ltr-num mt-0.5 text-xl font-bold leading-tight" dir="ltr">
        {value}
      </p>
      {note && <p className={`mt-0.5 text-[10px] font-semibold ${strong ? "opacity-75" : "text-muted-foreground"}`}>{note}</p>}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-8 items-center gap-1.5 rounded-full border-2 px-3 text-xs font-bold transition-colors active:scale-95 ${
        active ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function Tag({ tone, children }: { tone: "red" | "amber" | "violet" | "sky" | "emerald" | "muted"; children: ReactNode }) {
  const tones = {
    emerald: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300",
    red: "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300",
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
    violet: "bg-violet-50 text-violet-700 dark:bg-violet-950/30 dark:text-violet-300",
    sky: "bg-sky-50 text-sky-700 dark:bg-sky-950/30 dark:text-sky-300",
    muted: "bg-muted text-muted-foreground",
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${tones[tone]}`}>{children}</span>;
}
