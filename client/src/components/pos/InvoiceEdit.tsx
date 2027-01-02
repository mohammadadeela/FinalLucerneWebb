import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { ArrowLeft, ArrowRight, Banknote, Check, ChevronDown, CreditCard, Loader2, Minus, Pencil, Plus, RotateCcw, Search, Split, Truck, X } from "lucide-react";
import type { Product } from "@shared/schema";
import { invoiceDiscount, invoiceLines, invoicePaid, invoiceTotal, isDeliverySale, posMethod } from "@shared/posMath";
import { invoiceEdits, invoiceRevision } from "@shared/posReturn";
import type { EditedPayment, EditedPiece, InvoiceEdit, PaymentMethod } from "@shared/posEdit";
import { pName } from "@/i18n";
import { useOutsidePress } from "@/hooks/use-outside-press";
import { useToast } from "@/hooks/use-toast";
import { isNetworkError } from "@/lib/connection";
import { isMobileOS } from "@/lib/device";
import { findByBarcode } from "@/lib/findByBarcode";
import { useScanned } from "@/lib/scanner";
import { productNumberFirst, typedProductNumber } from "@/lib/productNumber";
import { itemName } from "@/lib/productNames";
import { translateColorName } from "@/lib/colorFamilies";
import { enters } from "@/lib/enterKey";
import { typedAmount } from "@/lib/typedAmount";
import { ScanButton } from "@/components/pos/BarcodeCamera";
import { Thumb, answers, colorStock, getPosSizeHints, hasAnyStock, imageOf, listPriceOf, sizesOf, stockOf, variantsOf } from "@/components/pos/pieces";

/**
 * An invoice put right after the sale (admins only).
 *
 * `InvoiceEditDialog` shows the invoice as it was rung up, and every part of it can be changed in its
 * place: a piece for another product, its size, colour, number and price, a piece too many or one that was
 * forgotten, the discount, how it was paid, whether it was a delivery, and the note. It is saved as a
 * correction, not as an exchange. `InvoiceEditsNote` tells on the invoice what was changed, when and by whom.
 * The rules are in shared/posEdit.ts.
 */

const cents = (v: unknown) => Math.round((parseFloat(String(v)) || 0) * 100);
const money = (c: number) => `${c < 0 ? "-" : ""}₪${(Math.abs(c) / 100).toFixed(2)}`;
/** An amount as it is typed: without ".00". */
const plain = (c: number) => (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));

type Variant = { productId: number; size: string; color: string };
type Row = Variant & {
  key: string;
  /** Its place on the invoice; none for a piece that is added now. */
  index?: number;
  name: string;
  quantity: number;
  price: string;
  /** A size the shop has none of, sold all the same. */
  newSize: boolean;
  /** Taken off: it can be put back until this is saved. */
  removed?: boolean;
};
const sameVariant = (a: Variant, b: Variant) => a.productId === b.productId && a.size === b.size && a.color === b.color;
const sameRow = (a: Row, b: Row) => sameVariant(a, b) && a.quantity === b.quantity && cents(a.price) === cents(b.price);
/** As many as a line takes when the stock has no say in it. */
const MOST = 1000;

const control = "flex h-11 items-center justify-center gap-1.5 rounded-xl border-2 text-[13px] font-semibold transition-colors active:scale-[0.98]";
const on = "border-foreground bg-foreground text-background";
const off = "border-border bg-background text-foreground hover:border-foreground/40";

