import { useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Minus, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Product } from "@shared/schema";
import { api } from "@shared/routes";
import { salePriceOf } from "@shared/pricing";
import { stockFields, stockSheet } from "@shared/posReturn";
import { useToast } from "@/hooks/use-toast";
import { useUpdateProduct } from "@/hooks/use-products";
import { ensureOnline, isNetworkError, isTimeoutError, timeoutSignal } from "@/lib/connection";
import { normalizeArabicDigits } from "@/lib/digits";
import { enters } from "@/lib/enterKey";
import { typedAmount } from "@/lib/typedAmount";
import { unwrapApiResponse } from "@/lib/queryClient";
import { sortSizes } from "@/lib/utils";
import { getPosSizeHints, sizesOf, stockOf, variantsOf } from "@/components/pos/pieces";

/**
 * The price and the sizes of the product that is open at the till, put right in its own window (admins only).
 *
 * `EditButton` stands beside what it changes. Pressed, `PriceEdit` or `SizesEdit` takes the place of the window's choices
 * and of its button, and gives them back once it is saved or left: one window, with one thing to do at a time.
 */

const offlineText = (ar: boolean) => (ar ? "لا يوجد اتصال بالإنترنت. أعد المحاولة عند عودته." : "No connection. Try again when it is back.");
const label = "text-sm font-bold uppercase tracking-wide text-muted-foreground";

export function EditButton({ text, compact, onClick, testId }: {
  text: string;
  /** On a phone, the pencil alone. */
  compact?: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={text}
      aria-label={text}
      className={`flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border-2 border-border px-2.5 text-xs font-bold text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground active:scale-95 ${compact ? "max-sm:w-9 max-sm:px-0" : ""}`}
      data-testid={testId}
    >
      <Pencil className="h-4 w-4" />
      <span className={compact ? "max-sm:hidden" : ""}>{text}</span>
    </button>
  );
}

/** What is changed, and under it, where the window has its button, the ones that save it or leave it. */
function Frame({ ar, save, saving, ready, onSave, onClose, children }: {
  ar: boolean;
  save: string;
  saving: boolean;
  ready: boolean;
  onSave: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <>
      {/* (The till's number pad stands beside this window: components/pos/OnScreenKeyboard.tsx.) */}
      <div className={`min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 transition-opacity sm:p-5 ${saving ? "pointer-events-none opacity-50" : ""}`} data-pad="beside">{children}</div>
      <div className="flex shrink-0 gap-2 border-t border-border p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-4">
        <button
          type="button"
          onClick={onSave}
          disabled={!ready || saving}
          className="flex h-14 flex-1 items-center justify-center gap-2.5 rounded-2xl bg-foreground text-lg font-bold text-background shadow-sm transition-colors hover:bg-foreground/90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:h-16"
          data-testid="button-product-edit-save"
        >
          {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}
          {save}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="h-14 rounded-2xl border-2 border-border px-6 text-base font-semibold transition-colors hover:bg-muted active:scale-95 disabled:opacity-40 sm:h-16"
          data-testid="button-product-edit-cancel"
        >
          {ar ? "إلغاء" : "Cancel"}
        </button>
      </div>
    </>
  );
}

/* ── The price ─────────────────────────────────────────────────────────────── */

/** A price as it is typed: without ".00". */
const plain = (price: unknown) => {
  const n = parseFloat(String(price ?? ""));
  return n > 0 ? String(n) : "";
};

