import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ar as arLocale, enUS } from "date-fns/locale";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Globe, Loader2, PackageOpen, ReceiptText, Store, Truck, Undo2, X } from "lucide-react";
import type { ColorVariant, Product } from "@shared/schema";
import { sortSizes } from "@/lib/utils";

/**
 * The sales button on the POS product window (admins only, beside the cost lock).
 *
 * It opens how the product sold, one colour at a time: the colour's photos along the top,
 * then a tile for every size — how many pieces of it sold (the tile fills up with them) and
 * how many are left. Tap a size to see its sales underneath: when, where (shop, delivery,
 * website) and for how much. Tap a sale to open its invoice (POS) or order (website).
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

const money = (n: number) =>
  `₪${(Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

const PAGE = 40;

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
        title={ar ? "كيف انباع هالمنتج" : "How this product sold"}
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

interface ColorGroup {
  key: string;
  name: string;
  image: string;
  code: string | null;
  sizes: string[];
  stock: Record<string, number>;
  rows: SaleRow[];
  pieces: number;
  amount: number;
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
  const { data, isLoading, isError, refetch } = useQuery<{ rows: SaleRow[] }>({
    queryKey: ["/api/admin/products", product.id, "sales"],
    staleTime: 0,
  });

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
      stock: v ? v.sizeInventory || {} : variants.length ? {} : ((product.sizeInventory as Record<string, number>) || {}),
      rows: [],
      pieces: 0,
      amount: 0,
    });
    if (variants.length) for (const v of variants) byKey.set(v.name, make(v.name, v));
    else byKey.set("", make(""));
    for (const r of data?.rows ?? []) {
      const k = variants.length ? (r.color && r.color.trim() ? r.color : main) : "";
      if (!byKey.has(k)) byKey.set(k, make(k));
      const g = byKey.get(k)!;
      g.rows.push(r);
      if (r.counted) {
        g.pieces += r.kept;
        g.amount += r.amount;
      }
    }
    return Array.from(byKey.values());
  }, [data, product]);

  const [colorKey, setColorKey] = useState<string>(() => {
    const variants = (product.colorVariants as ColorVariant[] | undefined) || [];
    return initialColor && variants.some((v) => v.name === initialColor) ? initialColor : variants[0]?.name ?? "";
  });
  const group = groups.find((g) => g.key === colorKey) ?? groups[0];
  const [size, setSize] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    setSize(null);
    setShown(PAGE);
  }, [colorKey]);
  useEffect(() => setShown(PAGE), [size]);

  /* ── the size tiles of this colour: its sizes, plus any size that only shows on invoices ── */
  const tiles = useMemo(() => {
    if (!group) return [];
    const sold = new Map<string, number>();
    const seen = new Set<string>();
    for (const r of group.rows) {
      if (!r.size) continue;
      seen.add(r.size);
      if (r.counted) sold.set(r.size, (sold.get(r.size) || 0) + r.kept);
    }
    return sortSizes(Array.from(new Set([...group.sizes, ...seen]))).map((s) => ({
      size: s,
      sold: sold.get(s) || 0,
      left: group.stock[s] ?? null,
    }));
  }, [group]);
  const maxSold = Math.max(1, ...tiles.map((t) => t.sold));
  const best = tiles.length > 1 && tiles.some((t) => t.sold > 0) ? tiles.reduce((a, b) => (b.sold > a.sold ? b : a)).size : null;

  const rows = useMemo(() => (group ? group.rows.filter((r) => size === null || (r.size || "") === size) : []), [group, size]);
  const picked = useMemo(() => {
    const c = rows.filter((r) => r.counted);
    const by = (ch: Channel) => c.filter((r) => r.channel === ch).reduce((s, r) => s + r.kept, 0);
    return { pieces: c.reduce((s, r) => s + r.kept, 0), store: by("store"), delivery: by("delivery"), web: by("web") };
  }, [rows]);

  const locale = ar ? arLocale : enUS;
  const thisYear = new Date().getFullYear();
  const day = (iso: string) => format(new Date(iso), new Date(iso).getFullYear() === thisYear ? "d MMM" : "d MMM yyyy", { locale });
  const time = (iso: string) => format(new Date(iso), "HH:mm");
  const Back = ar ? ChevronLeft : ChevronRight;
  const many = groups.length > 1;
  const pcs = (n: number) => (ar ? (n === 1 ? "قطعة" : n === 2 ? "قطعتين" : "قطع") : n === 1 ? "pc" : "pcs");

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
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-background shadow-2xl sm:max-w-xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="pos-product-sales"
      >
        {/* Header: the colour's photo, the name, and what this colour sold */}
        <div className="flex items-center gap-3 border-b border-border p-4">
          <img src={group?.image || product.mainImage} alt="" className="h-16 w-14 shrink-0 rounded-2xl bg-muted object-cover" />
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-bold leading-tight">{(ar && (product as any).nameAr) || product.name}</h3>
            {data && group && (
              <p className="mt-1.5 flex items-baseline gap-1.5">
                <span className="ltr-num text-2xl font-extrabold leading-none" dir="ltr">
                  {group.pieces}
                </span>
                <span className="truncate text-sm font-semibold text-muted-foreground">
                  {ar ? (group.pieces === 1 ? "قطعة انباعت" : "قطع انباعت") : "sold"}
                  {many && group.name ? ` · ${group.name}` : ""}
                </span>
                {group.amount > 0 && (
                  <span className="ltr-num ms-auto shrink-0 text-sm font-bold text-muted-foreground" dir="ltr">
                    {money(group.amount)}
                  </span>
                )}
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
              {ar ? "ما قدرنا نجيب المبيعات" : "Couldn't load the sales"}
              <button type="button" onClick={() => refetch()} className="rounded-xl border-2 border-border px-4 py-2 text-xs font-bold text-foreground active:scale-95">
                {ar ? "جرّب مرة تانية" : "Try again"}
              </button>
            </div>
          ) : (
            <div className="space-y-4 p-4">
              {/* Colours: the photo of each, with what it sold */}
              {many && (
                <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1">
                  {groups.map((g) => {
                    const on = g.key === group.key;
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
                            className={`ltr-num absolute bottom-1 end-1 min-w-[1.25rem] rounded-full px-1 text-center text-[11px] font-extrabold leading-5 shadow-sm ${
                              on ? "bg-foreground text-background" : "bg-background text-foreground"
                            }`}
                          >
                            {g.pieces}
                          </span>
                        </span>
                        <span className={`w-full truncate text-center text-[11px] leading-tight ${on ? "font-bold" : "text-muted-foreground"}`}>{g.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Sizes: each tile fills up with what it sold */}
              {tiles.length > 0 && (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                  {tiles.map((t) => {
                    const on = size === t.size;
                    const fill = t.sold > 0 ? Math.max(18, Math.round((t.sold / maxSold) * 100)) : 0;
                    return (
                      <button
                        key={t.size}
                        type="button"
                        onClick={() => setSize(on ? null : t.size)}
                        className={`relative flex aspect-square flex-col items-center justify-center overflow-hidden rounded-2xl border-2 transition-all active:scale-95 ${
                          on ? "border-foreground bg-foreground text-background shadow-lg" : "border-border hover:border-foreground/40"
                        } ${t.sold === 0 && !on ? "text-muted-foreground" : ""}`}
                        data-testid={`pos-sales-size-${t.size}`}
                      >
                        {!on && (
                          <span
                            aria-hidden
                            className="absolute inset-x-0 bottom-0 bg-pink-100 transition-[height] duration-500 dark:bg-pink-950/40"
                            style={{ height: `${fill}%` }}
                          />
                        )}
                        {best === t.size && <span aria-hidden className={`absolute end-1.5 top-1.5 h-2 w-2 rounded-full ${on ? "bg-pink-300" : "bg-pink-500"}`} />}
                        <span className="relative text-xl font-extrabold leading-none">{t.size}</span>
                        <span className="relative mt-1.5 text-xs font-bold leading-none">
                          {ar ? `انباع ${t.sold}` : `${t.sold} sold`}
                        </span>
                        {t.left !== null && (
                          <span
                            className={`relative mt-1 text-[10px] font-semibold leading-none ${
                              t.left === 0 ? (on ? "text-red-300" : "text-red-600") : on ? "text-background/70" : "text-muted-foreground"
                            }`}
                          >
                            {t.left === 0 ? (ar ? "خلص" : "sold out") : ar ? `باقي ${t.left}` : `${t.left} left`}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* The sales of the picked size (or of the whole colour), and where they happened */}
              {group.rows.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
                    <PackageOpen className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <p className="text-sm font-semibold text-muted-foreground">
                    {ar ? (many ? "هاللون لسا ما انباع منه" : "لسا ما انباع من هالمنتج") : "No sales yet"}
                  </p>
                </div>
              ) : (
                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <span className="text-sm font-extrabold">
                      {size !== null ? (ar ? `نمرة ${size}` : `Size ${size}`) : tiles.length ? (ar ? "كل النمر" : "All sizes") : ar ? "البيعات" : "Sales"}
                    </span>
                    <span className="text-xs font-bold text-muted-foreground">
                      <span className="ltr-num">{picked.pieces}</span> {pcs(picked.pieces)}
                    </span>
                    <span className="ms-auto flex items-center gap-1">
                      {picked.store > 0 && <Split icon={<Store className="h-3.5 w-3.5" />} n={picked.store} tone="pink" />}
                      {picked.delivery > 0 && <Split icon={<Truck className="h-3.5 w-3.5" />} n={picked.delivery} tone="sky" />}
                      {picked.web > 0 && <Split icon={<Globe className="h-3.5 w-3.5" />} n={picked.web} tone="violet" />}
                    </span>
                  </div>

                  {rows.length === 0 ? (
                    <p className="rounded-2xl bg-muted/50 py-6 text-center text-sm font-semibold text-muted-foreground">
                      {ar ? "هالنمرة لسا ما انباع منها" : "This size hasn't sold yet"}
                    </p>
                  ) : (
                    <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
                      {rows.slice(0, shown).map((r) => {
                        const clickable = r.source === "web" || !!onOpenInvoice;
                        const tone =
                          r.channel === "store"
                            ? "bg-pink-50 text-pink-600 dark:bg-pink-950/30"
                            : r.channel === "delivery"
                              ? "bg-sky-50 text-sky-600 dark:bg-sky-950/30"
                              : "bg-violet-50 text-violet-600 dark:bg-violet-950/30";
                        return (
                          <button
                            key={r.key}
                            type="button"
                            disabled={!clickable}
                            onClick={() => openRow(r)}
                            className={`flex w-full items-center gap-3 px-3 py-2.5 text-start transition-colors ${clickable ? "hover:bg-muted/50 active:bg-muted" : ""} ${
                              !r.counted ? "opacity-60" : ""
                            }`}
                            data-testid={`pos-sales-row-${r.key}`}
                          >
                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone}`}>
                              {r.channel === "store" ? <Store className="h-4 w-4" /> : r.channel === "delivery" ? <Truck className="h-4 w-4" /> : <Globe className="h-4 w-4" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="text-sm font-bold">{day(r.createdAt)}</span>
                                <span className="ltr-num text-xs text-muted-foreground" dir="ltr">
                                  {time(r.createdAt)}
                                </span>
                                {size === null && r.size && (
                                  <span className="rounded-md bg-foreground px-1.5 text-[11px] font-bold leading-5 text-background">{r.size}</span>
                                )}
                              </span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                                <span className="ltr-num" dir="ltr">
                                  #{r.orderId}
                                </span>
                                {r.customer && <span className="max-w-[9rem] truncate">· {r.customer}</span>}
                                {r.returned > 0 && (
                                  <Tag tone="red">
                                    <Undo2 className="h-3 w-3" />
                                    {ar ? `رجعت ${r.returned}` : `${r.returned} returned`}
                                  </Tag>
                                )}
                                {r.exchanged > 0 && (
                                  <Tag tone="amber">
                                    <ArrowLeftRight className="h-3 w-3" />
                                    {ar ? `انبدلت ${r.exchanged}` : `${r.exchanged} exchanged`}
                                  </Tag>
                                )}
                                {r.swappedOut && (
                                  <Tag tone="muted">
                                    <ArrowLeftRight className="h-3 w-3" />
                                    {ar ? "انبدلت على الفاتورة" : "swapped on the invoice"}
                                  </Tag>
                                )}
                                {r.exchangeInvoice && <Tag tone="violet">{ar ? "بدل قطعة" : "exchange"}</Tag>}
                                {r.source === "web" && !r.counted && <Tag tone="amber">{ar ? "لسا ما وصل" : "not delivered"}</Tag>}
                              </span>
                            </span>
                            {!r.swappedOut && (
                              <span className="flex shrink-0 flex-col items-end">
                                <span className="text-sm font-extrabold" dir="ltr">
                                  {money(r.counted ? r.amount : r.paidUnit * r.qty)}
                                </span>
                                {r.qty > 1 && (
                                  <span className="text-[11px] text-muted-foreground" dir="ltr">
                                    {r.qty} × {money(r.paidUnit)}
                                  </span>
                                )}
                              </span>
                            )}
                            {clickable && <Back className="h-4 w-4 shrink-0 text-muted-foreground" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {rows.length > shown && (
                    <button
                      type="button"
                      onClick={() => setShown((n) => n + PAGE)}
                      className="mt-2 w-full rounded-2xl border-2 border-border py-2 text-sm font-bold text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
                    >
                      {ar ? `المزيد (${rows.length - shown})` : `More (${rows.length - shown})`}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Split({ icon, n, tone }: { icon: ReactNode; n: number; tone: "pink" | "sky" | "violet" }) {
  const tones = {
    pink: "bg-pink-50 text-pink-600 dark:bg-pink-950/30",
    sky: "bg-sky-50 text-sky-600 dark:bg-sky-950/30",
    violet: "bg-violet-50 text-violet-600 dark:bg-violet-950/30",
  } as const;
  return (
    <span className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs font-extrabold ${tones[tone]}`} dir="ltr">
      {icon}
      <span>{n}</span>
    </span>
  );
}

function Tag({ tone, children }: { tone: "red" | "amber" | "violet" | "muted"; children: ReactNode }) {
  const tones = {
    red: "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300",
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
    violet: "bg-violet-50 text-violet-700 dark:bg-violet-950/30 dark:text-violet-300",
    muted: "bg-muted text-muted-foreground",
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded-md px-1.5 text-[11px] font-bold leading-5 ${tones[tone]}`}>{children}</span>;
}
