import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ar as arLocale, enUS } from "date-fns/locale";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Globe, Loader2, PackageOpen, ReceiptText, Store, Truck, Undo2, X } from "lucide-react";

/**
 * The sales button on the POS product window (admins only, beside the cost lock).
 *
 * Pressing it opens every invoice and sale of the product: shop and delivery invoices from
 * the POS and the website orders, newest first, with the size, colour, pieces, what was paid
 * and what came back. Totals at the top; tap a channel or a size to narrow the list; tap a
 * line to open its invoice (POS) or order (website).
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

const money = (n: number) => `₪${(Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

const PAGE = 60;

export function PosProductSales({
  productId,
  productName,
  productImage,
  ar,
  onOpenInvoice,
}: {
  productId: number;
  productName: string;
  productImage?: string;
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
        title={ar ? "كل مبيعات هالمنتج" : "Every sale of this product"}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-2 border-border px-2.5 text-xs font-bold text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground active:scale-95"
        data-testid="pos-product-sales-button"
      >
        <ReceiptText className="h-4 w-4" />
        {ar ? "المبيعات" : "Sales"}
      </button>
      {open &&
        createPortal(
          <SalesWindow
            productId={productId}
            productName={productName}
            productImage={productImage}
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

function SalesWindow({
  productId,
  productName,
  productImage,
  ar,
  onClose,
  onOpenInvoice,
}: {
  productId: number;
  productName: string;
  productImage?: string;
  ar: boolean;
  onClose: () => void;
  onOpenInvoice?: (invoiceId: number) => void;
}) {
  const { data, isLoading, isError, refetch } = useQuery<SalesAnswer>({
    queryKey: ["/api/admin/products", productId, "sales"],
    staleTime: 0,
  });
  const [channel, setChannel] = useState<"all" | Channel>("all");
  const [size, setSize] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);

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

  useEffect(() => setShown(PAGE), [channel, size]);

  const rows = useMemo(
    () =>
      (data?.rows ?? []).filter(
        (r) => (channel === "all" || r.channel === channel) && (size === null || (r.size || "") === size),
      ),
    [data, channel, size],
  );
  const listTotals = useMemo(() => {
    const c = rows.filter((r) => r.counted);
    return { pieces: c.reduce((s, r) => s + r.kept, 0), amount: c.reduce((s, r) => s + r.amount, 0) };
  }, [rows]);

  const locale = ar ? arLocale : enUS;
  const when = (iso: string) => format(new Date(iso), "d MMM yyyy · HH:mm", { locale });
  const s = data?.summary;
  const channels = (["store", "delivery", "web"] as const).filter((c) => (data?.rows ?? []).some((r) => r.channel === c));
  const channelLabel = (c: Channel) => (c === "store" ? (ar ? "المحل" : "Shop") : c === "delivery" ? (ar ? "توصيل" : "Delivery") : ar ? "الموقع" : "Website");
  const ChannelIcon = ({ c, className }: { c: Channel; className?: string }) =>
    c === "store" ? <Store className={className} /> : c === "delivery" ? <Truck className={className} /> : <Globe className={className} />;
  const paymentLabel = (r: SaleRow) => {
    if (r.source === "web") return r.payment.toLowerCase() === "cash on delivery" ? (ar ? "عند الاستلام" : "On delivery") : ar ? "أونلاين" : "Online";
    return r.payment === "card" ? (ar ? "بطاقة" : "Card") : r.payment === "split" ? (ar ? "مختلط" : "Split") : ar ? "نقدي" : "Cash";
  };
  const statusLabel = (st: string) =>
    ({
      Pending: ar ? "قيد الانتظار" : "Pending",
      ReadyForPickup: ar ? "جاهز للاستلام" : "Ready for pickup",
      OnTheWay: ar ? "في الطريق" : "On the way",
    })[st] ?? (ar ? "لسا ما وصل" : "Not delivered yet");
  const Back = ar ? ChevronLeft : ChevronRight;

  const openRow = (r: SaleRow) => {
    if (r.source === "pos") onOpenInvoice?.(r.orderId);
    else window.open(`/admin/orders?open=${r.orderId}`, "_blank", "noopener");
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
          {productImage ? (
            <img src={productImage} alt="" className="h-14 w-12 shrink-0 rounded-xl object-cover" />
          ) : (
            <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-muted">
              <ReceiptText className="h-5 w-5 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-muted-foreground">{ar ? "كل مبيعات" : "Every sale of"}</p>
            <h3 className="truncate text-lg font-bold leading-tight">{productName}</h3>
            {s?.lastSale && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {ar ? "آخر بيعة" : "Last sale"} {when(s.lastSale)}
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
          ) : isError || !data || !s ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
              {ar ? "ما قدرنا نجيب المبيعات" : "Couldn't load the sales"}
              <button type="button" onClick={() => refetch()} className="rounded-xl border-2 border-border px-4 py-2 text-xs font-bold text-foreground active:scale-95">
                {ar ? "جرّب مرة تانية" : "Try again"}
              </button>
            </div>
          ) : data.rows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted">
                <PackageOpen className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="font-semibold">{ar ? "لسا ما انباع من هالمنتج" : "No sales of this product yet"}</p>
            </div>
          ) : (
            <div className="space-y-4 p-4 sm:p-5">
              {/* Totals */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label={ar ? "قطع انباعت" : "Pieces sold"} value={String(s.pieces)} strong />
                <Stat label={ar ? "المبلغ" : "Amount"} value={money(s.amount)} />
                <Stat label={ar ? "فواتير" : "Invoices"} value={String(s.invoices)} />
                <Stat
                  label={ar ? "رجع / تبديل" : "Returned / exchanged"}
                  value={s.returned + s.exchanged > 0 ? `${s.returned} / ${s.exchanged}` : "—"}
                />
              </div>

              {s.pendingOrders > 0 && (
                <p className="rounded-2xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                  {ar
                    ? `${s.pendingOrders} ${s.pendingOrders === 1 ? "طلب" : "طلبات"} من الموقع لسا ما وصلت (${s.pendingPieces} ${s.pendingPieces === 1 ? "قطعة" : "قطع"}) — مش محسوبة بالمجموع`
                    : `${s.pendingOrders} website ${s.pendingOrders === 1 ? "order" : "orders"} not delivered yet (${s.pendingPieces} pcs) — not in the totals`}
                </p>
              )}

              {/* Channel */}
              {channels.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  <Chip active={channel === "all"} onClick={() => setChannel("all")}>
                    {ar ? "الكل" : "All"}
                    <span className="opacity-60">{s.pieces}</span>
                  </Chip>
                  {channels.map((c) => (
                    <Chip key={c} active={channel === c} onClick={() => setChannel(c)}>
                      <ChannelIcon c={c} className="h-3.5 w-3.5" />
                      {channelLabel(c)}
                      <span className="opacity-60">{s[c].pieces}</span>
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
                        className={`flex min-w-[3.25rem] flex-col items-center rounded-xl border-2 px-2.5 py-1 transition-colors active:scale-95 ${
                          size === b.size ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground/40"
                        }`}
                        data-testid={`pos-sales-size-${b.size || "none"}`}
                      >
                        <span className="text-sm font-bold">{b.size || (ar ? "بدون" : "None")}</span>
                        <span className={`text-[11px] ${size === b.size ? "opacity-80" : "text-muted-foreground"}`}>
                          {b.pieces} {ar ? (b.pieces === 1 ? "قطعة" : "قطع") : "pcs"}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Lines */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-muted-foreground">
                  <span>
                    {rows.length} {ar ? (rows.length === 1 ? "بيعة" : "بيعات") : rows.length === 1 ? "line" : "lines"}
                  </span>
                  {(channel !== "all" || size !== null) && (
                    <span className="ltr-num">
                      {listTotals.pieces} {ar ? "قطع" : "pcs"} · {money(listTotals.amount)}
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {rows.slice(0, shown).map((r) => {
                    const clickable = r.source === "web" || !!onOpenInvoice;
                    return (
                      <button
                        key={r.key}
                        type="button"
                        disabled={!clickable}
                        onClick={() => openRow(r)}
                        className={`w-full rounded-2xl border border-border p-3 text-start transition-colors ${
                          clickable ? "hover:border-foreground/30 hover:bg-muted/40 active:scale-[0.99]" : ""
                        } ${!r.counted ? "opacity-70" : ""}`}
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
                                  {r.offlineNumber}
                                </span>
                              )}
                              <span className="text-xs text-muted-foreground">
                                {channelLabel(r.channel)} · {paymentLabel(r)}
                              </span>
                              {r.exchangeInvoice && <Tag tone="violet">{ar ? "فاتورة تبديل" : "Exchange invoice"}</Tag>}
                              {r.swappedIn && <Tag tone="sky">{ar ? "بدل قطعة تانية" : "Swapped in"}</Tag>}
                              {r.source === "web" && !r.counted && r.status && <Tag tone="amber">{statusLabel(r.status)}</Tag>}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                              <span>{when(r.createdAt)}</span>
                              {(r.customer || r.city) && <span>· {[r.customer, r.city].filter(Boolean).join("، ")}</span>}
                              {r.seller && <span>· {ar ? "البايع" : "By"} {r.seller}</span>}
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              {r.size && (
                                <span className="rounded-lg bg-foreground px-2 py-0.5 text-xs font-bold text-background">
                                  {ar ? "مقاس" : "Size"} {r.size}
                                </span>
                              )}
                              {r.color && <span className="rounded-lg bg-muted px-2 py-0.5 text-xs font-semibold">{r.color}</span>}
                              {r.swappedOut ? (
                                <Tag tone="muted">
                                  <ArrowLeftRight className="h-3 w-3" />
                                  {ar ? `${r.qty} انبدلت بقطعة تانية` : `${r.qty} swapped for another piece`}
                                </Tag>
                              ) : (
                                <span className="ltr-num text-xs font-semibold" dir="ltr">
                                  {r.qty} × {money(r.paidUnit)}
                                  {Math.abs(r.paidUnit - r.unitPrice) > 0.009 && (
                                    <span className="ms-1 font-normal text-muted-foreground line-through">{money(r.unitPrice)}</span>
                                  )}
                                </span>
                              )}
                              {r.returned > 0 && (
                                <Tag tone="red">
                                  <Undo2 className="h-3 w-3" />
                                  {ar ? `رجع ${r.returned}` : `${r.returned} returned`}
                                </Tag>
                              )}
                              {r.exchanged > 0 && (
                                <Tag tone="amber">
                                  <ArrowLeftRight className="h-3 w-3" />
                                  {ar ? `تبديل ${r.exchanged}` : `${r.exchanged} exchanged`}
                                </Tag>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1 self-center">
                            {!r.swappedOut && (
                              <span className={`ltr-num text-base font-bold ${r.counted ? "" : "text-muted-foreground"}`} dir="ltr">
                                {money(r.amount)}
                              </span>
                            )}
                            {clickable && <Back className="h-4 w-4 text-muted-foreground" />}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {rows.length > shown && (
                  <button
                    type="button"
                    onClick={() => setShown((n) => n + PAGE)}
                    className="mt-3 w-full rounded-2xl border-2 border-border py-2.5 text-sm font-bold text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground active:scale-[0.99]"
                  >
                    {ar ? `عرض المزيد (${rows.length - shown})` : `Show more (${rows.length - shown})`}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl px-3 py-2.5 ${strong ? "bg-foreground text-background" : "bg-muted/60"}`}>
      <p className={`text-[11px] font-semibold ${strong ? "opacity-75" : "text-muted-foreground"}`}>{label}</p>
      <p className="ltr-num mt-0.5 text-xl font-bold leading-tight" dir="ltr">
        {value}
      </p>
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

function Tag({ tone, children }: { tone: "red" | "amber" | "violet" | "sky" | "muted"; children: ReactNode }) {
  const tones = {
    red: "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300",
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
    violet: "bg-violet-50 text-violet-700 dark:bg-violet-950/30 dark:text-violet-300",
    sky: "bg-sky-50 text-sky-700 dark:bg-sky-950/30 dark:text-sky-300",
    muted: "bg-muted text-muted-foreground",
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${tones[tone]}`}>{children}</span>;
}