export function PriceEdit({ product, ar, onClose, onSaved }: {
  product: Product;
  ar: boolean;
  onClose: () => void;
  /** The product as the server has it now. */
  onSaved: (product: Product) => void;
}) {
  const { toast } = useToast();
  const update = useUpdateProduct();
  const [first] = useState(() => ({ price: plain(product.price), sale: plain(salePriceOf(product)) }));
  const [price, setPrice] = useState(first.price);
  const [sale, setSale] = useState(first.sale);

  const full = Number(price) || 0, reduced = Number(sale) || 0;
  const tooHigh = reduced > 0 && full > 0 && reduced >= full;
  const ready = full > 0 && !tooHigh;

  const save = async () => {
    if (!ready || update.isPending) return;
    if (full === Number(first.price) && reduced === (Number(first.sale) || 0)) return onClose();
    try {
      const saved = await update.mutateAsync({ id: product.id, price: String(full), discountPrice: reduced > 0 ? String(reduced) : null });
      toast({ title: ar ? "تم تحديث السعر" : "Price updated", duration: 2000 });
      onSaved(saved as unknown as Product);
    } catch (err) {
      toast({
        title: ar ? "لم يُحفظ السعر" : "The price was not saved",
        description: isNetworkError(err) || isTimeoutError(err) ? offlineText(ar) : ar ? "يرجى المحاولة مرة أخرى." : "Try again.",
        variant: "destructive",
      });
    }
  };

  const field = (name: string, value: string, set: (typed: string) => void, { first: takesCursor, wrong, placeholder, testId }: { first: boolean; wrong: boolean; placeholder?: string; testId: string }) => (
    <label className="block min-w-0">
      <span className={`mb-2 block ${label}`}>{name}</span>
      <span className={`flex h-14 items-center gap-2 rounded-2xl border-2 bg-background px-4 focus-within:border-foreground ${wrong ? "border-red-400" : "border-border"}`} dir="ltr">
        <span className="text-lg font-semibold text-muted-foreground">₪</span>
        <input
          type="text"
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          autoFocus={takesCursor}
          value={value}
          placeholder={placeholder}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => set(typedAmount(e.target.value))}
          onKeyDown={enters(() => void save())}
          aria-invalid={wrong}
          className="w-0 min-w-0 flex-1 bg-transparent text-end text-xl font-bold tabular-nums outline-none placeholder:text-sm placeholder:font-medium placeholder:text-muted-foreground/60"
          data-testid={testId}
        />
      </span>
    </label>
  );

  return (
    <Frame ar={ar} save={ar ? "حفظ السعر" : "Save the price"} saving={update.isPending} ready={ready} onSave={() => void save()} onClose={onClose}>
      <div>
        {/* The cursor is in the price she pays today. */}
        <div className="grid grid-cols-2 gap-3">
          {field(ar ? "السعر" : "Price", price, setPrice, { first: !first.sale, wrong: !full, testId: "input-product-price" })}
          {field(ar ? "سعر الخصم" : "Sale price", sale, setSale, { first: !!first.sale, wrong: tooHigh, placeholder: ar ? "بدون خصم" : "No sale", testId: "input-product-sale-price" })}
        </div>
        <p className={`mt-2 flex min-h-9 items-center justify-end gap-2 text-sm font-medium ${tooHigh ? "text-red-600" : "text-muted-foreground"}`} data-testid="text-product-sale">
          {tooHigh ? (ar ? "يجب أن يكون سعر الخصم أقل من السعر" : "The sale price must be under the price") : reduced > 0 && full > 0 ? (ar ? `خصم ${Math.round((1 - reduced / full) * 100)}%` : `${Math.round((1 - reduced / full) * 100)}% off`) : ""}
          {sale !== "" && (
            <button type="button" onClick={() => setSale("")} className="flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" data-testid="button-product-no-sale">
              <X className="h-3.5 w-3.5" />
              {ar ? "إزالة الخصم" : "End the sale"}
            </button>
          )}
        </p>
      </div>
    </Frame>
  );
}

/* ── The sizes ─────────────────────────────────────────────────────────────── */

