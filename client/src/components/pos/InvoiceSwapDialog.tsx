import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, Check, Minus, Package, Pencil, Plus, RefreshCw, Search, X } from "lucide-react";
import type { ColorVariant, Product } from "@shared/schema";
import { invoiceLines, invoicePaid, isDeliverySale, posMethod } from "@shared/posMath";
import { swapsTogether } from "@shared/posSwap";
import { pName } from "@/i18n";
import { pieceCount } from "@/lib/counted";
import { itemName } from "@/lib/productNames";
import { isMobileOS } from "@/lib/device";
import { findByBarcode } from "@/lib/findByBarcode";
import { useToast } from "@/hooks/use-toast";
import { isNetworkError } from "@/lib/connection";
import { optimizeCloudinaryUrl, sortSizes } from "@/lib/utils";
import { translateColorName } from "@/lib/colorFamilies";
import { isProductNumber, productNumberFirst, typedProductNumber } from "@/lib/productNumber";
import { BackBy, PayWindow, type Payment } from "@/components/pos/PayWindow";
import { ScanButton } from "@/components/pos/BarcodeCamera";

/**
 * Swap a piece, or several at once, directly on an invoice — a delivery invoice from the invoice
 * view, and any invoice from the exchange window (the shop's exchanges work the same way now).
 *
 * The customer asked for another size, colour or model — or wants two or three
 * pieces for the one she bought — so the invoice itself is changed: the current
 * piece goes back to stock, the new pieces come out, and the invoice total moves
 * by the price difference. No second "exchange invoice" is made.
 * One screen, top to bottom: the piece on the invoice → the new piece(s) →
 * what happens to the price → confirm. At the shop a dearer piece is paid for in the payment window
 * before the swap is made; a delivery's difference is settled by the courier.
 * With several pieces, they stand in a list and open one after the other: a size chosen for one opens
 * the next, and the difference is worked out once, over all of them.
 */
interface InvoiceSwapDialogProps {
  order: any;
  /** The places on the invoice of the pieces to swap. */
  itemIndexes: number[];
  products: Product[];
  ar: boolean;
  /** The POS on-screen keyboard is showing — sit above it. */
  keyboardOpen?: boolean;
  /** The admin's exception is on in the exchange window (past the exchange days, an exchange invoice). */
  override?: boolean;
  onClose: () => void;
  /** The changed invoice, and at the shop what to hand back (`note`: anything else to say about the money). */
  onSwapped: (order: any, money?: { change: number; cardBack: number; note?: string }) => void;
}

const money = (n: number) => `₪${n.toFixed(2)}`;

type Variant = { productId: number; color: string; size: string };
/** A new piece already added to the swap. */
type Piece = Variant & { key: string; quantity: number };
/** A piece of the invoice that is being swapped, as it was when the window opened. */
type SwapLine = Variant & { index: number; name: string; quantity: number; price: number };
/** What was chosen for one: how many of it come back, and what is taken for them (nothing, when the others pay for it). */
type Choice = { qty: number; pieces: Piece[] };
type Choices = Record<number, Choice>;
const sameVariant = (a: Variant, b: Variant) => a.productId === b.productId && a.color === b.color && a.size === b.size;
const without = (choices: Choices, index: number | null): Choices => Object.fromEntries(Object.entries(choices).filter(([key]) => Number(key) !== index));

/** Forgiving text match: case, Arabic letter forms and diacritics don't matter. */
const fold = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();

const variantsOf = (p: Product | null | undefined) => ((p?.colorVariants as ColorVariant[] | undefined) || []);

function sizesOf(p: Product, color: string): string[] {
  const variants = variantsOf(p);
  if (variants.length > 0) {
    const cv = variants.find((v) => v.name === color);
    if (!cv) return [];
    return sortSizes(Array.from(new Set([...(cv.sizes || []), ...Object.keys(cv.sizeInventory || {})])));
  }
  const inv = (p.sizeInventory as Record<string, number> | null) || {};
  return sortSizes(Array.from(new Set([...((p.sizes as string[] | null) || []), ...Object.keys(inv)])));
}

function stockOf(p: Product, color: string, size: string): number {
  const variants = variantsOf(p);
  if (variants.length > 0) {
    const cv = variants.find((v) => v.name === color);
    if (!cv) return 0;
    const inv = cv.sizeInventory || {};
    if (size) return Math.max(0, Number(inv[size]) || 0);
    return Object.values(inv).reduce((s: number, q) => s + (Number(q) || 0), 0);
  }
  const inv = (p.sizeInventory as Record<string, number> | null) || {};
  if (size) return Math.max(0, Number(inv[size]) || 0);
  return Math.max(0, Number(p.stockQuantity) || 0);
}

function colorStock(p: Product, color: string): number {
  const sizes = sizesOf(p, color);
  if (sizes.length === 0) return stockOf(p, color, "");
  return sizes.reduce((s, size) => s + stockOf(p, color, size), 0);
}

function hasAnyStock(p: Product): boolean {
  const variants = variantsOf(p);
  if (variants.length > 0) return variants.some((cv) => colorStock(p, cv.name) > 0);
  return colorStock(p, "") > 0;
}

const imageOf = (p: Product | null | undefined, color: string) =>
  variantsOf(p).find((cv) => cv.name === color)?.mainImage || p?.mainImage || "";

const listPriceOf = (p: Product) => parseFloat((p.discountPrice as string | null) || p.price) || 0;

function Thumb({ src, alt, className }: { src: string; alt: string; className: string }) {
  return (
    <div className={`overflow-hidden rounded-lg border border-border bg-muted ${className}`}>
      {src ? (
        <img
          src={optimizeCloudinaryUrl(src, 180) || src}
          alt={alt}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={(event) => {
            event.currentTarget.src = "/placeholder-product.svg";
          }}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted-foreground/40">
          <Package className="h-5 w-5" />
        </div>
      )}
    </div>
  );
}