export function InvoiceEditDialog({ order, products, ar, lifted, onClose, onSaved }: {
  order: any;
  products: Product[];
  ar: boolean;
  /** The till's keyboard is on the screen: the window makes room above it. */
  lifted: boolean;
  onClose: () => void;
  /** The changed invoice, as the server has it. */
  onSaved: (updated: any) => void;
}) {
  const { toast } = useToast();
  const t = (a: string, e: string) => (ar ? a : e);
  const colourName = (name: string) => translateColorName(name, ar ? "ar" : "en");

  // The invoice as it was when the window opened: a refresh behind it can't change what is on the screen.
  const [first] = useState(() => {
    const total = cents(invoiceTotal(order)), cash = cents(invoicePaid(order).cash);
    return {
      rows: invoiceLines(order).map((l): Row => ({
        key: `line-${l.index}`, index: l.index, productId: l.productId, name: String(l.line.name ?? ""), size: l.size, color: l.color,
        quantity: l.quantity, price: plain(cents(l.price)), newSize: !!l.line.newSize,
      })),
      total, cash, card: total - cash,
      discount: cents(invoiceDiscount(order)),
      method: posMethod(order) as PaymentMethod,
      delivery: isDeliverySale(order),
      note: String(order?.note ?? "").trim(),
      seen: invoiceRevision(order),
    };
  });
  const [rows, setRows] = useState(first.rows);
  const [open, setOpen] = useState<{ key: string; what: "size" | "color" } | null>(null);
  // The search is open: for a piece that was forgotten ("new"), or for the product that a line should be.
  const [finding, setFinding] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [discount, setDiscount] = useState(first.discount ? plain(first.discount) : "");
  const [method, setMethod] = useState<PaymentMethod>(first.method);
  // Paid in two parts: one of them is typed, the other is the rest of the total.
  const [part, setPart] = useState<{ of: "cash" | "card"; amount: string }>(first.method === "split" ? { of: "card", amount: plain(first.card) } : { of: "cash", amount: "" });
  const [delivery, setDelivery] = useState(first.delivery);
  const [note, setNote] = useState(first.note);
  const [saving, setSaving] = useState(false);

  const productOf = (id: number) => products.find((p) => Number(p.id) === id) ?? null;
  const before = (row: Row) => first.rows.find((r) => r.key === row.key);
  const change = (key: string, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  /** How many of a piece this line can have: what is in stock, with what the invoice has taken from it, less what its other lines have. */
  const leftFor = (row: Row, v: Variant) => {
    const p = productOf(v.productId);
    const mine = (list: Row[]) => list.reduce((n, r) => (!r.removed && !r.newSize && sameVariant(r, v) ? n + r.quantity : n), 0);
    return (p ? stockOf(p, v.color, v.size) : 0) + mine(first.rows) - mine(rows.filter((r) => r.key !== row.key));
  };

  const chooseSize = (row: Row, size: string, none: boolean) => {
    change(row.key, { size, newSize: none, quantity: Math.max(1, Math.min(row.quantity, none ? MOST : leftFor(row, { ...row, size }))) });
    setOpen(null);
  };
  const chooseColor = (row: Row, color: string) => {
    const p = productOf(row.productId);
    const sizes = p ? sizesOf(p, color) : [], there = leftFor(row, { ...row, color });
    if (sizes.length === 0 || (row.size && sizes.includes(row.size) && there >= 1)) {
      change(row.key, { color, newSize: false, quantity: Math.max(1, Math.min(row.quantity, there)) });
      return setOpen(null);
    }
    // That colour has none of this size: its own sizes are next.
    change(row.key, { color, size: "", newSize: false });
    setOpen({ key: row.key, what: "size" });
  };
  const remove = (row: Row) => {
    setOpen(null);
    if (row.index == null) setRows((all) => all.filter((r) => r.key !== row.key));
    else change(row.key, { removed: true });
  };
  /** The search: for a new piece, or for a line's own product. */
  const find = (what: string | null) => {
    setFinding(what);
    setSearch("");
    setOpen(null);
  };
  // Ready for the scanner and for typing. (The till's keyboard comes when the field is pressed; a phone has its camera.)
  useEffect(() => {
    if (!finding) return;
    if (!isMobileOS()) searchRef.current?.focus({ preventScroll: true });
    searchRef.current?.closest("[data-finder]")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [finding]);
  const priceOf = (p: Product) => plain(cents(listPriceOf(p)));
  /** The colour a piece starts with: the scanned one, its only one, or the first there is (then she is asked). */
  const startColour = (p: Product, colour?: string) => {
    const colours = variantsOf(p), known = colours.find((cv) => cv.name === colour)?.name ?? (colours.length === 1 ? colours[0].name : undefined);
    return { color: known ?? (colours.find((cv) => colorStock(p, cv.name) > 0) ?? colours[0])?.name ?? "", asked: colours.length > 0 && !known };
  };
  const show = (key: string) => setTimeout(() => document.querySelector(`[data-edit-row="${key}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
  const add = (p: Product, colour?: string) => {
    const { color, asked } = startColour(p, colour), key = `new-${Date.now()}`;
    setRows((all) => [...all, { key, productId: Number(p.id), name: p.name, size: "", color, quantity: 1, price: priceOf(p), newSize: false }]);
    find(null);
    setOpen(asked ? { key, what: "color" } : sizesOf(p, color).length > 0 ? { key, what: "size" } : null);
    show(key);
  };
  /** The wrong product was rung up: the line is this one, at its own price, in the same size when there is one. */
  const replace = (row: Row, p: Product, colour?: string) => {
    find(null);
    show(row.key);
    if (row.productId === Number(p.id)) return colour && colour !== row.color ? chooseColor(row, colour) : undefined;
    const was = before(row);
    if (was?.productId === Number(p.id)) {
      change(row.key, { ...was }); // the one it was is as it was
      return colour && colour !== was.color ? chooseColor({ ...was }, colour) : undefined;
    }
    const { color, asked } = startColour(p, colour), sizes = sizesOf(p, color);
    const left = (size: string) => leftFor(row, { productId: Number(p.id), color, size });
    const size = sizes.includes(row.size) && left(row.size) >= 1 ? row.size : "";
    const quantity = sizes.length > 0 && !size ? row.quantity : Math.max(1, Math.min(row.quantity, left(size)));
    change(row.key, { productId: Number(p.id), name: p.name, size, color, quantity, price: priceOf(p), newSize: false });
    setOpen(asked ? { key: row.key, what: "color" } : sizes.length > 0 && !size ? { key: row.key, what: "size" } : null);
  };
  /** A piece found by its barcode or picked from the search: for the line whose product is being changed, or a new one. */
  const take = (p: Product, colour?: string) => {
    const row = rows.find((r) => r.key === finding);
    if (row) replace(row, p, colour);
    else add(p, colour);
  };
  useScanned((code) => {
    if (saving) return;
    const hit = findByBarcode(products, code);
    if (hit) return take(hit.product, hit.color);
    toast({ title: t("لم يُعثر على المنتج", "Product not found"), description: t(`لا يوجد منتج بهذا الرقم: ${code.trim()}`, `No product has this code: ${code.trim()}`), variant: "destructive" });
  });

  const changed = rows.some((r) => r.removed || r.index == null || !sameRow(r, before(r)!));
  const kept = rows.filter((r) => !r.removed);
  const subtotal = kept.reduce((sum, r) => sum + cents(r.price) * r.quantity, 0);
  const total = Math.max(0, subtotal - cents(discount));
  const card = method === "card" ? total : method === "cash" ? 0 : part.of === "card" ? cents(part.amount) : total - cents(part.amount);
  const cash = total - card;
  const tooMuchOff = cents(discount) > subtotal;
  // (A part can stand below zero already: cash given back in an exchange of what the card had paid.)
  const partsRight = method !== "split" || ((cash >= 0 || first.cash < 0) && (card >= 0 || first.card < 0));
  const whole = (r: Row) => {
    const was = before(r), p = productOf(r.productId);
    if (!Number.isFinite(parseFloat(r.price))) return false;
    if (was && sameVariant(was, r)) return true;
    return !!p && (variantsOf(p).length === 0 || !!r.color) && (sizesOf(p, r.color).length === 0 || !!r.size);
  };
  const different = changed || cents(discount) !== first.discount || method !== first.method || (method === "split" && cash !== first.cash) || delivery !== first.delivery || note.trim() !== first.note;
  const ready = different && kept.length > 0 && kept.every(whole) && !tooMuchOff && partsRight;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || saving) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, saving]);

  const outside = useOutsidePress(() => { if (!saving && !different) onClose(); });

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/pos/orders/${order.id}/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          seen: first.seen,
          items: kept.map((r) => ({ index: r.index, productId: r.productId, size: r.size || null, color: r.color || null, quantity: r.quantity, price: cents(r.price) / 100, newSize: r.newSize || undefined })),
          discount: cents(discount) / 100,
          method,
          cash: method === "split" ? cash / 100 : undefined,
          delivery,
          note: note.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const said: Record<string, string> = {
          edit_out_of_stock: t(`${data?.piece ? `${data.piece}: ` : ""}الكمية غير متوفرة بالمخزون (المتوفر: ${Number(data?.available) || 0})`, `${data?.piece ? `${data.piece}: ` : ""}not enough in stock (available: ${Number(data?.available) || 0})`),
          edit_changed: t("تغيّرت الفاتورة من شاشة أخرى. أغلق النافذة ثم افتحها من جديد.", "The invoice was changed on another screen. Close this and open it again."),
          edit_cancelled: t("أُعيدت هذه الفاتورة بالكامل، ولا يمكن تعديلها.", "Everything on this invoice came back, so it can't be edited."),
          edit_linked: t("هذه الفاتورة مرتبطة بعملية تبديل أو إرجاع سابقة، ولا يمكن تعديلها.", "This invoice belongs to an earlier exchange or return, so it can't be edited."),
          edit_admin_only: t("تعديل الفاتورة متاح للمدير فقط.", "Only an admin can edit an invoice."),
          edit_order_not_found: t("الفاتورة غير موجودة.", "Invoice not found."),
          edit_product_not_found: t("المنتج غير موجود في المتجر.", "That product is no longer in the shop."),
          edit_nothing: t("لا يوجد تغيير لحفظه.", "There is nothing to save."),
        };
        throw new Error(said[String(data?.message)] || t("يرجى المحاولة مرة أخرى.", "Try again."));
      }
      toast({ title: t(`تم تعديل الفاتورة #${order.id}`, `Invoice #${order.id} edited`) });
      onSaved(data);
    } catch (err: any) {
      toast({
        title: t("لم يُحفظ التعديل", "Not saved"),
        description: isNetworkError(err) ? t("لا يوجد اتصال بالإنترنت. أعد المحاولة عند عودته.", "No connection. Try again when it is back.") : err?.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  /* ── A piece ─────────────────────────────────────────────────────── */
  /** The letters keyboard leaves room for little: while it is up for the search, the search is all there is. */
  const onlySearch = lifted && !!finding;
  const chip = "flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-bold transition-colors";
  const step = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-border bg-background transition-colors hover:bg-muted active:scale-95 disabled:cursor-not-allowed disabled:opacity-30";
  const pieceRow = (r: Row) => {
    const p = productOf(r.productId), was = before(r), isNew = !was, edited = !isNew && !sameRow(r, was!);
    const colours = variantsOf(p), sizes = p ? sizesOf(p, r.color) : [];
    const opened = open?.key === r.key ? open.what : null;
    const toggle = (what: "size" | "color") => {
      if (finding) find(null);
      setOpen(opened === what ? null : { key: r.key, what });
    };
    const changing = finding === r.key;
    const name = p ? pName(p) : itemName(r.name, r.productId) || `#${r.productId}`;
    if (r.removed)
      return (
        <div key={r.key} className={`items-center gap-3 rounded-2xl border border-dashed border-red-300 bg-red-50/50 p-2.5 dark:border-red-900 dark:bg-red-950/15 ${onlySearch ? "hidden" : "flex"}`} data-testid={`edit-row-${r.key}`} data-edit-row={r.key} data-removed>
          <Thumb src={imageOf(p, r.color)} name={name} className="h-11 w-11 shrink-0 opacity-50" />
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-muted-foreground line-through">{[name, r.size].filter(Boolean).join(" · ")}</p>
          <button type="button" onClick={() => change(r.key, { removed: false })} className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-[13px] font-semibold transition-colors hover:bg-muted" data-testid={`button-edit-restore-${r.key}`}>
            <RotateCcw className="h-4 w-4" />
            {t("تراجع", "Undo")}
          </button>
        </div>
      );
    const most = r.newSize ? MOST : leftFor(r, r);
    return (
      <div key={r.key} className={`rounded-2xl border bg-card p-2.5 ${onlySearch && !changing ? "hidden" : ""} ${isNew || edited ? "border-violet-400 dark:border-violet-700" : "border-border"}`} data-testid={`edit-row-${r.key}`} data-edit-row={r.key} data-changed={isNew || edited || undefined}>
        <div className={`grid-cols-[3.25rem_minmax(0,1fr)_2.5rem] items-center gap-x-3 gap-y-2.5 sm:grid-cols-[3.25rem_minmax(0,1fr)_auto_2.5rem] ${onlySearch ? "hidden" : "grid"}`}>
          <Thumb src={imageOf(p, r.color)} name={name} className="h-[3.25rem] w-[3.25rem]" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight">{name}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(r.size || sizes.length > 0) && (
                <button type="button" onClick={() => toggle("size")} disabled={!p} aria-expanded={opened === "size"} className={`${chip} ${opened === "size" ? on : !r.size ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200" : "border-border bg-background hover:border-foreground/40"}`} data-testid={`button-edit-size-${r.key}`}>
                  {r.size ? <span className="ltr-num">{r.size}</span> : t("اختر المقاس", "Choose a size")}
                  {p && <ChevronDown className={`h-3.5 w-3.5 opacity-60 transition-transform ${opened === "size" ? "rotate-180" : ""}`} />}
                </button>
              )}
              {(r.color || colours.length > 0) && (
                <button type="button" onClick={() => toggle("color")} disabled={colours.length < 2} aria-expanded={opened === "color"} className={`${chip} min-w-0 ${opened === "color" ? on : "border-border bg-background enabled:hover:border-foreground/40"}`} data-testid={`button-edit-color-${r.key}`}>
                  <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: colours.find((cv) => cv.name === r.color)?.colorCode || "#ccc" }} />
                  <span className="truncate">{colourName(r.color)}</span>
                  {colours.length > 1 && <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-60 transition-transform ${opened === "color" ? "rotate-180" : ""}`} />}
                </button>
              )}
              <button type="button" onClick={() => find(changing ? null : r.key)} aria-expanded={changing} className={`${chip} ${changing ? on : "border-border bg-background hover:border-foreground/40"}`} data-testid={`button-edit-product-${r.key}`}>
                {t("تغيير المنتج", "Change product")}
                <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-60 transition-transform ${changing ? "rotate-180" : ""}`} />
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 max-sm:order-last max-sm:col-span-3">
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => change(r.key, { quantity: r.quantity - 1 })} disabled={r.quantity <= 1} className={step} aria-label={t("أقل", "Less")} data-testid={`button-edit-less-${r.key}`}><Minus className="h-4 w-4" /></button>
              <span className="w-8 text-center text-[15px] font-bold tabular-nums" data-testid={`text-edit-quantity-${r.key}`}>{r.quantity}</span>
              <button type="button" onClick={() => change(r.key, { quantity: r.quantity + 1 })} disabled={r.quantity >= most} className={step} aria-label={t("أكثر", "More")} data-testid={`button-edit-more-${r.key}`}><Plus className="h-4 w-4" /></button>
            </div>
            <label className={`flex h-10 w-[6.75rem] items-center gap-1 rounded-xl border-2 bg-background px-2.5 focus-within:border-foreground ${Number.isFinite(parseFloat(r.price)) ? "border-border" : "border-amber-400"}`} dir="ltr">
              <span className="text-sm font-semibold text-muted-foreground">₪</span>
              <input
                type="text" inputMode="decimal" value={r.price} placeholder="0"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => change(r.key, { price: typedAmount(e.target.value) })}
                onKeyDown={enters()}
                enterKeyHint="done"
                aria-label={t("سعر القطعة", "Price of one")}
                className="w-0 min-w-0 flex-1 bg-transparent text-end text-base font-bold tabular-nums outline-none"
                data-testid={`input-edit-price-${r.key}`}
              />
            </label>
          </div>
          <button type="button" onClick={() => remove(r)} className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40" aria-label={t("إزالة من الفاتورة", "Take it off the invoice")} data-testid={`button-edit-remove-${r.key}`}>
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>
        {changing && <div className={onlySearch ? "" : "mt-2.5"}>{finder}</div>}
        {opened === "size" && p && sizeChoices(r, p, sizes)}
        {opened === "color" && (
          <div className="mt-2.5 flex flex-wrap gap-1.5 rounded-xl bg-muted/60 p-2" data-testid="edit-colors">
            {colours.map((cv) => (
              <button key={cv.name} type="button" onClick={() => chooseColor(r, cv.name)} className={`flex h-11 items-center gap-2 rounded-xl border px-3 text-[13px] font-semibold transition-colors ${cv.name === r.color ? on : "border-border bg-background hover:border-foreground"}`} data-testid={`edit-color-${cv.name}`}>
                <span className="h-4 w-4 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: cv.colorCode || "#ccc" }} />
                {colourName(cv.name)}
                {p && colorStock(p, cv.name) <= 0 && cv.name !== r.color && <span className="text-[11px] font-medium text-muted-foreground">{t("نفد", "sold out")}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };
  /** The sizes there are, with how many; then, as on the till, the ones the shop has none of. */
  const sizeChoices = (r: Row, p: Product, sizes: string[]) => {
    const options = sizes.map((size) => ({ size, left: leftFor(r, { ...r, size }) }));
    const there = options.filter((o) => o.left > 0);
    const none = [...options.filter((o) => o.left <= 0).map((o) => ({ size: o.size, listed: true })), ...getPosSizeHints(sizes).map((size) => ({ size, listed: false }))];
    return (
      <div className="mt-2.5 space-y-2 rounded-xl bg-muted/60 p-2" data-testid="edit-sizes">
        {there.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {there.map(({ size, left }) => {
              const current = size === r.size && !r.newSize;
              return (
                <button key={size} type="button" onClick={() => chooseSize(r, size, false)} className={`flex h-11 min-w-[3.25rem] items-center justify-center gap-1 rounded-xl border px-2.5 text-[15px] font-bold transition-colors ${current ? on : "border-border bg-background hover:border-foreground"}`} data-testid={`edit-size-${size}`}>
                  <span className="ltr-num">{size}</span>
                  <span className={`text-[11px] font-medium ltr-num ${current ? "text-background/70" : "text-muted-foreground"}`}>({left})</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {there.length > 0 && <span className="me-0.5 text-xs text-muted-foreground">{t("مقاسات أخرى:", "Other sizes:")}</span>}
          {none.map(({ size, listed }) => (
            <button key={size} type="button" onClick={() => chooseSize(r, size, true)} className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${size === r.size ? "bg-violet-600 text-white" : "bg-violet-100 text-violet-700 hover:bg-violet-200 dark:bg-violet-950/50 dark:text-violet-300"}`} data-testid={`edit-size-none-${size}`}>
              <span className="ltr-num">{size}</span>
              <span className="opacity-70">{listed ? t("نفد", "sold out") : t("غير مضاف", "new")}</span>
            </button>
          ))}
        </div>
      </div>
    );
  };

  /* ── The search ──────────────────────────────────────────────────── */
  const line = rows.find((r) => r.key === finding);
  const results = useMemo(() => {
    if (!finding) return [];
    // (A line's own product is no other product.)
    const found = productNumberFirst(products.filter((p) => answers(p, search) && Number(p.id) !== line?.productId), search);
    // What is there comes first, in the order it was found.
    return [...found.filter(hasAnyStock), ...found.filter((p) => !hasAnyStock(p))].slice(0, 40);
  }, [finding, line?.productId, search, products]);
  const finder = (
    <div className={line ? "" : "rounded-2xl border border-border bg-card p-2.5"} data-finder data-testid="edit-add">
      <div className="flex gap-2">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border-2 border-border bg-background px-3 focus-within:border-foreground">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={searchRef}
            data-ready=""
            enterKeyHint="search"
            autoComplete="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !search.trim()) return;
              e.preventDefault();
              const hit = findByBarcode(products, search);
              const typedId = typedProductNumber(search), byNumber = typedId === null ? undefined : results.find((p) => Number(p.id) === typedId);
              if (hit) take(hit.product, hit.color);
              else if (byNumber) take(byNumber);
              else if (results.length === 1) take(results[0]);
            }}
            placeholder={t("الاسم أو الباركود أو رقم المنتج", "Name, barcode or product no.")}
            className="w-0 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
            data-testid="input-edit-search"
          />
        </label>
        {isMobileOS() && (
          <ScanButton
            ar={ar}
            title={t("جارٍ البحث عن الباركود", "Looking for the barcode")}
            onCode={(code) => {
              const hit = findByBarcode(products, code);
              return hit ? () => take(hit.product, hit.color) : false;
            }}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-foreground text-background disabled:opacity-60"
            testId="button-scan-edit"
          />
        )}
        <button type="button" onClick={() => find(null)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:bg-muted" aria-label={t("إغلاق البحث", "Close the search")} data-testid="button-edit-add-close"><X className="h-5 w-5" /></button>
      </div>
      <div className={`mt-2 overflow-y-auto overscroll-contain ${lifted ? "max-h-40" : "max-h-60"}`}>
        {results.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t("لا توجد منتجات مطابقة", "No matching products")}</p>
        ) : (
          results.map((p) => (
            <button key={p.id} type="button" onClick={() => take(p)} className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-start transition-colors hover:bg-muted" data-testid={`edit-result-${p.id}`}>
              <Thumb src={p.mainImage || variantsOf(p)[0]?.mainImage || ""} still className="h-11 w-11 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{pName(p)}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground"><span className="ltr-num">{money(cents(listPriceOf(p)))}</span> · <span className="ltr-num">#{p.id}</span></span>
              </span>
              {!hasAnyStock(p) && <span className="shrink-0 text-xs font-semibold text-muted-foreground">{t("نفد", "Sold out")}</span>}
            </button>
          ))
        )}
      </div>
    </div>
  );
  const addPiece = finding === "new" ? finder : (
    <button type="button" onClick={() => find("new")} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-foreground/20 text-sm font-semibold text-muted-foreground transition-colors hover:border-foreground hover:text-foreground" data-testid="button-edit-add">
      <Plus className="h-4 w-4" />
      {t("إضافة قطعة", "Add a piece")}
    </button>
  );

  const title = "mb-1.5 block text-xs font-semibold text-muted-foreground";
  const amountField = (value: string, set: (typed: string) => void, label: string, testId: string, wrong = false) => (
    <label className={`flex h-11 min-w-0 flex-1 items-center gap-1 rounded-xl border-2 bg-background px-3 focus-within:border-foreground ${wrong ? "border-red-400" : "border-border"}`} dir="ltr">
      <span className="text-sm font-semibold text-muted-foreground">₪</span>
      <input type="text" inputMode="decimal" value={value} placeholder="0" onFocus={(e) => e.currentTarget.select()} onChange={(e) => set(typedAmount(e.target.value))} onKeyDown={enters()} enterKeyHint="done" aria-label={label} className="w-0 min-w-0 flex-1 bg-transparent text-end text-base font-bold tabular-nums outline-none" data-testid={testId} />
    </label>
  );
  const ways: { key: PaymentMethod; label: string; icon: typeof Banknote }[] = [
    { key: "cash", label: t("نقدي", "Cash"), icon: Banknote },
    { key: "card", label: t("بطاقة", "Card"), icon: CreditCard },
    { key: "split", label: t("مختلط", "Split"), icon: Split },
  ];

  return (
    <div className={`fixed inset-0 z-[70] flex justify-center bg-black/60 p-2 sm:p-4 ${lifted ? "items-start" : "items-center"}`} {...outside} data-testid="invoice-edit-backdrop">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(`تعديل الفاتورة ${order.id}`, `Edit invoice ${order.id}`)}
        className={`flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl ${lifted ? "max-h-[max(11rem,calc(100dvh-25.5rem))]" : "max-h-[96dvh]"}`}
        onClick={(e) => e.stopPropagation()}
        dir={ar ? "rtl" : "ltr"}
        data-testid="invoice-edit"
      >
        <div className={`flex shrink-0 items-center justify-between gap-3 border-b border-border pe-2 ps-4 ${lifted ? "h-11" : "h-14"}`}>
          <h3 className="flex min-w-0 items-center gap-2 text-base font-bold">
            <Pencil className="h-4 w-4 shrink-0" />
            <span className="truncate">{t("تعديل الفاتورة", "Edit invoice")} <span className="ltr-num">#{order.id}</span></span>
          </h3>
          <button type="button" onClick={onClose} disabled={saving} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label={t("إغلاق", "Close")} data-testid="button-edit-close"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain md:flex-row md:overflow-hidden">
          {(!lifted || finding) && (
            <section className="min-w-0 space-y-2.5 p-3 sm:p-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain" data-pad="end" data-testid="edit-pieces">
              {rows.map(pieceRow)}
              {(!onlySearch || finding === "new") && addPiece}
            </section>
          )}
          {!onlySearch && (
            <section className="shrink-0 space-y-4 border-t border-border bg-muted/25 p-3 sm:p-4 md:w-[19rem] md:overflow-y-auto md:overscroll-contain md:border-s md:border-t-0" data-pad="start" onFocus={() => { if (finding) find(null); }} data-testid="edit-payment">
              <div>
                <span className={title}>{t("الخصم", "Discount")}</span>
                <div className="flex">{amountField(discount, setDiscount, t("الخصم", "Discount"), "input-edit-discount", tooMuchOff)}</div>
              </div>
              <div>
                <span className={title}>{t("طريقة الدفع", "Paid by")}</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {ways.map((way) => (
                    <button key={way.key} type="button" onClick={() => setMethod(way.key)} aria-pressed={method === way.key} className={`${control} ${method === way.key ? on : off}`} data-testid={`button-edit-pay-${way.key}`}>
                      <way.icon className="h-4 w-4" />
                      {way.label}
                    </button>
                  ))}
                </div>
                {method === "split" && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {([["cash", t("نقدي", "Cash"), cash], ["card", t("بطاقة", "Card"), card]] as const).map(([of, label, amount]) => (
                      <div key={of} className="min-w-0">
                        <span className="mb-1 block text-xs text-muted-foreground">{label}</span>
                        <div className="flex">{amountField(part.of === of ? part.amount : plain(amount), (typed) => setPart({ of, amount: typed }), label, `input-edit-${of}`, !partsRight)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <button type="button" onClick={() => setDelivery((v) => !v)} aria-pressed={delivery} className={`${control} w-full ${delivery ? on : off}`} data-testid="button-edit-delivery">
                <Truck className="h-4 w-4" />
                {t("طلب توصيل", "Delivery order")}
              </button>
              <div>
                <span className={title}>{t("ملاحظة", "Note")}</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={enters()} enterKeyHint="done" maxLength={1000} className="h-11 w-full rounded-xl border-2 border-border bg-background px-3 text-base outline-none focus:border-foreground sm:text-sm" aria-label={t("ملاحظة", "Note")} data-testid="input-edit-note" />
              </div>
            </section>
          )}
        </div>

        {!lifted && (
          <div className="flex shrink-0 items-center justify-between gap-4 border-t border-border px-4 py-3">
            {kept.length === 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="text-edit-empty">{t("لإلغاء الفاتورة كلها، استخدم زر الحذف.", "To cancel the whole invoice, delete it.")}</p>
            ) : (
              <div className="min-w-0">
                <span className="block text-xs text-muted-foreground">{t("الإجمالي", "Total")}</span>
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-xl font-bold ltr-num" data-testid="text-edit-total">{money(total)}</span>
                  {total !== first.total && <span className="text-sm text-muted-foreground line-through ltr-num" data-testid="text-edit-total-before">{money(first.total)}</span>}
                </span>
              </div>
            )}
            <button type="button" onClick={save} disabled={!ready || saving} className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl bg-foreground px-6 text-[15px] font-bold text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30" data-testid="button-edit-save">
              {saving ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Check className="h-[18px] w-[18px]" />}
              {t("حفظ التعديل", "Save the changes")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** On the invoice: what was put right on it after the sale. */
export function InvoiceEditsNote({ order, products, ar, className = "" }: { order: any; products: Product[]; ar: boolean; className?: string }) {
  const edits = invoiceEdits(order) as InvoiceEdit[];
  if (edits.length === 0) return null;
  const t = (a: string, e: string) => (ar ? a : e);
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const colourName = (name: string) => translateColorName(name, ar ? "ar" : "en");
  const num = (text: ReactNode) => <span className="ltr-num">{text}</span>;
  const price = (v: string) => num(money(cents(v)));
  const went = (from: ReactNode, to: ReactNode) => (
    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5">
      <span className="text-muted-foreground">{from}</span>
      <Arrow className="h-3 w-3 shrink-0 text-muted-foreground" />
      <span className="font-bold">{to}</span>
    </span>
  );
  const paid = (p: EditedPayment) =>
    p.method === "cash" ? t("نقدي", "Cash") : p.method === "card" ? t("بطاقة", "Card") : <>{t("نقدي", "Cash")} {price(p.cash)} + {t("بطاقة", "Card")} {price(p.card)}</>;
  const facts = (p: EditedPiece) => (
    <>
      {p.size && <span className="rounded-md bg-muted px-1.5 py-0.5 font-bold">{num(p.size)}</span>}
      {p.color && <span>{colourName(p.color)}</span>}
      <span>{price(p.price)}</span>
      {p.quantity > 1 && <span className="font-bold">{num(`× ${p.quantity}`)}</span>}
    </>
  );
  const nameOf = (p: EditedPiece) => itemName(p.name ?? "", p.productId) || `#${p.productId}`;
  const piece = ({ from, to }: InvoiceEdit["pieces"][number], i: number) => {
    const is = (to ?? from)!, product = products.find((p) => Number(p.id) === is.productId);
    return (
      <div key={i} className="flex items-center gap-2.5" data-testid={`invoice-edit-piece-${from && to ? "changed" : to ? "added" : "removed"}`}>
        <Thumb src={imageOf(product, is.color ?? "")} name={nameOf(is)} className={`h-11 w-11 shrink-0 ${to ? "" : "opacity-60"}`} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">
            {!to && <span className="me-1.5 text-red-600 dark:text-red-400">{t("أُزيلت", "Taken off")}</span>}
            {!from && <span className="me-1.5 text-green-700 dark:text-green-400">{t("أُضيفت", "Added")}</span>}
            {from && to && from.productId !== to.productId && <span className="me-1.5 font-medium text-muted-foreground line-through">{nameOf(from)}</span>}
            {nameOf(is)}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            {from && to && from.productId === to.productId ? (
              <>
                {(from.size ?? "") !== (to.size ?? "") && went(num(from.size || "—"), num(to.size || "—"))}
                {(from.color ?? "") !== (to.color ?? "") && went(from.color ? colourName(from.color) : "—", to.color ? colourName(to.color) : "—")}
                {from.price !== to.price && went(price(from.price), price(to.price))}
                {from.quantity !== to.quantity && went(num(`× ${from.quantity}`), num(`× ${to.quantity}`))}
              </>
            ) : facts(is)}
          </p>
        </div>
      </div>
    );
  };
  return (
    <div className={`rounded-2xl border border-violet-200 bg-violet-50/50 p-3 dark:border-violet-900 dark:bg-violet-950/15 ${className}`} data-testid="invoice-edits">
      <p className="mb-2.5 flex items-center gap-2 text-[13px] font-bold text-violet-900 dark:text-violet-200"><Pencil className="h-4 w-4 shrink-0" />{t("تعديلات بعد البيع", "Edited after the sale")}</p>
      <div className="space-y-2">
        {[...edits].reverse().map((edit, i) => (
          <div key={i} className="space-y-2.5 rounded-xl bg-background p-2.5 ring-1 ring-violet-200/80 dark:ring-violet-900" data-testid={`invoice-edit-${edits.length - 1 - i}`}>
            <p className="text-xs text-muted-foreground">
              {num(format(new Date(edit.at), "yyyy-MM-dd · hh:mm a"))}
              {edit.byName && <> · <bdi>{edit.byName}</bdi></>}
            </p>
            {edit.pieces.map(piece)}
            {(edit.discount || edit.payment || edit.delivery || edit.note || edit.totalBefore !== edit.totalAfter) && (
              <dl className="space-y-1.5 text-xs">
                {edit.discount && <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><dt className="text-muted-foreground">{t("الخصم", "Discount")}</dt><dd>{went(price(edit.discount.from), price(edit.discount.to))}</dd></div>}
                {edit.payment && <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><dt className="text-muted-foreground">{t("الدفع", "Paid by")}</dt><dd>{went(paid(edit.payment.from), paid(edit.payment.to))}</dd></div>}
                {edit.delivery && <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><dt className="text-muted-foreground">{t("نوع البيع", "Sale")}</dt><dd>{went(edit.delivery.from ? t("توصيل", "Delivery") : t("في المتجر", "In the shop"), edit.delivery.to ? t("توصيل", "Delivery") : t("في المتجر", "In the shop"))}</dd></div>}
                {edit.note && <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><dt className="text-muted-foreground">{t("الملاحظة", "Note")}</dt><dd className="min-w-0 break-words">{went(edit.note.from || "—", edit.note.to || "—")}</dd></div>}
                {edit.totalBefore !== edit.totalAfter && <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><dt className="text-muted-foreground">{t("الإجمالي", "Total")}</dt><dd>{went(price(edit.totalBefore), price(edit.totalAfter))}</dd></div>}
              </dl>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