type Sizes = Record<string, number>;
const MOST = 999;
const sizesNow = (product: Product, color: string): Sizes => Object.fromEntries(sizesOf(product, color).map((size) => [size, stockOf(product, color, size)]));
const same = (a: Sizes, b: Sizes) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((size) => a[size] === b[size]);
/** The product with these sizes in this colour, counted together as the server does (storage.ts, setSizes). */
function withSizes(product: Product, color: string, sizeInventory: Sizes): Product {
  const sheet = stockSheet(product);
  const shelf = sheet.colorVariants.find((cv) => cv.name === color) ?? sheet;
  shelf.sizeInventory = sizeInventory;
  shelf.sizes = Object.keys(sizeInventory);
  if (sheet.colorVariants.length > 0) sheet.sizes = Array.from(new Set(sheet.colorVariants.flatMap((cv) => cv.sizes as string[])));
  return { ...product, ...stockFields(sheet) } as Product;
}

const LETTERS = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL"];
const SHOES = ["36", "37", "38", "39", "40", "41"];
/** The sizes that can be added to these: the ones after them, one before them and the ones missing between them. */
function sizesToAdd(there: string[], shoes: boolean): string[] {
  const has = new Set(there.map((size) => size.trim().toUpperCase()));
  if (has.size === 0) return shoes ? SHOES : LETTERS.slice(1, 6);
  if (LETTERS.some((size) => has.has(size))) return LETTERS.filter((size) => !has.has(size));
  const after = getPosSizeHints(there), numbers = there.map(Number).filter((n) => n > 0);
  if (numbers.length === 0 || after.length === 0) return after;
  const least = Math.min(...numbers), most = Math.max(...numbers), step = Number(after[0]) - most;
  const before: string[] = [];
  for (let n = least - step; n > 0 && n < most; n += step) if (!has.has(String(n))) before.push(String(n));
  return [...before, ...after];
}