export default function InvoiceSwapDialog({
  order,
  itemIndexes,
  products,
  ar,
  keyboardOpen,
  override = false,
  onClose,
  onSwapped,
}: InvoiceSwapDialogProps) {
  const { toast } = useToast();
  const t = (a: string, e: string) => (ar ? a : e);
  const colorLabel = (name: string) => (name ? translateColorName(name, ar ? "ar" : "en") : "");

  // The lines being swapped are frozen when the dialog opens, so a list refresh
  // behind it can't change what the admin is looking at.
  const [lines, setLines] = useState<SwapLine[]>(() => {
    const onInvoice = invoiceLines(order);
    return [...itemIndexes].sort((a, b) => a - b).map((index) => {
      const it = (order?.items || [])[index] || {};
      return {
        index,
        productId: Number(it.productId ?? it.product_id ?? 0),
        name: String(it.name ?? ""),
        size: it.size ? String(it.size) : "",
        color: it.color ? String(it.color) : "",
        // Only the pieces that are still with the customer.
        quantity: Math.max(1, onInvoice[index]?.out ?? (Number(it.quantity) || 1)),
        price: parseFloat(it.price || 0) || 0,
      };
    });
  });
  const many = itemIndexes.length > 1;
  // Of several pieces one is open at a time (none once each has its new piece); what was chosen for the others is kept here.
  const [openIndex, setOpenIndex] = useState<number | null>(lines[0]?.index ?? null);
  const [choices, setChoices] = useState<Choices>({});
  const line = lines.find((l) => l.index === openIndex) ?? lines[0];
  const { productId: lineProductId, size: lineSize, color: lineColor, quantity: lineQty, price: oldPrice } = line;
  const lineProduct = useMemo(
    () => products.find((p) => Number(p.id) === lineProductId) || null,
    [products, lineProductId],
  );

  // One piece of the line; a line ticked with others comes back whole.
  const [qty, setQty] = useState(many ? lineQty : 1);
  // Most swaps are "same model, another size", so the dialog opens on the
  // same model and colour with its sizes ready to tap.
  const [selectedId, setSelectedId] = useState<number | null>(lineProduct ? lineProductId : null);
  const [color, setColor] = useState(lineProduct ? lineColor : "");
  const [size, setSize] = useState("");
  const [picking, setPicking] = useState(!lineProduct);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  // New pieces already added (one piece can be swapped for two or three). The picker
  // below them is the piece being chosen now; it joins the list on confirm too.
  const [pieces, setPieces] = useState<Piece[]>([]);
  const delivery = isDeliverySale(order);
  // The difference is being paid (in its own window), or how it goes back when it isn't the way it was paid.
  const [paying, setPaying] = useState(false);
  const payingRef = useRef(false);
  payingRef.current = paying;
  const [cashBack, setCashBack] = useState(false);

  // When the on-screen keyboard opens for the search box, the dialog moves up above it
  // and stays there until a model is picked. Tapping a result closes the keyboard first;
  // if the dialog jumped back to the centre at that moment the tap would land on nothing.
  const [raised, setRaised] = useState(false);
  useEffect(() => {
    if (keyboardOpen) setRaised(true);
  }, [keyboardOpen]);
  useEffect(() => {
    if (!picking) setRaised(false);
  }, [picking]);

  const openRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (many) openRef.current?.scrollIntoView({ block: "nearest" });
  }, [many, openIndex, picking]);

  // Always read the product from the live list so stock numbers stay current.
  const selected = useMemo(
    () => (selectedId == null ? null : products.find((p) => Number(p.id) === selectedId) || null),
    [products, selectedId],
  );

  const pickProduct = (p: Product, preferredColor?: string, forLine: SwapLine = line) => {
    const variants = variantsOf(p);
    const sameModel = Number(p.id) === forLine.productId;
    const nextColor =
      variants.length === 0
        ? ""
        : preferredColor && variants.some((cv) => cv.name === preferredColor)
          ? preferredColor
          : sameModel && variants.some((cv) => cv.name === forLine.color)
            ? forLine.color
            : (variants.find((cv) => colorStock(p, cv.name) > 0) || variants[0]).name;
    setSelectedId(Number(p.id));
    setColor(nextColor);
    setSize("");
    setPicking(false);
    setSearch("");
  };

  // A scanned barcode picks the replacement model straight away. A scanner types
  // very fast and ends with Enter, so it is told apart from a person typing by the
  // gap between keys (same rule as the POS itself, which stands down while this is open).
  const onScanRef = useRef<(code: string) => void>(() => {});
  onScanRef.current = (code: string) => {
    const hit = findByBarcode(products, code);
    if (!hit) {
      toast({ title: t("لم يُعثر على المنتج", "Product not found"), description: t(`ما في منتج بهاد الرقم: ${code.trim()}`, `No product has this code: ${code.trim()}`), variant: "destructive" });
      return;
    }
    if (openIndex !== null) return pickProduct(hit.product, hit.color);
    // Every piece has its replacement already: this one comes on top, beside the last piece's.
    const last = lines[lines.length - 1], chosen = choices[last.index];
    setOpenIndex(last.index);
    setQty(chosen?.qty ?? last.quantity);
    setPieces(chosen?.pieces ?? []);
    setChoices(without(choices, last.index));
    pickProduct(hit.product, hit.color, last);
  };
  useEffect(() => {
    const SCAN_GAP_MS = 45;
    const MIN_SCAN_LENGTH = 3;
    let buffer = "";
    let lastTime = 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (payingRef.current || e.ctrlKey || e.metaKey || e.altKey || e.repeat) {
        buffer = "";
        return;
      }
      const gap = e.timeStamp - lastTime; // when the key was pressed, not when a busy page got to it
      lastTime = e.timeStamp;
      if (e.key === "Enter") {
        if (buffer.length >= MIN_SCAN_LENGTH) {
          e.preventDefault();
          e.stopPropagation();
          const scanned = buffer;
          buffer = "";
          onScanRef.current(scanned);
        } else {
          buffer = "";
        }
        return;
      }
      if (e.key.length !== 1) return;
      buffer = gap <= SCAN_GAP_MS ? buffer + e.key : e.key;
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving && !payingRef.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const isCurrentPiece = (p: Product, c: string, s: string) =>
    Number(p.id) === lineProductId && c === lineColor && s === lineSize;

  const productOf = (id: number) => products.find((p) => Number(p.id) === id) || null;
  // How many of a piece are taken already (on this line's list and by the other lines), so the stock shown is what is really left.
  const taken = (v: Variant, exceptKey?: string) =>
    [...pieces.filter((pc) => pc.key !== exceptKey), ...Object.values(choices).flatMap((c) => c.pieces)].reduce((sum, pc) => (sameVariant(pc, v) ? sum + pc.quantity : sum), 0);
  // What another line gives back in this same swap is on the shelf again before the new pieces go out.
  const comingBack = (v: Variant) => lines.reduce((sum, l) => (l.index !== line.index && sameVariant(l, v) ? sum + (choices[l.index]?.qty ?? l.quantity) : sum), 0);
  const leftOf = (p: Product, c: string, s: string, exceptKey?: string) => {
    const v = { productId: Number(p.id), color: c, size: s };
    return stockOf(p, c, s) + comingBack(v) - taken(v, exceptKey);
  };

  const variants = variantsOf(selected);
  const sizes = selected ? sizesOf(selected, color) : [];
  const needsColor = variants.length > 0;
  const needsSize = sizes.length > 0;
  const available = selected && (!needsColor || color) && (!needsSize || size) ? leftOf(selected, color, size) : 0;
  const sameModel = !!selected && Number(selected.id) === lineProductId;
  // The piece being chosen now is complete and in stock.
  const draftReady =
    openIndex !== null &&
    !picking &&
    !!selected &&
    (!needsColor || !!color) &&
    (!needsSize || !!size) &&
    !isCurrentPiece(selected, color, size) &&
    available >= 1;
  // Something was started in the picker but not finished (a model with no size yet).
  const draftStarted = openIndex !== null && !picking && !!selected && !draftReady;
  // Two pieces for another size are two of that size, as far as there are; the list takes its part of them.
  const listed = pieces.reduce((sum, pc) => sum + pc.quantity, 0);
  const wanted = Math.max(1, qty - listed);
  const draftQty = Math.max(1, Math.min(wanted, available));

  // Every new piece: the list, plus the one in the picker when it is complete.
  const allPieces: Piece[] = useMemo(() => {
    const list = pieces.map((pc) => ({ ...pc }));
    if (draftReady && selected) {
      const draft = { key: "draft", productId: Number(selected.id), color, size, quantity: draftQty };
      const twin = list.find((pc) => sameVariant(pc, draft));
      if (twin) twin.quantity += draft.quantity;
      else list.push(draft);
    }
    return list;
  }, [pieces, draftReady, selected, color, size, draftQty]);

  // Another size/colour of the same model keeps the price it was sold at; another model its own price.
  const unitPriceOf = (pc: { productId: number }, forLine: SwapLine = line) => {
    if (pc.productId === forLine.productId) return forLine.price;
    const p = productOf(pc.productId);
    return p ? listPriceOf(p) : 0;
  };
  // The open piece is settled when something is chosen for it and nothing is left half chosen.
  const lineReady = openIndex !== null && allPieces.length > 0 && !draftStarted;
  /** What was chosen for a line so far (the open one is still being chosen). */
  const choiceOf = (l: SwapLine): Choice | undefined => (l.index === openIndex ? (lineReady ? { qty, pieces: allPieces } : undefined) : choices[l.index]);
  const valueOf = (l: SwapLine, choice: Choice) => choice.pieces.reduce((sum, pc) => sum + unitPriceOf(pc, l) * pc.quantity, 0);
  const waiting = lines.filter((l) => !choiceOf(l)).length;
  const settled = lines.map((l) => ({ line: l, choice: choiceOf(l) })).filter((x): x is { line: SwapLine; choice: Choice } => !!x.choice);
  const backCount = settled.reduce((sum, x) => sum + x.choice.qty, 0);
  const newPieces = settled.flatMap((x) => x.choice.pieces);
  const piecesCount = newPieces.reduce((sum, pc) => sum + pc.quantity, 0);
  const openCount = allPieces.reduce((sum, pc) => sum + pc.quantity, 0);
  const newValue = settled.reduce((sum, x) => sum + valueOf(x.line, x.choice), 0);
  const returnedValue = settled.reduce((sum, x) => sum + x.line.price * x.choice.qty, 0);
  const rawDiff = newValue - returnedValue;
  // The price difference is always charged (or given back): there is no "no difference" option.
  const diff = rawDiff;
  const oldTotal = parseFloat(order?.total_amount ?? order?.totalAmount ?? 0) || 0;
  const newTotal = Math.max(0, oldTotal + diff);
  const ready = waiting === 0 && piecesCount > 0;

  /** Opens a line, on what was chosen for it before or on its own model with the sizes ready to tap. */
  const openLine = (l: SwapLine, from: Choices) => {
    const chosen = from[l.index], own = productOf(l.productId);
    const only = chosen?.pieces.length === 1 && chosen.pieces[0].quantity === chosen.qty ? chosen.pieces[0] : null;
    const start = only ?? (chosen?.pieces.length || !own ? null : { productId: l.productId, color: l.color, size: "" });
    setOpenIndex(l.index);
    setQty(chosen?.qty ?? l.quantity);
    setPieces(only ? [] : chosen?.pieces ?? []);
    setSelectedId(start?.productId ?? null);
    setColor(start?.color ?? "");
    setSize(start?.size ?? "");
    setPicking(!start && !chosen?.pieces.length);
    setSearch("");
    setChoices(without(from, l.index));
  };
  /** Keeps the choice for the open line and goes on: the next one that waits opens, or none when each has its own. */
  const settle = (choice: Choice) => {
    const next = { ...choices, [line.index]: choice };
    const at = lines.indexOf(line);
    const then = [...lines.slice(at + 1), ...lines.slice(0, at)].find((l) => !next[l.index]);
    if (then) return openLine(then, next);
    setChoices(next);
    setOpenIndex(null);
    setPicking(false);
    setSearch("");
  };
  /** A press on another line: what was finished on the open one is kept. */
  const goTo = (l: SwapLine) => {
    const mine = openIndex === null ? undefined : choiceOf(line);
    openLine(l, mine ? { ...choices, [line.index]: mine } : choices);
  };
  /** Ticked by mistake: the line stays on the invoice as it is. */
  const leaveOut = (l: SwapLine) => {
    const rest = lines.filter((x) => x.index !== l.index), next = without(choices, l.index);
    setLines(rest);
    if (l.index !== openIndex) return setChoices(next);
    const then = rest.find((x) => !next[x.index]);
    if (then) return openLine(then, next);
    setChoices(next);
    setOpenIndex(null);
  };
  // Of several pieces, most go for another size: a tap on it settles the piece and opens the next one.
  const chooseSize = (s: string) => {
    setSize(s);
    if (!many || !selected || pieces.length > 0) return;
    const there = leftOf(selected, color, s);
    if (there >= qty) settle({ qty, pieces: [{ key: `${line.index}|${selected.id}|${color}|${s}`, productId: Number(selected.id), color, size: s, quantity: qty }] });
  };

  const addDraftToList = () => {
    if (!draftReady || !selected) return;
    const draft = { productId: Number(selected.id), color, size };
    // Another piece is coming: of two that come back, this one stands for the first.
    const quantity = Math.max(1, draftQty === wanted ? draftQty - 1 : draftQty);
    setPieces((prev) => {
      const twin = prev.find((pc) => sameVariant(pc, draft));
      if (twin) return prev.map((pc) => (pc === twin ? { ...pc, quantity: pc.quantity + quantity } : pc));
      return [...prev, { key: `${draft.productId}|${draft.color}|${draft.size}|${Date.now()}`, ...draft, quantity }];
    });
    // Ready for the next piece: open the search (the same model is listed first).
    setSelectedId(null);
    setColor("");
    setSize("");
    setPicking(true);
    setSearch("");
  };
  const changePieceQty = (key: string, delta: number) =>
    setPieces((prev) =>
      prev.map((pc) => {
        if (pc.key !== key) return pc;
        const p = productOf(pc.productId);
        const max = p ? leftOf(p, pc.color, pc.size, pc.key) : pc.quantity;
        return { ...pc, quantity: Math.max(1, Math.min(max, pc.quantity + delta)) };
      }),
    );
  const removePiece = (key: string) => {
    setPieces((prev) => prev.filter((pc) => pc.key !== key));
  };

  const results = useMemo(() => {
    if (!picking) return [];
    const tokens = fold(search).split(/\s+/).filter(Boolean);
    const lineCategory = lineProduct?.categoryId ?? null;
    const found = products
      .filter((p) => hasAnyStock(p))
      .filter((p) => {
        if (tokens.length === 0) return true;
        // The product number ("245", "#245", "رقم المنتج 245") finds that exact piece.
        if (isProductNumber(p, search)) return true;
        const haystack = fold(
          [
            p.name,
            (p as any).nameEn,
            (p as any).nameAr,
            (p as any).barcode,
            ...variantsOf(p).flatMap((cv) => [cv.name, cv.barcode]),
          ]
            .filter(Boolean)
            .join(" "),
        );
        return tokens.every((token) => haystack.includes(token));
      })
      // The same model first, then its section — that is where the swap usually stays.
      .sort(
        (a, b) =>
          Number(Number(b.id) === lineProductId) - Number(Number(a.id) === lineProductId) ||
          Number(b.categoryId === lineCategory) - Number(a.categoryId === lineCategory),
      );
    // A typed product number puts that piece at the very top.
    return productNumberFirst(found, search).slice(0, 40);
  }, [picking, search, products, lineProduct, lineProductId]);

  const describe = (name: string, s: string, c: string) => [name, s, c].filter(Boolean).join(" · ");

  const swap = async (payment?: Payment) => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/pos/orders/${order.id}/swap-item`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          swaps: settled.map(({ line: l, choice }) => ({
            itemIndex: l.index,
            expected: { productId: l.productId, size: l.size || null, color: l.color || null },
            quantity: choice.qty,
            replacements: choice.pieces.map((pc) => ({ productId: pc.productId, size: pc.size || null, color: pc.color || null, quantity: pc.quantity })),
          })),
          override,
          ...(payment ? { paidBy: payment.method === "card" ? "card" : "cash" } : diff < 0 && cashBack ? { paidBy: "cash" } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = String(data?.message || "");
        const messages: Record<string, string> = {
          swap_out_of_stock: t(
            `${data?.piece ? `${data.piece}: ` : ""}الكمية غير متوفرة بالمخزون (المتوفر: ${Number(data?.available) || 0})`,
            `${data?.piece ? `${data.piece}: ` : ""}not enough in stock (available: ${Number(data?.available) || 0})`,
          ),
          swap_item_changed: t("الفاتورة تغيّرت — أغلق النافذة وافتح الفاتورة من جديد", "The invoice changed — close this and open the invoice again"),
          swap_item_returned: t("هذه القطعة رجعت للمحل سابقاً ولا يمكن تبديلها من هنا", "This piece was already returned to the shop and can't be swapped here"),
          swap_cancelled: t("الطلب ملغي، ما بتبدّل منه", "This order was cancelled, nothing to swap"),
          swap_not_delivery: t("التبديل من الفاتورة متاح لفواتير التوصيل فقط", "Swapping on the invoice is for delivery invoices only"),
          exchange_window_expired: t("انتهت مدة التبديل لهذه الفاتورة — بس الأدمن بقدر يبدّل", "The exchange days for this invoice are over — only an admin can swap"),
          exchange_invoice_not_exchangeable: t("هاي فاتورة تبديل — بس الأدمن بقدر يبدّل", "This is an exchange invoice — only an admin can swap"),
          swap_admin_only: t("التبديل من الفاتورة للأدمن فقط", "Only an admin can swap on the invoice"),
          swap_same_item: t("هذه نفس القطعة الموجودة في الفاتورة", "That is the same piece already on the invoice"),
          swap_order_not_found: t("الفاتورة غير موجودة", "Invoice not found"),
          swap_product_not_found: t("المنتج البديل غير موجود", "The replacement product no longer exists"),
          swap_color_required: t("اختر لون القطعة البديلة", "Choose the replacement colour"),
          swap_size_required: t("اختر مقاس القطعة البديلة", "Choose the replacement size"),
        };
        throw new Error(messages[code] || t("تعذّر التبديل — حاول مرة ثانية", "Could not swap — try again"));
      }
      const newPiecesText = newPieces
        .map((pc) => {
          const p = productOf(pc.productId);
          return `${pc.quantity > 1 ? `${pc.quantity}× ` : ""}${describe(p ? pName(p) : `#${pc.productId}`, pc.size, colorLabel(pc.color))}`;
        })
        .join(" + ");
      const oldPiecesText = settled
        .map(({ line: l, choice }) => `${choice.qty > 1 ? `${choice.qty}× ` : ""}${describe(itemName(l.name, l.productId), l.size, colorLabel(l.color))}`)
        .join(" + ");
      // The money result of this swap, as the server worked it out.
      const moved = Math.round((swapsTogether<any>(data?.swapHistory).pop() ?? []).reduce((sum, s) => sum + (parseFloat(s?.priceDifference) || 0), 0) * 100) / 100;
      if (delivery) toast({
        title:
          moved > 0.005
            ? t(`تم التبديل · المطلوب من الزبون ${money(moved)}`, `Swapped · due from the customer ${money(moved)}`)
            : moved < -0.005
              ? t(`تم التبديل · يرجع للزبون ${money(Math.abs(moved))}`, `Swapped · back to the customer ${money(Math.abs(moved))}`)
              : t("تم التبديل · لا يوجد فرق في السعر", "Swapped · no price difference"),
        description: `${oldPiecesText}  ${ar ? "←" : "→"}  ${newPiecesText}`,
      });
      if (delivery) return onSwapped(data);
      // By what the server made of it: a price may have changed since this window was opened.
      const before = invoicePaid(order), after = invoicePaid(data);
      const extra = payment?.method === "cash" ? payment.cash - moved : 0;
      onSwapped(data, moved > 0
        ? { change: Math.max(0, extra), cardBack: 0, note: extra < -0.005 ? t(`الفرق ₪${moved.toFixed(2)}، لسا ناقص ₪${(-extra).toFixed(2)}`, `The difference is ₪${moved.toFixed(2)}: ₪${(-extra).toFixed(2)} more to take`) : payment?.method === "card" ? t(`الفرق ₪${moved.toFixed(2)} اندفع بالبطاقة.`, `₪${moved.toFixed(2)} paid by card.`) : undefined }
        : { change: Math.max(0, before.cash - after.cash), cardBack: Math.max(0, before.card - after.card), note: moved === 0 ? t("بدون فرق بالسعر.", "No price difference.") : undefined });
    } catch (err: any) {
      setPaying(false);
      toast({
        title: t("لم يتم التبديل", "Swap not done"),
        description: isNetworkError(err)
          ? t("لا يوجد اتصال — التبديل يحتاج إنترنت", "No connection — swapping needs the internet")
          : err?.message || "",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const stepBadge = (n: number, tone: "amber" | "blue") => (
    <span
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold leading-none ${
        tone === "amber"
          ? "bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-100"
          : "bg-blue-600 text-white"
      }`}
    >
      {n}
    </span>
  );

  const howMany = (
    <div className="flex items-center justify-center gap-1">
      <button
        type="button"
        onClick={() => setQty((q) => Math.max(1, q - 1))}
        disabled={qty <= 1}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-40"
        data-testid="button-swap-qty-minus"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="w-12 text-center text-sm font-bold ltr-num" data-testid="text-swap-qty">
        {qty} / {lineQty}
      </span>
      <button
        type="button"
        onClick={() => setQty((q) => Math.min(lineQty, q + 1))}
        disabled={qty >= lineQty}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-40"
        data-testid="button-swap-qty-plus"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
  /* 1 — the piece on the invoice (tucked away while searching above the keyboard) */
  const currentPiece = (
    <div className={`rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900 dark:bg-amber-950/15 ${raised ? "hidden" : ""}`}>
      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-100">
        {stepBadge(1, "amber")}
        {t("القطعة الحالية في الفاتورة", "The piece on the invoice")}
      </div>
      <div className="flex items-center gap-3">
        <Thumb src={imageOf(lineProduct, lineColor)} alt="" className="h-16 w-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold leading-tight" data-testid="text-swap-current-name">
            {itemName(line.name, lineProductId) || t(`منتج #${lineProductId}`, `Product #${lineProductId}`)}
          </p>
          {(lineSize || lineColor) && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {lineSize && <span className="rounded bg-background px-1.5 py-0.5 text-[11px] font-semibold">{lineSize}</span>}
              {lineColor && <span className="text-[11px] text-muted-foreground">{colorLabel(lineColor)}</span>}
            </div>
          )}
          <p className="mt-1 text-xs text-muted-foreground ltr-num">{money(oldPrice)}</p>
        </div>
        {lineQty > 1 && (
          <div className="shrink-0 text-center">
            <p className="mb-1 text-[10px] text-muted-foreground">{t("عدد القطع للتبديل", "Pieces to swap")}</p>
            {howMany}
          </div>
        )}
      </div>
    </div>
  );
  const downArrow = (
    <div className={`justify-center text-muted-foreground ${raised ? "hidden" : "flex"}`}>
      <ArrowDown className="h-4 w-4" />
    </div>
  );
  /* 2 — the new piece(s) */
  const newPiece = (
    <div className="rounded-xl border-2 border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900 dark:bg-blue-950/10">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 dark:text-blue-100">
          {!many && stepBadge(2, "blue")}
          {openCount > 1 ? t("القطع البديلة", "The new pieces") : many ? t("بدالها", "Instead of it") : t("القطعة البديلة", "The replacement")}
          {openCount > 1 && (
            <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white ltr-num" data-testid="text-swap-pieces-count">
              {openCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {!picking && selected && (
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="flex h-8 items-center gap-1.5 rounded-full border border-blue-200 bg-background px-3 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:text-blue-200 dark:hover:bg-blue-950"
              data-testid="button-swap-other-model"
            >
              <Search className="h-3.5 w-3.5" />
              {t("موديل آخر", "Another model")}
            </button>
          )}
          {((picking && (selected || pieces.length > 0)) || (!picking && selected && pieces.length > 0)) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                if (picking && selected) {
                  setPicking(false);
                  return;
                }
                // Drop the piece being chosen; the list stays as it is.
                setPicking(false);
                setSelectedId(null);
                setColor("");
                setSize("");
              }}
              className="flex h-8 items-center gap-1 rounded-full border border-border bg-background px-3 text-[11px] font-semibold text-muted-foreground hover:bg-muted"
              data-testid="button-swap-cancel-pick"
            >
              <X className="h-3.5 w-3.5" />
              {picking && selected ? t("رجوع", "Back") : t("إلغاء هذه القطعة", "Drop this piece")}
            </button>
          )}
        </div>
      </div>

      {/* The pieces already added */}
      {pieces.length > 0 && (
        <div className="mb-2 space-y-1.5" data-testid="swap-pieces-list">
          {pieces.map((pc) => {
            const p = productOf(pc.productId);
            const max = p ? leftOf(p, pc.color, pc.size, pc.key) : pc.quantity;
            return (
              <div key={pc.key} className="flex items-center gap-2.5 rounded-lg border border-blue-200 bg-background p-2 dark:border-blue-900" data-testid={`swap-piece-${pc.productId}-${pc.size}`}>
                <Thumb src={imageOf(p, pc.color)} alt="" className="h-12 w-10 shrink-0 !rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">{p ? pName(p) : `#${pc.productId}`}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    {pc.size && <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground">{pc.size}</span>}
                    {pc.color && <span>{colorLabel(pc.color)}</span>}
                    <span className="ltr-num">{money(unitPriceOf(pc))}</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => changePieceQty(pc.key, -1)}
                    disabled={pc.quantity <= 1}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-border hover:bg-muted disabled:opacity-40"
                    aria-label={t("أقل", "Less")}
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="w-6 text-center text-sm font-bold ltr-num">{pc.quantity}</span>
                  <button
                    type="button"
                    onClick={() => changePieceQty(pc.key, 1)}
                    disabled={pc.quantity >= max}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-border hover:bg-muted disabled:opacity-40"
                    aria-label={t("أكثر", "More")}
                    data-testid={`button-swap-piece-plus-${pc.productId}-${pc.size}`}
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => removePiece(pc.key)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                  aria-label={t("إزالة", "Remove")}
                  data-testid={`button-swap-piece-remove-${pc.productId}-${pc.size}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {picking ? (
        <div>
          <div className="relative flex gap-2">
            <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !search.trim()) return;
                e.preventDefault();
                const hit = findByBarcode(products, search);
                const typedId = typedProductNumber(search);
                const byNumber = typedId !== null ? results.find((p) => Number(p.id) === typedId) : undefined;
                if (hit) pickProduct(hit.product, hit.color);
                else if (byNumber) pickProduct(byNumber);
                else if (results.length === 1) pickProduct(results[0]);
              }}
              placeholder={t("ابحث بالاسم أو الباركود أو رقم المنتج", "Search by name, barcode or product no.")}
              className="h-10 w-full rounded-lg border border-border bg-background ps-9 pe-3 text-sm outline-none focus:border-blue-400"
              data-testid="input-swap-search"
            />
            {isMobileOS() && (
              <ScanButton
                ar={ar}
                title={t("وجّه الكاميرا على الباركود", "Point the camera at the barcode")}
                onCode={(code) => {
                  const hit = findByBarcode(products, code);
                  if (hit) pickProduct(hit.product, hit.color);
                  return !!hit;
                }}
                className="flex h-10 w-11 shrink-0 items-center justify-center rounded-lg bg-foreground text-background disabled:opacity-60"
                testId="button-scan-swap"
              />
            )}
          </div>
          <div className={`mt-2 overflow-y-auto rounded-lg border border-border bg-background ${raised ? "max-h-44" : "max-h-64"}`}>
            {results.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                {t("لا توجد منتجات مطابقة ومتوفرة", "No matching products in stock")}
              </p>
            ) : (
              results.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => pickProduct(p)}
                  className="flex w-full items-center gap-2.5 border-b border-border/50 px-3 py-2 text-start last:border-0 hover:bg-muted"
                  data-testid={`swap-result-${p.id}`}
                >
                  <Thumb src={p.mainImage || variantsOf(p)[0]?.mainImage || ""} alt="" className="h-11 w-9 shrink-0 !rounded-md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">{pName(p)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      <span className="ltr-num">{money(listPriceOf(p))}</span>
                      <span className="mx-1.5 opacity-40">·</span>
                      <span className="ltr-num">#{p.id}</span>
                    </p>
                  </div>
                  {Number(p.id) === lineProductId && (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      {t("نفس الموديل", "Same model")}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      ) : selected ? (
        <div className={`space-y-3 ${pieces.length > 0 ? "rounded-lg border border-dashed border-blue-300 bg-background/70 p-2.5 dark:border-blue-800" : ""}`}>
          <div className={many && sameModel && pieces.length === 0 ? "hidden" : "flex items-center gap-3"}>
            <Thumb src={imageOf(selected, color)} alt="" className="h-16 w-14 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold leading-tight" data-testid="text-swap-new-name">
                {pName(selected)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground ltr-num">{money(unitPriceOf({ productId: Number(selected.id) }))}</p>
            </div>
            {sameModel && (
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                {t("نفس الموديل", "Same model")}
              </span>
            )}
          </div>

          {needsColor && (
            <div>
              <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">{t("اللون", "Colour")}</p>
              <div className="flex flex-wrap gap-1.5">
                {variants.map((cv) => {
                  const active = color === cv.name;
                  const empty = colorStock(selected, cv.name) <= 0;
                  return (
                    <button
                      key={cv.name}
                      type="button"
                      onClick={() => {
                        setColor(cv.name);
                        setSize("");
                      }}
                      className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                        active
                          ? "border-foreground bg-foreground text-background"
                          : `border-border bg-background hover:border-foreground/40 ${empty ? "opacity-50" : ""}`
                      }`}
                      data-testid={`swap-color-${cv.name}`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/10"
                        style={{ backgroundColor: cv.colorCode || "#ccc" }}
                      />
                      {colorLabel(cv.name)}
                      {empty && !active && <span className="text-[9px]">{t("نفذ", "sold out")}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {needsSize && (
            <div>
              <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">{t("المقاس", "Size")}</p>
              <div className="flex flex-wrap gap-1.5">
                {sizes.map((s) => {
                  const current = isCurrentPiece(selected, color, s);
                  const left = leftOf(selected, color, s);
                  const disabled = current || left < 1;
                  const active = size === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={disabled}
                      onClick={() => chooseSize(s)}
                      className={`min-w-[56px] rounded-lg border px-2.5 py-1.5 text-center transition-colors ${
                        active
                          ? "border-foreground bg-foreground text-background"
                          : current
                            ? "cursor-not-allowed border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                            : disabled
                              ? "cursor-not-allowed border-border bg-muted/30 text-muted-foreground opacity-45"
                              : "border-border bg-background hover:border-foreground/40"
                      }`}
                      data-testid={`swap-size-${s}`}
                    >
                      <span className={`block text-sm font-bold ${disabled && !current ? "line-through" : ""}`}>{s}</span>
                      <span className={`block text-[9px] ${active ? "text-background/70" : ""}`}>
                        {current ? t("الحالية", "current") : left > 0 ? t(`متوفر ${left}`, `${left} left`) : t("نفذ", "sold out")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!needsSize && (!needsColor || !!color) && (
            <p className="text-[11px] text-muted-foreground" data-testid="text-swap-stock">
              {isCurrentPiece(selected, color, "")
                ? t("هذه نفس القطعة الموجودة في الفاتورة — اختر لوناً أو موديلاً آخر", "This is the piece already on the invoice — choose another colour or model")
                : available >= 1
                  ? t(`متوفر بالمخزون: ${available}`, `In stock: ${available}`)
                  : t("غير متوفر بالمخزون", "Out of stock")}
            </p>
          )}
        </div>
      ) : null}

      {/* One piece for two or three: add the chosen piece and pick the next one */}
      {!picking && (selected || pieces.length > 0) && (
        <button
          type="button"
          onClick={() => {
            if (selected) addDraftToList();
            else {
              setPicking(true);
              setSearch("");
            }
          }}
          disabled={!!selected && !draftReady}
          className="mt-2.5 flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-blue-300 bg-background text-xs font-bold text-blue-700 transition-colors hover:border-blue-500 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-blue-800 dark:text-blue-200 dark:hover:bg-blue-950"
          data-testid="button-swap-add-piece"
        >
          <Plus className="h-4 w-4" />
          {t("إضافة قطعة أخرى", "Add another piece")}
        </button>
      )}
    </div>
  );

  const Arrow = ar ? ArrowLeft : ArrowRight;
  const leaveOutButton = (l: SwapLine) => (
    <button
      type="button"
      onClick={() => leaveOut(l)}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
      aria-label={t("ما بدها تتبدّل", "Leave it out of the swap")}
      title={t("ما بدها تتبدّل", "Leave it out of the swap")}
      data-testid={`button-swap-leave-out-${l.index}`}
    >
      <X className="h-4 w-4" />
    </button>
  );
  const pieceText = (l: { size: string; color: string }, n: number) => (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
      {l.size && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-bold text-foreground">{l.size}</span>}
      {l.color && <span className="truncate">{colorLabel(l.color)}</span>}
      {n > 1 && <span className="shrink-0 font-bold text-foreground ltr-num">×{n}</span>}
    </span>
  );
  /** A piece of the list that is not open: what it is, and what was chosen for it. A press opens it. */
  const otherLine = (l: SwapLine) => {
    const chosen = choices[l.index], first = chosen?.pieces[0], product = productOf(l.productId);
    const gap = chosen ? valueOf(l, chosen) - l.price * chosen.qty : 0;
    return (
      <div className={`flex items-center gap-1 rounded-xl border pe-1 transition-colors ${chosen ? "border-green-300 bg-green-50/60 dark:border-green-900 dark:bg-green-950/15" : "border-border bg-background"}`}>
        <button type="button" onClick={() => goTo(l)} className="flex min-w-0 flex-1 items-center gap-2 p-2 text-start" data-testid={`swap-line-${l.index}`} data-chosen={chosen ? "yes" : "no"}>
          <Thumb src={imageOf(product, l.color)} alt="" className="h-12 w-10 shrink-0 !rounded-md" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-xs font-semibold leading-snug">{itemName(l.name, l.productId) || t(`منتج #${l.productId}`, `Product #${l.productId}`)}</span>
            <span className="mt-0.5 block">{pieceText(l, chosen?.qty ?? l.quantity)}</span>
          </span>
          {!chosen ? (
            <span className="flex h-9 shrink-0 items-center rounded-full bg-blue-600 px-3.5 text-xs font-bold text-white">{t("اختار البديل", "Choose")}</span>
          ) : (
            <>
              <Arrow className="h-4 w-4 shrink-0 text-green-700 dark:text-green-400" />
              {first ? (
                <>
                  <Thumb src={imageOf(productOf(first.productId), first.color)} alt="" className="h-12 w-10 shrink-0 !rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-xs font-semibold leading-snug">
                      {first.productId === l.productId ? t("نفس الموديل", "Same model") : productOf(first.productId) ? pName(productOf(first.productId)!) : `#${first.productId}`}
                    </span>
                    <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      {pieceText(first, first.quantity)}
                      {chosen.pieces.length > 1 && <span className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white ltr-num">+{chosen.pieces.length - 1}</span>}
                    </span>
                  </span>
                </>
              ) : (
                <span className="flex-1 text-xs font-semibold text-muted-foreground">{t("بدون بديل", "Nothing instead")}</span>
              )}
              <Pencil className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground sm:block" />
            </>
          )}
        </button>
        <div className="flex min-w-9 shrink-0 flex-col items-center">
          {lines.length > 1 && leaveOutButton(l)}
          {Math.abs(gap) > 0.005 && <span className={`px-0.5 pb-1.5 text-[11px] font-bold ltr-num ${gap > 0 ? "text-red-700 dark:text-red-300" : "text-blue-700 dark:text-blue-300"}`}>{gap > 0 ? "+" : "−"}{money(Math.abs(gap))}</span>}
        </div>
      </div>
    );
  };

  return (
    <>
    {paying && (
      <PayWindow
        due={diff}
        title={t("فرق التبديل على الزبونة", "Difference to pay")}
        methods={["cash", "card"]}
        start={posMethod(order) === "card" ? "card" : "cash"}
        busy={saving}
        ar={ar}
        onPay={(payment) => void swap(payment)}
        onClose={() => setPaying(false)}
      />
    )}
    <div
      className={`fixed inset-0 z-[70] flex ${raised ? "items-start pt-4" : "items-center"} justify-center bg-black/60 p-3 sm:p-4 transition-[padding-top] duration-200`}
      onClick={() => {
        if (!saving) onClose();
      }}
      data-testid="pos-swap-backdrop"
    >
      <div
        className={`flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl ${raised ? "max-h-[52vh]" : "max-h-[92vh]"} transition-[max-height] duration-200`}
        onClick={(e) => e.stopPropagation()}
        dir={ar ? "rtl" : "ltr"}
        data-testid="pos-swap-dialog"
      >
        {/* Header */}
        <div className="relative shrink-0 border-b border-border bg-muted/30 px-5 py-3.5">
          <h3 className="flex items-center gap-2 pe-10 text-base font-bold">
            <ArrowLeftRight className="h-4 w-4" />
            {many ? t(`تبديل ${pieceCount(lines.reduce((sum, l) => sum + (choiceOf(l)?.qty ?? l.quantity), 0), true)}`, `Swap ${pieceCount(lines.reduce((sum, l) => sum + (choiceOf(l)?.qty ?? l.quantity), 0), false)}`) : t("تبديل قطعة", "Swap a piece")}
            <span className="text-sm font-semibold text-muted-foreground">
              {t("فاتورة", "Invoice")} <span className="ltr-num">#{order.id}</span>
            </span>
          </h3>
          <p className="mt-0.5 pe-10 text-[11px] text-muted-foreground">
            {many
              ? t("اختار بديل كل قطعة، والفرق بينحسب مرة وحدة عن الكل", "Choose what replaces each piece; the difference is worked out once, over all of them")
              : t(
                  "القطعة الحالية ترجع للمخزون، والبديلة (قطعة أو أكثر) تنخصم منه وتدخل الفاتورة مكانها",
                  "The current piece goes back to stock; the new piece(s) come out and take its place on the invoice",
                )}
          </p>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="absolute end-4 top-3 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={t("إغلاق", "Close")}
            data-testid="button-swap-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4" data-testid="pos-swap-body">
          {!many ? (
            <>
              {currentPiece}
              {downArrow}
              {newPiece}
            </>
          ) : (
            lines.map((l, at) =>
              l.index !== openIndex ? (
                raised ? null : <div key={l.index}>{otherLine(l)}</div>
              ) : (
                <div key={l.index} ref={openRef} className={raised ? "" : "scroll-my-2 rounded-2xl border-2 border-blue-500 p-2"} data-testid={`swap-open-line-${l.index}`}>
                  {!raised && (
                    <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-2 sm:flex-nowrap">
                      <Thumb src={imageOf(lineProduct, l.color)} alt="" className="h-14 w-11 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-bold text-blue-700 dark:text-blue-300">
                          <span className="ltr-num">{at + 1}</span> {t("من", "of")} <span className="ltr-num">{lines.length}</span>
                        </p>
                        <p className="truncate text-sm font-semibold leading-tight" data-testid="text-swap-current-name">
                          {itemName(l.name, l.productId) || t(`منتج #${l.productId}`, `Product #${l.productId}`)}
                        </p>
                        <p className="mt-0.5 flex min-w-0 items-center gap-1.5">
                          {pieceText(l, 1)}
                          <span className="shrink-0 text-[11px] text-muted-foreground ltr-num">{money(l.price)}</span>
                        </p>
                      </div>
                      {l.quantity > 1 && (
                        <div className="order-last flex w-full items-center justify-between gap-2 rounded-lg bg-muted/50 py-1 pe-1 ps-2.5 sm:order-none sm:w-auto sm:bg-transparent sm:p-0">
                          <span className="text-xs text-muted-foreground sm:hidden">{t("كم قطعة بدها تتبدّل؟", "How many to swap?")}</span>
                          {howMany}
                        </div>
                      )}
                      {lines.length > 1 && leaveOutButton(l)}
                    </div>
                  )}
                  <div className="space-y-2">
                    {newPiece}
                    {!raised && (
                      <div className="flex gap-2">
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => settle({ qty, pieces: [] })}
                            className="h-10 flex-1 rounded-lg border border-border bg-background px-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            title={t("بترجع القطعة وثمنها بينحسب من ثمن القطع الجديدة", "It comes back, and its price goes towards the new pieces")}
                            data-testid="button-swap-nothing"
                          >
                            {t("بدون بديل", "Nothing instead")}
                          </button>
                        )}
                        {lineReady && (
                          <button
                            type="button"
                            onClick={() => settle({ qty, pieces: allPieces.map((pc) => ({ ...pc, key: `${pc.productId}|${pc.color}|${pc.size}|${l.index}` })) })}
                            className="flex h-10 flex-[1.6] items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-sm font-bold text-white transition-colors hover:bg-blue-700"
                            data-testid="button-swap-next"
                          >
                            <Check className="h-4 w-4" />
                            {waiting > 0 ? t("تمام، اللي بعدها", "OK, the next one") : t("تمام", "OK")}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ),
            )
          )}
        </div>

        {/* Footer: the money is always in sight, beside the button */}
        <div className="shrink-0 space-y-3 border-t border-border bg-background px-4 py-3">
          {/* 3 — what happens to the price */}
          {ready && (
            <div data-testid="swap-price-summary">
              {piecesCount > 1 || backCount > 1 ? (
                <div className="mb-2.5 grid grid-cols-2 gap-1.5 text-center">
                  <div className="rounded-lg bg-amber-50 px-2 py-1.5 dark:bg-amber-950/20">
                    <p className="text-[10px] text-muted-foreground">
                      {t("المرتجع", "Returned")} <span className="ltr-num">({backCount})</span>
                    </p>
                    <p className="text-sm font-bold ltr-num">{money(returnedValue)}</p>
                  </div>
                  <div className="rounded-lg bg-blue-50 px-2 py-1.5 dark:bg-blue-950/20">
                    <p className="text-[10px] text-muted-foreground">
                      {t("القطع الجديدة", "New pieces")} <span className="ltr-num">({piecesCount})</span>
                    </p>
                    <p className="text-sm font-bold ltr-num" data-testid="text-swap-new-value">{money(newValue)}</p>
                  </div>
                </div>
              ) : null}
              <div className="flex items-stretch justify-between gap-3">
                <div
                  className={`flex-1 rounded-xl border-2 px-3 py-2 ${
                    diff > 0.005
                      ? "border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                      : diff < -0.005
                        ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                        : "border-border bg-muted/40 text-muted-foreground"
                  }`}
                  data-testid="text-swap-diff"
                >
                  {Math.abs(diff) > 0.005 ? (
                    <>
                      <p className="text-[11px] font-semibold">
                        {diff > 0
                          ? t("المطلوب من الزبونة", "Amount due from the customer")
                          : t("بترجع للزبونة", "Back to the customer")}
                      </p>
                      <p className="text-xl font-extrabold leading-tight ltr-num">{money(Math.abs(diff))}</p>
                    </>
                  ) : (
                    <p className="py-1.5 text-sm font-semibold">{t("لا يوجد فرق في السعر", "No price difference")}</p>
                  )}
                </div>
                <div className="text-end">
                  <p className="text-[10px] text-muted-foreground">{t("إجمالي الفاتورة بعد التبديل", "Invoice total after the swap")}</p>
                  <p className="text-base font-bold ltr-num" data-testid="text-swap-new-total">
                    {Math.abs(diff) > 0.005 && (
                      <span className="me-1.5 text-xs font-medium text-muted-foreground line-through">{money(oldTotal)}</span>
                    )}
                    {money(newTotal)}
                  </p>
                </div>
              </div>
              {diff < -0.005 && !delivery && <BackBy order={order} cash={cashBack} ar={ar} onChange={setCashBack} />}
            </div>
          )}
          <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-11 flex-1 rounded-lg border border-border text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50"
            data-testid="button-swap-cancel"
          >
            {t("إلغاء", "Cancel")}
          </button>
          <button
            type="button"
            onClick={() => { if (diff > 0.005 && !delivery) setPaying(true); else void swap(); }}
            disabled={!ready || saving}
            className="flex h-11 flex-[2] items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-45"
            data-testid="button-swap-confirm"
          >
            {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {ready && diff > 0.005 && !delivery
              ? <span>{t("ادفع الفرق", "Collect")} <span className="ltr-num">{money(diff)}</span></span>
              : ready
              ? piecesCount > 1
                ? t(`تأكيد التبديل (${pieceCount(piecesCount, true)})`, `Confirm swap (${pieceCount(piecesCount, false)})`)
                : t("تأكيد التبديل", "Confirm swap")
              : many
              ? waiting > 0
                ? t(`ضايل ${pieceCount(waiting, true)} بدون بديل`, `${pieceCount(waiting, false)} still to choose for`)
                : t("اختار قطعة جديدة وحدة عالأقل", "Choose at least one new piece")
              : picking
                ? t("اختر الموديل البديل", "Choose the replacement model")
                : needsColor && !color
                  ? t("اختر اللون", "Choose a colour")
                  : needsSize && !size
                    ? t("اختر المقاس", "Choose a size")
                    : t("اختر القطعة البديلة", "Choose the replacement")}
          </button>
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