export function SizesEdit({ product, color, shoes, ar, colours, onClose, onSaved }: {
  product: Product;
  /** The colour that is open; none for a product without colours. */
  color: string;
  shoes: boolean;
  ar: boolean;
  /** The window's own choice of colour: each colour keeps what was changed in it until all is saved. */
  colours: ReactNode;
  onClose: () => void;
  onSaved: (product: Product) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  // The sizes as the server has them, by colour. They go to it with what was typed: a pair sold meanwhile stays sold (shared/stockEdit.ts).
  const [seen, setSeen] = useState<Record<string, Sizes>>(() =>
    Object.fromEntries((variantsOf(product).length > 0 ? variantsOf(product).map((cv) => cv.name) : [""]).map((name) => [name, sizesNow(product, name)])));
  const [typed, setTyped] = useState(seen);
  /** The colour whose save was never answered: it may have been done, or not. */
  const unanswered = useRef<string | null>(null);

  const mine = typed[color] ?? {}, was = seen[color] ?? {};
  const set = (size: string, count: number) => setTyped((before) => ({ ...before, [color]: { ...before[color], [size]: Math.max(0, Math.min(MOST, count)) } }));
  const remove = (size: string) => setTyped((before) => ({ ...before, [color]: Object.fromEntries(Object.entries(before[color] ?? {}).filter(([name]) => name !== size)) }));
  const sizes = sortSizes(Object.keys(mine)), more = sizesToAdd(sizes, shoes);

  const save = async () => {
    if (saving) return;
    const changed = Object.keys(typed).filter((name) => name === unanswered.current || !same(typed[name], seen[name] ?? {}));
    if (changed.length === 0) return onClose();
    setSaving(true);
    let there = seen;
    try {
      if (!(await ensureOnline())) throw new Error("network_error");
      for (const name of changed) {
        // After a save that was not answered the numbers on the screen are sent as they are: added to again, they would count twice.
        const again = unanswered.current === name;
        unanswered.current = name;
        const res = await fetch(`/api/products/${product.id}/variant-stock`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          signal: timeoutSignal(20_000),
          body: JSON.stringify({ variantName: name || null, sizeInventory: typed[name], ...(again ? {} : { seen: seen[name] ?? {} }) }),
        });
        if (res.status < 500) unanswered.current = null;
        if (!res.ok) throw new Error("save_failed");
        const { sizeInventory } = unwrapApiResponse<{ sizeInventory: Sizes }>(await res.json());
        there = { ...there, [name]: sizeInventory };
        setSeen(there);
        setTyped((before) => ({ ...before, [name]: sizeInventory }));
      }
      const saved = Object.entries(there).reduce((p, [name, its]) => withSizes(p, name, its), product);
      qc.setQueryData<any[]>([api.products.list.path], (list) => list?.map((p) => (Number(p?.id) === Number(saved.id) ? { ...p, ...stockFields(stockSheet(saved)) } : p)));
      toast({ title: ar ? "تم تحديث المقاسات" : "Sizes updated", duration: 2000 });
      onSaved(saved);
    } catch (err) {
      toast({
        title: ar ? "لم تُحفظ المقاسات" : "The sizes were not saved",
        description: isNetworkError(err) || isTimeoutError(err) ? offlineText(ar) : ar ? "يرجى المحاولة مرة أخرى." : "Try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const step = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-border transition-colors hover:bg-muted active:scale-95 disabled:cursor-not-allowed disabled:opacity-30";
  return (
    <Frame ar={ar} save={ar ? "حفظ المقاسات" : "Save the sizes"} saving={saving} ready onSave={() => void save()} onClose={onClose}>
      {colours}
      <div>
        <span className={`mb-3 block ${label}`}>{ar ? "عدد القطع من كل مقاس" : "Pieces of each size"}</span>
        {sizes.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="product-edit-sizes">
            {sizes.map((size) => (
              <div key={size} className={`rounded-2xl border-2 p-2 ${was[size] === mine[size] ? "border-border" : "border-violet-400 dark:border-violet-700"}`} data-testid={`product-edit-size-${size}`}>
                <div className="relative mb-1.5 flex h-7 items-center justify-center">
                  <span className="text-base font-bold ltr-num">{size}</span>
                  {/* None of it is left: it can be taken off the product. */}
                  {mine[size] === 0 && (
                    <button type="button" onClick={() => remove(size)} title={ar ? `إزالة المقاس ${size}` : `Take size ${size} off`} aria-label={ar ? `إزالة المقاس ${size}` : `Take size ${size} off`} className="absolute end-0 top-0 flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40" data-testid={`button-product-size-remove-${size}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => set(size, mine[size] - 1)} disabled={mine[size] <= 0} className={step} aria-label={ar ? "أقل" : "Less"} data-testid={`button-product-size-less-${size}`}><Minus className="h-4 w-4" /></button>
                  <input
                    type="text"
                    inputMode="numeric"
                    enterKeyHint="done"
                    autoComplete="off"
                    value={mine[size]}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => set(size, Number(normalizeArabicDigits(e.target.value).replace(/\D/g, "")) || 0)}
                    onKeyDown={enters()}
                    aria-label={ar ? `عدد قطع المقاس ${size}` : `Pieces of size ${size}`}
                    className={`h-11 w-0 min-w-0 flex-1 rounded-xl bg-transparent text-center text-xl font-bold tabular-nums outline-none focus:bg-muted ${mine[size] === 0 ? "text-muted-foreground/60" : ""}`}
                    data-testid={`input-product-size-${size}`}
                  />
                  <button type="button" onClick={() => set(size, mine[size] + 1)} disabled={mine[size] >= MOST} className={step} aria-label={ar ? "أكثر" : "More"} data-testid={`button-product-size-more-${size}`}><Plus className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
        {more.length > 0 && (
          <div className={`flex flex-wrap items-center gap-1.5 ${sizes.length > 0 ? "mt-3" : ""}`}>
            <span className="me-1 text-xs text-muted-foreground">{ar ? "إضافة مقاس:" : "Add a size:"}</span>
            {more.map((size) => (
              <button key={size} type="button" onClick={() => set(size, 1)} className="flex h-9 items-center gap-1 rounded-full bg-violet-50 px-3 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-100 active:scale-95 dark:bg-violet-950/30 dark:text-violet-400 dark:hover:bg-violet-950/50" data-testid={`button-product-size-add-${size}`}>
                <Plus className="h-3.5 w-3.5" />
                <span className="ltr-num">{size}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Frame>
  );
}
