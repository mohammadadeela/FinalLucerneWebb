import { useState, useRef, useEffect, useCallback, useMemo, memo } from "react";
import { smartSearch } from "@/lib/adminSearch";
import JsBarcode from "jsbarcode";
import { format, startOfMonth, endOfMonth, parse, isValid, subDays } from "date-fns";
import { ar as arLocale, enUS } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useLanguage, tx, pName } from "@/i18n";
import { itemName } from "@/lib/productNames";
import { useOutsidePress } from "@/hooks/use-outside-press";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useProducts } from "@/hooks/use-products";
import { useAuth } from "@/hooks/use-auth";
import { PosProductCost } from "@/components/admin/PosProductCost";
import { PosProductSales } from "@/components/admin/PosProductSales";
import {
  Barcode,
  Search,
  Plus,
  Minus,
  Pencil,
  Printer,
  X,
  Receipt,
  Truck,
  Banknote,
  CreditCard,
  Tag,
  BarChart3,
  ShoppingCart,
  Package,
  RefreshCw,
  Percent,
  Hash,
  Check,
  Eye,
  Clock,
  CalendarDays,
  Calendar as CalendarIcon,
  Undo2,
  PauseCircle,
  Download,
  FileSpreadsheet,
  Split,
  Filter,
  AlertTriangle,
  ArrowLeftRight,
  ShieldAlert,
  Ban,
  Monitor,
  Maximize2,
  Minimize2,
  Trash2,
  Keyboard,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Menu,
  Delete,
  Footprints,
  Layers,
  Loader2,
  TrendingUp,
  HandCoins,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import ExcelJS from "exceljs";
import type { Product, Category, ColorVariant, Subcategory } from "@shared/schema";
import { optimizeCloudinaryUrl, sortSizes } from "@/lib/utils";
import { RECEIPT_INSTAGRAM_NAME, RECEIPT_INSTAGRAM_QR_SVG, RECEIPT_SITE_HOST, RECEIPT_SITE_QR_SVG } from "@/lib/receipt-qr";
import { dayIsEmpty, daySummary, daySummaryPapers } from "@/lib/daySummary";
import { checkConnectionNow, ensureOnline, isNetworkError, isTimeoutError, timeoutSignal } from "@/lib/connection";
import { applyPendingToProducts, enqueueSale, loadProductsSnapshot, newClientRef, saveProductsSnapshot, useOfflineQueue } from "@/lib/offline-pos";
import ConnectionBanner from "@/components/ConnectionBanner";
import { lostPieces } from "@/hooks/use-orders";
import OfflineSyncPanel from "@/components/pos/OfflineSyncPanel";
import { CashWithdrawals, allTaken, useWithdrawals } from "@/components/pos/CashWithdrawals";
import { WithdrawalsReport, withdrawnSum } from "@/components/pos/WithdrawalsReport";
import InvoiceSwapDialog from "@/components/pos/InvoiceSwapDialog";
import { InvoiceEditDialog, InvoiceEditsNote } from "@/components/pos/InvoiceEdit";
import { getPosSizeHints } from "@/components/pos/pieces";
import { setNativeInputValue, useScanned } from "@/lib/scanner";
import { bestSellersFirst, useSoldAtTill } from "@/lib/soldAtTill";
import { SwapTick, SwapTickAll, SwapTicked } from "@/components/pos/SwapTicks";
import { DeliveryPickList, PieceReturnDialog, PieceReturnNote } from "@/components/pos/PieceReturn";
import { LucerneLockup } from "@/components/ui/BrandButterfly";
import { HeldInvoices, type HeldInvoice } from "@/components/pos/HeldInvoices";
import { MoneyDone, type Done } from "@/components/pos/MoneyDone";
import { pieceColour } from "@/lib/colorFamilies";
import { counted, pieceCount } from "@/lib/counted";
import { isMobileOS, isPhone } from "@/lib/device";
import { typedAmount } from "@/lib/typedAmount";
import { findByBarcode } from "@/lib/findByBarcode";
import { ScanButton } from "@/components/pos/BarcodeCamera";
import { normalizeArabicDigits } from "@/lib/digits";
import { hasExchangeInvoice, invoiceEdits, invoiceLines, invoiceRevision, standingReturns } from "@shared/posReturn";
import { canEditInvoice } from "@shared/posEdit";
import { swapsTogether } from "@shared/posSwap";
import {
  invoiceDiscount as getPosOrderDiscount, invoiceSubtotal as getPosOrderStoredSubtotal, invoiceTotal as getPosOrderTotal,
  isDeliverySale, isExchangeInvoice, isPosCancelled, posSale, type PosSale,
} from "@shared/posMath";
import { isProductNumber, productNumberFirst, typedProductNumber } from "@/lib/productNumber";
import { registerPosServiceWorker } from "@/lib/pos-sw";
import { describePrintFailure } from "@/lib/print-errors";
import { useSiteSettings, getShippingZones } from "@/hooks/use-site-settings";
import { withSign } from "@/lib/withSign";

/* ── POS product image with blur-up placeholder (same pattern as home page) */
/* A button of the till's header. `stays`: a switch, so the phone's sheet stays open when it is pressed. */
type PosTool = {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  look: keyof typeof POS_TOOL_LOOK;
  testId: string;
  title?: string;
  stays?: boolean;
};
const POS_TOOL_LOOK = {
  on: "bg-foreground text-background border-foreground shadow-sm",
  plain: "border-border bg-card text-foreground/75 hover:bg-muted",
  orange: "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 dark:bg-orange-950/20 dark:border-orange-800 dark:hover:bg-orange-950/40",
  green: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/20 dark:border-emerald-800 dark:hover:bg-emerald-950/40",
  rose: "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/20 dark:border-rose-800 dark:hover:bg-rose-950/40",
  blue: "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/20 dark:border-blue-800 dark:hover:bg-blue-950/40",
  purple: "border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 dark:bg-purple-950/20 dark:border-purple-800 dark:hover:bg-purple-950/40",
  purpleOn: "border-purple-400 bg-purple-100 text-purple-800 animate-pulse dark:bg-purple-950/50 dark:border-purple-600",
};

const PosProductImage = memo(function PosProductImage({
  src,
  alt,
  isSoldOut,
  priority,
}: {
  src: string;
  alt: string;
  isSoldOut: boolean;
  priority: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const optimized = optimizeCloudinaryUrl(src, 400) || src;

  return (
    <div className="relative w-full h-full">
      {/* Lightweight CSS shimmer placeholder — no extra image download.
          (Previously each card fetched its own tiny blurred image, which added
          one network request per product and slowed the POS grid.) Hidden once
          the real image is ready or has failed. */}
      {!failed && (
        <div
          className={`absolute inset-0 bg-muted pointer-events-none transition-opacity duration-300 ${ready ? "opacity-0" : "opacity-100"}`}
        />
      )}
      {/* Full optimized image — fades in once loaded (instant if preloaded) */}
      <img
        src={optimized}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "low"}
        decoding="async"
        className={`w-full h-full object-cover transition-opacity duration-500 ${isSoldOut ? "grayscale" : ""} ${ready ? "opacity-100" : "opacity-0"}`}
        onLoad={() => setReady(true)}
        onError={(e) => {
          // The real photo is missing or failed to load. Swap to a clean
          // placeholder and hide the shimmer so the card never sits blank.
          const img = e.currentTarget;
          if (img.src.indexOf("/placeholder-product.svg") === -1) {
            img.src = "/placeholder-product.svg";
          }
          setFailed(true);
          setReady(true);
        }}
      />
    </div>
  );
});

/* One product card on the POS grid. Memoized: the POS page redraws on every key, click and cart change,
   and without this every card (hundreds of them) was drawn again each time. Now a card is drawn again only
   when its own product, its number left or the language changes. */
const POS_CARD_OFFSCREEN_STYLE: React.CSSProperties = {
  // Cards scrolled out of view skip layout and painting until they come back into view.
  contentVisibility: "auto",
  containIntrinsicSize: "auto 360px",
};
const PosProductCard = memo(function PosProductCard({
  product,
  cartAvail,
  ar,
  priority,
  onOpen,
  onBarcode,
}: {
  product: Product;
  cartAvail: number;
  ar: boolean;
  priority: boolean;
  onOpen: (product: Product) => void;
  onBarcode: (product: Product, e: React.MouseEvent) => void;
}) {
  const price = product.discountPrice
    ? parseFloat(product.discountPrice as string)
    : parseFloat(product.price as string);
  const hasDiscount = !!product.discountPrice;
  const isSoldOut = cartAvail <= 0;
  const lowStock = !isSoldOut && cartAvail <= 3;
  return (
    <div
      className={`rounded-xl overflow-hidden border transition-all text-start group bg-card shadow-sm ${isSoldOut ? "border-border opacity-50" : "border-border hover:border-foreground/40 hover:shadow-md hover:-translate-y-0.5"}`}
      data-testid={`button-product-${product.id}`}
      style={POS_CARD_OFFSCREEN_STYLE}
    >
      {/* Clickable image + info area */}
      <button
        onClick={() => !isSoldOut && onOpen(product)}
        disabled={isSoldOut}
        className={`w-full text-start focus:outline-none focus:ring-2 focus:ring-foreground/40 ${isSoldOut ? "cursor-not-allowed" : ""}`}
      >
        <div className="aspect-square overflow-hidden bg-muted relative md:aspect-[3/4]">
          {product.mainImage ? (
            <PosProductImage
              src={product.mainImage}
              alt={pName(product)}
              isSoldOut={isSoldOut}
              priority={priority}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Package className="w-8 h-8 opacity-20" />
            </div>
          )}
          {hasDiscount && !isSoldOut && (
            <div className="absolute top-2 start-2 bg-red-500 text-white text-[9px] font-bold px-2 py-0.5 rounded-full shadow">
              SALE
            </div>
          )}
          {isSoldOut && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-[1px]">
              <span className="bg-background/95 text-foreground text-[10px] font-bold px-3 py-1.5 rounded-full shadow">
                {ar ? "نفد المخزون" : "Sold Out"}
              </span>
            </div>
          )}
          {lowStock && (
            <div className="absolute bottom-2 start-2 flex items-center gap-1 bg-orange-500 text-white text-[9px] font-bold px-2 py-0.5 rounded-full shadow">
              <AlertTriangle className="w-2.5 h-2.5" />
              {cartAvail}
            </div>
          )}
        </div>
        <div className="p-2 md:p-2.5 md:pb-1.5">
          <p className="mb-1 line-clamp-2 min-h-[2.5em] text-[11.5px] font-semibold leading-tight md:mb-1.5 md:min-h-0 md:text-xs">
            {ar
              ? (product as any).nameAr || product.name
              : pName(product)}
          </p>
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span
              className={`text-sm font-bold ltr-num ${hasDiscount && !isSoldOut ? "text-red-600" : "text-foreground"}`}
            >
              ₪{price.toFixed(2)}
            </span>
            {hasDiscount && !isSoldOut && (
              <span className="text-[10px] line-through text-muted-foreground ltr-num">
                ₪{parseFloat(product.price as string).toFixed(2)}
              </span>
            )}
          </div>
          <div
            className={`mt-1 hidden items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full md:inline-flex ${
              isSoldOut
                ? "bg-red-50 text-red-500 dark:bg-red-950/30"
                : lowStock
                  ? "bg-orange-50 text-orange-500 dark:bg-orange-950/30"
                  : "bg-muted text-muted-foreground"
            }`}
          >
            {isSoldOut
              ? ar ? "نفد المخزون" : "Out of stock"
              : ar ? `متاح: ${cartAvail}` : `${cartAvail} left`}
          </div>
        </div>
      </button>
      {/* Barcode print button (label printers are at the till, not on a phone) */}
      <div className="hidden px-2.5 pb-2 md:block">
        <button
          onClick={(e) => onBarcode(product, e)}
          className="w-full flex items-center justify-center gap-1 py-1 rounded-lg border border-border text-[10px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted hover:border-foreground/30 transition-colors"
          title={ar ? "طباعة الباركود" : "Print barcode"}
        >
          <Barcode className="w-3 h-3" />
          {ar ? "باركود" : "Barcode"}
        </button>
      </div>
    </div>
  );
});

type ExchangeDisplayItem = {
  productId: number;
  name: string;
  quantity: number;
  size?: string;
  color?: string;
  image: string;
};

function ExchangeHistoryProductCard({
  item,
  tone,
  ar,
}: {
  item: ExchangeDisplayItem;
  tone: "returned" | "new";
  ar: boolean;
}) {
  const isReturned = tone === "returned";
  return (
    <div className={`flex items-center gap-1.5 rounded-lg border p-1.5 min-w-0 ${
      isReturned
        ? "border-amber-200 bg-amber-50/70 dark:bg-amber-950/15"
        : "border-blue-200 bg-blue-50/70 dark:bg-blue-950/15"
    }`}>
      <div className="w-9 h-10 rounded-md overflow-hidden border border-border bg-background shrink-0">
        {item.image ? (
          <img
            src={optimizeCloudinaryUrl(item.image, 120) || item.image}
            alt={itemName(item.name, item.productId)}
            className="w-full h-full object-cover"
            loading="lazy"
            onError={(event) => {
              event.currentTarget.src = "/placeholder-product.svg";
            }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground/40">
            <Package className="w-4 h-4" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[10px] font-bold leading-tight">
          {itemName(item.name, item.productId) || (ar ? `منتج #${item.productId}` : `Product #${item.productId}`)}
        </p>
        {(item.size || item.color) && (
          <p className="mt-0.5 truncate text-[8px] text-muted-foreground">
            {[item.size, pieceColour(item.color, ar)].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-black ltr-num ${
        isReturned
          ? "bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-100"
          : "bg-blue-200 text-blue-900 dark:bg-blue-900 dark:text-blue-100"
      }`}>
        × {item.quantity}
      </span>
    </div>
  );
}

/* ── Interfaces ────────────────────────────────────────────────────────── */
interface PosCartItem {
  product: Product;
  quantity: number;
  size?: string;
  color?: string;
  unitPrice: number;
  // True when this size was picked from the POS "not in inventory yet"
  // hint instead of the product's real tracked sizes — lets the cart row
  // and the checkout payload flag it so the server creates the size and
  // nets its stock to 0 instead of rejecting the sale for insufficient stock.
  isNewSize?: boolean;
}

interface HeldCart {
  id: number;
  cart: PosCartItem[];
  total: number;
  discountType: "percent" | "fixed";
  discountValue: string;
  note: string;
  isDelivery?: boolean;
  deliveryRegion?: string;
  deliveryCity?: string;
  deliveryCustomer?: string;
  time: Date;
}
interface CompletedOrder {
  isDelivery?: boolean;
id: number;
/** Temporary invoice number (OFF-…) while the sale is only saved on this device. */
offlineNumber?: string;
  items: PosCartItem[];
  subtotal: number;
  discountAmount: number;
  total: number;
  date: Date;
  cashReceived: number;
  cardReceived: number;
  change: number;
  paymentMethod: "cash" | "card" | "split";
  note: string;
  sellerName?: string;
}

/* ── Helpers ───────────────────────────────────────────────────────────── */
// Who rang up a stored POS order, employee or admin (snake/camel case both accepted
// since reports read raw rows from the API).
function getPosOrderSellerName(order: any): string {
  return String(order?.seller_name ?? order?.sellerName ?? "").trim();
}

/* ── Helpers ───────────────────────────────────────────────────────────── */
function getProductImage(product: Product, color?: string): string {
  const cv = (product.colorVariants as ColorVariant[] | undefined) || [];
  if (cv.length > 0 && color) {
    const v = cv.find((c) => c.name === color);
    if (v?.mainImage) return v.mainImage;
  }
  return product.mainImage || "";
}

// Safety ceiling on how many units a cashier can sell of a size that was
// never actually counted into inventory — keeps a fat-fingered quantity
// from silently creating an implausible "sold" count.
const POS_NEW_SIZE_MAX_QTY = 10;

function escHtml(s: string | number | null | undefined): string {
  if (s === null || s === undefined) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Renders a barcode straight to a detached SVG element via the JsBarcode
// library already bundled with the app, then returns its markup as a
// string. Because this runs synchronously in the cashier's own browser
// (not inside the print window), it never depends on network access or a
// CDN script finishing in time — important for the Electron silent-print
// path, which can't wait around for an external script tag to load.
function renderBarcodeSvg(
  value: string,
  opts: { height?: number; width?: number; fontSize?: number; textMargin?: number } = {},
): string {
  try {
    const svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    JsBarcode(svgEl, value, {
      format: "CODE128",
      width: opts.width ?? 1.8,
      height: opts.height ?? 42,
      displayValue: true,
      fontSize: opts.fontSize ?? 12,
      fontOptions: "bold",
      textMargin: opts.textMargin ?? 4,
      margin: 2,
      background: "#ffffff",
      lineColor: "#000000",
    });
    return svgEl.outerHTML;
  } catch {
    return `<div style="font-size:16px;font-weight:800;letter-spacing:3px;">${escHtml(value)}</div>`;
  }
}

/** The second invoice of an exchange made the old way (its note says so). */
const isExchangeOrder = (note: string | null | undefined): boolean => isExchangeInvoice({ note });

type ParsedExchangeNoteItem = {
  name: string;
  productId?: number;
  quantity: number;
  size?: string;
  color?: string;
  lineTotal?: number;
};

type ParsedExchangeNote = {
  originalInvoiceId?: number;
  returnedItems: ParsedExchangeNoteItem[];
  replacementItems: ParsedExchangeNoteItem[];
  returnCredit?: number;
  replacementTotal?: number;
  priceDifference?: number;
  priceDifferenceDirection: "customer_pays" | "refund" | "none";
};

function parseExchangeMoneyValue(note: string, labelPattern: RegExp): number | undefined {
  const match = note.match(labelPattern);
  const value = match?.[1] ? Number(String(match[1]).replace(/,/g, "")) : NaN;
  return Number.isFinite(value) ? value : undefined;
}

function parseExchangeNoteItemLine(line: string): ParsedExchangeNoteItem | null {
  const lineMatch = line.match(
    /^\s*[•\-]\s*(.*?)\s+(?:×|x)\s+(\d+)\s+(?:—|-)\s*₪?\s*([\d.,]+)/i,
  );
  if (!lineMatch) return null;

  let descriptor = String(lineMatch[1] || "").trim();
  const quantity = Math.max(0, Number(lineMatch[2]) || 0);
  const lineTotal = Number(String(lineMatch[3] || "").replace(/,/g, ""));
  if (!descriptor || quantity <= 0) return null;

  const idMatch = descriptor.match(/\[(?:\s*(?:ID|id|Product ID|رقم المنتج)\s*[:#]?\s*(\d+)\s*)\]/i);
  const productId = idMatch?.[1] ? Number(idMatch[1]) : undefined;
  if (idMatch) {
    descriptor = descriptor.replace(idMatch[0], "").trim();
  }

  const descriptorMatch = descriptor.match(/^(.*?)(?:\s+\((.*?)\))?$/);
  const name = String(descriptorMatch?.[1] || descriptor).trim();
  const variantParts = String(descriptorMatch?.[2] || "")
    .split("·")
    .map((part) => part.trim())
    .filter(Boolean);

  return {
    name,
    productId,
    quantity,
    size: variantParts[0] || undefined,
    color: variantParts[1] || undefined,
    lineTotal: Number.isFinite(lineTotal) ? lineTotal : undefined,
  };
}

function parseExchangeInvoiceNote(note: string | null | undefined): ParsedExchangeNote | null {
  if (!isExchangeOrder(note)) return null;
  const safeNote = String(note || "");
  const originalInvoiceId = Number(
    safeNote.match(/(?:الفاتورة الأصلية|Original invoice)\s*:\s*#?(\d+)/i)?.[1] || 0,
  ) || undefined;

  const getSectionItems = (sectionPattern: RegExp): ParsedExchangeNoteItem[] => {
    const sectionText = safeNote.match(sectionPattern)?.[1] || "";
    return sectionText
      .split(/\r?\n/)
      .map((line) => parseExchangeNoteItemLine(line))
      .filter((item): item is ParsedExchangeNoteItem => !!item);
  };

  const returnedItems = getSectionItems(
    /(?:القطع المرتجعة|المرتجع|Returned items|Returned)\s*:\s*\n([\s\S]*?)(?=\n(?:رصيد المرتجع|قيمة المرتجع|Return credit)\s*:|$)/i,
  );
  const replacementItems = getSectionItems(
    /(?:القطع البديلة|البديل|Replacement items|Replacement)\s*:\s*\n([\s\S]*?)(?=\n(?:إجمالي القطع البديلة|إجمالي البديل|Replacement total)\s*:|$)/i,
  );

  const returnCredit = parseExchangeMoneyValue(
    safeNote,
    /(?:رصيد المرتجع|قيمة المرتجع|Return credit)\s*:\s*₪?\s*([\d.,]+)/i,
  );
  const replacementTotal = parseExchangeMoneyValue(
    safeNote,
    /(?:إجمالي القطع البديلة|إجمالي البديل|Replacement total)\s*:\s*₪?\s*([\d.,]+)/i,
  );
  const customerPays = parseExchangeMoneyValue(
    safeNote,
    /(?:فرق السعر \(يدفعه الزبون\)|Price difference \(customer pays\))\s*:\s*₪?\s*([\d.,]+)/i,
  );
  const refundValue = parseExchangeMoneyValue(
    safeNote,
    /(?:فرق السعر \(يُرد للزبون\)|Price difference \(refund to customer\))\s*:\s*₪?\s*([\d.,]+)/i,
  );

  let priceDifferenceDirection: ParsedExchangeNote["priceDifferenceDirection"] = "none";
  let priceDifference: number | undefined;
  if (Number.isFinite(customerPays)) {
    priceDifferenceDirection = "customer_pays";
    priceDifference = customerPays;
  } else if (Number.isFinite(refundValue)) {
    priceDifferenceDirection = "refund";
    priceDifference = refundValue;
  }

  return {
    originalInvoiceId,
    returnedItems,
    replacementItems,
    returnCredit,
    replacementTotal,
    priceDifference,
    priceDifferenceDirection,
  };
}

function getHistoryItemKey(item: any): string {
  return [
    Number(item?.productId ?? item?.product_id ?? 0),
    String(item?.name || "").trim(),
    String(item?.size || ""),
    String(item?.color || ""),
    Math.max(0, Number(item?.quantity) || 0),
  ].join("|");
}

function getHistoryItemsSignature(items: any[]): string {
  return (Array.isArray(items) ? items : [])
    .map((item) => getHistoryItemKey(item))
    .sort()
    .join("||");
}

/* What an invoice is worth comes from shared/posMath.ts, the rules the reports go by too. Every sum on this
   page adds up `kept`: what the till kept of the invoice's money, with the pieces that came back out of it. */
const sales = new WeakMap<object, PosSale>();
function saleOf(order: any): PosSale {
  let sale = sales.get(order);
  if (!sale) sales.set(order, (sale = posSale(order)));
  return sale;
}
/** What was given back for pieces of this invoice (all of it when it came back whole). */
const returnedValue = (order: any): number =>
  standingReturns(order).reduce((s, r) => s + (parseFloat(r.amount) || 0), 0) + saleOf(order).lines.reduce((s, l) => s + l.returned * l.paid, 0);
/** The discount on the pieces that stayed sold. */
const soldDiscount = (order: any): number => Math.max(0, saleOf(order).gross - saleOf(order).net);

function getPosOrderPaymentSplit(order: any): { cash: number; card: number } {
  return { cash: saleOf(order).keptCash, card: saleOf(order).keptCard };
}

// Only invoices that actually include a card payment can be marked as
// "Transferred" in the admin POS report. Cash-only invoices are never
// eligible; split invoices remain eligible when they contain a card amount.
function canMarkPosOrderTransferred(order: any): boolean {
  if (isPosCancelled(order)) return false;
  const method = String(order.payment_method || order.paymentMethod || "cash").toLowerCase();
  if (method === "card") return true;
  if (method !== "split") return false;
  const card = parseFloat(order.card_amount ?? order.cardAmount ?? 0) || 0;
  return card > 0;
}

function getPosOrderScopedRevenue(
  order: any,
  scope: "all" | "shoes" | "other",
  shoeCategoryIds: Set<number>,
  productCategoryById: Map<number, number>,
): number {
  const total = saleOf(order).kept;
  if (scope === "all") return total;
  const items = order.items || [];
  let shoesSub = 0;
  let allSub = 0;
  for (const l of saleOf(order).lines) {
    const line = l.price * l.out;
    allSub += line;
    const catId = productCategoryById.get(l.productId);
    if (catId !== undefined && shoeCategoryIds.has(catId)) shoesSub += line;
  }
  if (allSub <= 0) {
    const isShoe = items.some((it: any) => {
      const catId = productCategoryById.get(it.productId);
      return catId !== undefined && shoeCategoryIds.has(catId);
    });
    if (scope === "shoes") return isShoe ? total : 0;
    return isShoe ? 0 : total;
  }
  const shoesShare = shoesSub / allSub;
  // "other" = all non-shoe categories combined (not just clothes)
  return scope === "shoes" ? total * shoesShare : total * (1 - shoesShare);
}

function isPosShoeLineItem(
  it: any,
  shoeCategoryIds: Set<number>,
  productCategoryById: Map<number, number>,
): boolean {
  const catId = productCategoryById.get(it.productId);
  return catId !== undefined && shoeCategoryIds.has(catId);
}

function orderHasShoeItems(
  order: any,
  shoeCategoryIds: Set<number>,
  productCategoryById: Map<number, number>,
): boolean {
  return (order.items || []).some((it: any) =>
    isPosShoeLineItem(it, shoeCategoryIds, productCategoryById),
  );
}

function orderHasNonShoeItems(
  order: any,
  shoeCategoryIds: Set<number>,
  productCategoryById: Map<number, number>,
): boolean {
  // Any line item that is not in the shoes category — dresses, bags, etc.
  return (order.items || []).some(
    (it: any) => !isPosShoeLineItem(it, shoeCategoryIds, productCategoryById),
  );
}

/** The discount on the pieces that stayed sold, as this column's part of it. */
function getPosOrderScopedDiscount(
  order: any,
  scope: "all" | "shoes" | "other",
  shoeCategoryIds: Set<number>,
  productCategoryById: Map<number, number>,
): number {
  const discount = soldDiscount(order), total = saleOf(order).kept;
  if (discount <= 0 || scope === "all") return discount;
  return total > 0 ? discount * (getPosOrderScopedRevenue(order, scope, shoeCategoryIds, productCategoryById) / total) : 0;
}

type PosDateFilterPreset = "today" | "week" | "month" | "all" | "custom";

function orderMatchesPosDateFilter(
  order: any,
  filter: PosDateFilterPreset,
  todayStr: string,
  customRange: { from?: Date; to?: Date },
): boolean {
  const raw = order.created_at || order.createdAt;
  if (!raw) return filter === "all";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return false;
  const ds = format(d, "yyyy-MM-dd");
  const now = new Date();

  if (filter === "today") return ds === todayStr;
  if (filter === "week") return now.getTime() - d.getTime() < 7 * 86400000;
  if (filter === "month") {
    return (
      d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
    );
  }
  if (filter === "custom") {
    if (!customRange.from) return false;
    const from = format(customRange.from, "yyyy-MM-dd");
    const to = format(customRange.to ?? customRange.from, "yyyy-MM-dd");
    return ds >= from && ds <= to;
  }
  return true;
}

function formatPosCustomRangeLabel(
  range: { from?: Date; to?: Date },
  locale: typeof arLocale | typeof enUS,
): string {
  if (!range.from) return "";
  const from = range.from;
  const to = range.to ?? range.from;
  if (format(from, "yyyy-MM-dd") === format(to, "yyyy-MM-dd")) {
    return format(from, "d MMM yyyy", { locale });
  }
  const isWholeMonth =
    format(from, "d") === "1" &&
    format(from, "yyyy-MM") === format(to, "yyyy-MM") &&
    format(to, "d") === format(endOfMonth(from), "d");
  if (isWholeMonth) return format(from, "MMMM yyyy", { locale });
  return `${format(from, "d MMM yyyy", { locale })} – ${format(to, "d MMM yyyy", { locale })}`;
}

let heldIdCounter = 1;

/** A list that opens on the last piece of the invoice is scrolled to, so all of it can be pressed. */
const showWhole = (list: HTMLElement | null) => list?.scrollIntoView({ block: "nearest" });

/* ═══════════════════════════════════════════════════════════════════════ */
/* ── Add-to-cart sound (generated tone, no audio file needed) ─────────── */
// One shared context for the whole session — creating a brand-new
// AudioContext on every single add-to-cart click (and relying on cleanup
// to close it) is unreliable over a full shift of hundreds of scans;
// Chromium/Electron caps how many can exist at once, and any missed
// cleanup leaks one permanently. A single reused context has no such limit.
let sharedAudioCtx: AudioContext | null = null;
function getSharedAudioCtx(): AudioContext | null {
  try {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return null;
      sharedAudioCtx = new Ctx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}
function playAddToCartSound() {
  try {
    const ctx = getSharedAudioCtx();
    if (!ctx) return;
    // Browsers suspend audio contexts until a user gesture; a click that
    // adds to cart IS that gesture, so resume defensively every time.
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.09);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.2, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
    // Nodes disconnect/GC themselves after stop() — no per-call teardown needed.
  } catch {
    // Ignore audio failures (e.g. autoplay restrictions) — never block the cart action.
  }
}

/** Money, a phone number, an invoice's number: no letters go in these. */
const takesNumbers = (el: HTMLInputElement | HTMLTextAreaElement) => ["number", "tel"].includes(el.type) || ["decimal", "numeric", "tel"].includes(el.inputMode);

const OSK_NUMBER_ROW = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
const OSK_ROWS_EN = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
];
const OSK_ROWS_AR = [
  ["ض", "ص", "ث", "ق", "ف", "غ", "ع", "ه", "خ", "ح", "ج"],
  ["ش", "س", "ي", "ب", "ل", "ا", "ت", "ن", "م", "ك", "ة"],
  ["ء", "ظ", "ط", "ذ", "د", "ز", "ر", "و", "ى"],
];

function OnScreenKeyboard({
  targetEl,
  ar,
  onClose,
  containerRef,
}: {
  targetEl: HTMLInputElement | HTMLTextAreaElement;
  ar: boolean;
  onClose: () => void;
  containerRef: React.RefObject<HTMLDivElement>;
}) {
  const [layout, setLayout] = useState<"en" | "ar">(ar ? "ar" : "en");
  const [shift, setShift] = useState(false);

  const typeText = (text: string) => {
    const el = targetEl;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + text + el.value.slice(end);
    setNativeInputValue(el, next);
    const pos = start + text.length;
    requestAnimationFrame(() => {
      try {
        el.setSelectionRange(pos, pos);
      } catch {}
    });
    if (shift) setShift(false);
  };

  const backspace = () => {
    const el = targetEl;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    let next: string;
    let pos: number;
    if (start !== end) {
      next = el.value.slice(0, start) + el.value.slice(end);
      pos = start;
    } else if (start > 0) {
      next = el.value.slice(0, start - 1) + el.value.slice(start);
      pos = start - 1;
    } else {
      return;
    }
    setNativeInputValue(el, next);
    requestAnimationFrame(() => {
      try {
        el.setSelectionRange(pos, pos);
      } catch {}
    });
  };

  const pressEnter = () => {
    const el = targetEl;
    // Real KeyboardEvent so every existing onKeyDown={...Enter...} handler
    // (exchange search, etc.) fires exactly as if a physical Enter key had
    // been pressed.
    el.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }),
    );
    el.dispatchEvent(
      new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }),
    );
    // Less than the total was entered: the keyboard stays, to put it right.
    if (el.getAttribute("aria-invalid") === "true") return;
    if (el.tagName === "TEXTAREA") {
      typeText("\n");
    } else {
      // Enter means "done" for a single-line field — close the keyboard
      // instead of leaving it sitting open over the screen.
      onClose();
    }
  };

  const rows = layout === "ar" ? OSK_ROWS_AR : OSK_ROWS_EN;
  const keyBtn =
    "h-12 min-w-0 flex-1 rounded-lg bg-white/70 dark:bg-neutral-700/60 backdrop-blur-sm border border-white/60 dark:border-white/10 shadow-sm text-base font-medium active:bg-white/90 dark:active:bg-neutral-700/90 flex items-center justify-center select-none";

  // Prevent every tap on the keyboard from stealing focus away from the
  // field being typed into — this is what keeps the cursor/selection alive.
  const holdFocus = (e: React.MouseEvent | React.TouchEvent) => e.preventDefault();

  // A field that takes nothing but numbers gets a number pad, beside the invoice when it is one of its fields.
  if (takesNumbers(targetEl)) {
    const point = targetEl.type === "number" || targetEl.inputMode === "decimal";
    const key = "flex h-[3.75rem] items-center justify-center rounded-xl bg-background text-2xl font-bold shadow-[0_1px_2px_rgba(0,0,0,0.12)] select-none transition-[transform,background-color] duration-75 active:scale-95 active:bg-foreground active:text-background";
    const press = { type: "button" as const, tabIndex: -1, onMouseDown: holdFocus };
    const digit = (text: string) => <button key={text} {...press} onClick={() => typeText(text)} className={key} data-testid={`button-pad-${text === "." ? "point" : text}`}>{text}</button>;
    return (
      <div className={`fixed inset-x-0 bottom-3 z-[200] flex justify-center px-3 pointer-events-none sm:bottom-6 ${targetEl.closest('[data-testid="pos-cart-panel"]') ? "md:justify-end md:pe-[22.5rem] xl:pe-[27.5rem]" : targetEl.closest('[data-pad="end"]') ? "md:justify-end md:pe-[max(1.5rem,calc((100vw-55rem)/2))]" : targetEl.closest('[data-pad="start"]') ? "md:justify-start md:ps-[max(1.5rem,calc((100vw-55rem)/2))]" : ""}`}>
        <div ref={containerRef} data-osk onMouseDown={holdFocus} dir="ltr" className="pointer-events-auto w-full max-w-[21rem] rounded-3xl border border-border bg-muted p-2.5 shadow-[0_18px_50px_rgba(0,0,0,0.3)]" data-testid="onscreen-keyboard" data-kind="numbers">
          <div className="mb-1.5 flex justify-end">
            <button {...press} onClick={onClose} dir={ar ? "rtl" : "ltr"} className="flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground active:bg-background" data-testid="button-osk-close"><ChevronDown className="h-4 w-4" />{ar ? "إخفاء" : "Hide"}</button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {["1", "2", "3"].map(digit)}
            <button {...press} onClick={backspace} className={key} aria-label={ar ? "حذف رقم" : "Delete"} data-testid="button-osk-backspace"><Delete className="h-6 w-6" /></button>
            {["4", "5", "6"].map(digit)}
            <button {...press} onClick={() => setNativeInputValue(targetEl, "")} className={`${key} !text-base`} data-testid="button-pad-clear">{ar ? "مسح" : "Clear"}</button>
            {["7", "8", "9"].map(digit)}
            <button {...press} onClick={pressEnter} className={`${key} row-span-2 !h-auto !bg-foreground !text-lg !text-background active:opacity-80`} data-testid="button-osk-enter">{ar ? "إدخال" : "Enter"}</button>
            {digit("00")}
            {digit("0")}
            {point ? digit(".") : <span />}
          </div>
        </div>
      </div>
    );
  }

  return (
    // Outer layer only centers/positions the panel — it doesn't intercept
    // clicks itself, so tapping the cart/products peeking out around the
    // floating keyboard still works normally. For a field of the invoice (discount, cash received)
    // it stands over the products, so the field, the total and the pay buttons stay in sight.
    <div
      className={`fixed inset-x-0 bottom-3 z-[200] flex justify-center px-2 pointer-events-none sm:bottom-6 ${
        targetEl.closest('[data-testid="pos-cart-panel"]') ? "md:pe-[22rem] xl:pe-[27rem]" : ""
      }`}
    >
      <div
        ref={containerRef}
        data-osk
        onMouseDown={holdFocus}
        data-testid="onscreen-keyboard"
        className="pointer-events-auto w-full max-w-xl rounded-2xl border border-white/40 dark:border-white/10 bg-white/25 dark:bg-neutral-900/35 backdrop-blur-xl shadow-[0_8px_32px_rgba(0,0,0,0.25)] px-2.5 pt-2 pb-2.5"
      >
        <div className="flex items-center justify-between mb-1 px-1">
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={holdFocus}
            onClick={() => setLayout((l) => (l === "ar" ? "en" : "ar"))}
            className="text-xs font-semibold px-2.5 py-1 rounded-md bg-white/70 dark:bg-neutral-700/60 backdrop-blur-sm border border-white/60 dark:border-white/10"
            data-testid="button-osk-lang"
          >
            {layout === "ar" ? "EN" : "ع"}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={holdFocus}
            onClick={onClose}
            className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-md bg-white/70 dark:bg-neutral-700/60 backdrop-blur-sm border border-white/60 dark:border-white/10 text-muted-foreground"
            data-testid="button-osk-close"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            {ar ? "إخفاء" : "Hide"}
          </button>
        </div>

        {/* Numbers always stay Western digits (1 2 3…), never Arabic-Indic,
            regardless of which letter layout is active. */}
        <div className="flex gap-1 mb-1 justify-center" dir="ltr">
          {OSK_NUMBER_ROW.map((k) => (
            <button
              key={k}
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={() => typeText(k)}
              className={keyBtn}
            >
              {k}
            </button>
          ))}
        </div>

        <div dir="ltr">
          {rows.map((row, ri) => (
            <div key={ri} className="flex gap-1 mb-1 justify-center">
              {row.map((k) => {
                const label = layout === "en" && shift ? k.toUpperCase() : k;
                return (
                  <button
                    key={k}
                    type="button"
                    tabIndex={-1}
                    onMouseDown={holdFocus}
                    onClick={() => typeText(label)}
                    className={keyBtn}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}

          <div className="flex gap-1 mb-1 justify-center">
            {[".", ",", "-", "@"].map((sym) => (
              <button
                key={sym}
                type="button"
                tabIndex={-1}
                onMouseDown={holdFocus}
                onClick={() => typeText(sym)}
                className={keyBtn}
              >
                {sym}
              </button>
            ))}
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={backspace}
              className={keyBtn}
              data-testid="button-osk-backspace"
            >
              <Delete className="w-4 h-4" />
            </button>
          </div>

          <div className="flex gap-1">
            {layout === "en" && (
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={holdFocus}
                onClick={() => setShift((s) => !s)}
                className={`${keyBtn} !flex-[1.4] ${shift ? "!bg-foreground/90 !text-background" : ""}`}
                data-testid="button-osk-shift"
              >
                ⇧
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={() => typeText("/")}
              className={`${keyBtn} !flex-[1.4]`}
              data-testid="button-osk-slash"
            >
              /
            </button>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={() => typeText(" ")}
              className={`${keyBtn} !flex-[4]`}
              data-testid="button-osk-space"
            >
              {ar ? "مسافة" : "space"}
            </button>
            {/* Bigger, taller, solid Enter key — the primary "done" action,
                so it should stand out clearly from the rest of the keys. */}
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={holdFocus}
              onClick={pressEnter}
              className="!h-14 flex-[2.4] rounded-lg bg-foreground text-background text-base font-bold shadow-md active:opacity-80 flex items-center justify-center select-none"
              data-testid="button-osk-enter"
            >
              {ar ? "إدخال" : "Enter"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PosReportDateFilterProps {
  ar: boolean;
  /** Of its buttons, where a page has more than one. */
  testId?: string;
  dateFilter: PosDateFilterPreset;
  customDateRange: { from?: Date; to?: Date };
  onApply: (
    filter: PosDateFilterPreset,
    range?: { from?: Date; to?: Date },
  ) => void;
}

function PosReportDateFilter({
  ar,
  testId = "button-date-filter",
  dateFilter,
  customDateRange,
  onApply,
}: PosReportDateFilterProps) {
  const locale = ar ? arLocale : enUS;
  const [open, setOpen] = useState(false);
  const [pendingRange, setPendingRange] = useState<DateRange | undefined>();
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");

  useEffect(() => {
    if (!open) return;
    const from = customDateRange.from;
    const to = customDateRange.to ?? customDateRange.from;
    setPendingRange(from ? { from, to } : undefined);
    setFromInput(from ? format(from, "yyyy-MM-dd") : "");
    setToInput(to ? format(to, "yyyy-MM-dd") : "");
    setCalendarMonth(from ?? new Date());
  }, [open, customDateRange]);

  const applyMonth = (monthDate: Date) => {
    onApply("custom", {
      from: startOfMonth(monthDate),
      to: endOfMonth(monthDate),
    });
    setOpen(false);
  };

  const syncInputsFromRange = (range?: DateRange) => {
    setPendingRange(range);
    if (range?.from) setFromInput(format(range.from, "yyyy-MM-dd"));
    else setFromInput("");
    if (range?.to) setToInput(format(range.to, "yyyy-MM-dd"));
    else if (range?.from) setToInput(format(range.from, "yyyy-MM-dd"));
    else setToInput("");
  };

  const applyManualRange = () => {
    const parsedFrom = fromInput
      ? parse(fromInput, "yyyy-MM-dd", new Date())
      : undefined;
    const parsedTo = toInput
      ? parse(toInput, "yyyy-MM-dd", new Date())
      : parsedFrom;
    if (!parsedFrom || !isValid(parsedFrom)) return;
    const to = parsedTo && isValid(parsedTo) ? parsedTo : parsedFrom;
    const from = parsedFrom <= to ? parsedFrom : to;
    const end = parsedFrom <= to ? to : parsedFrom;
    onApply("custom", { from, to: end });
    setOpen(false);
  };

  const customLabel =
    dateFilter === "custom"
      ? formatPosCustomRangeLabel(customDateRange, locale)
      : "";

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {(["today", "week", "month", "all"] as const).map((preset) => (
        <button
          key={preset}
          type="button"
          onClick={() => onApply(preset)}
          className={`h-9 px-3 text-xs rounded-full border transition-colors sm:h-8 ${dateFilter === preset ? "bg-foreground text-background border-foreground" : "border-border hover:bg-muted"}`}
          data-testid={`${testId}-${preset}`}
        >
          {preset === "today"
            ? ar
              ? "اليوم"
              : "Today"
            : preset === "week"
              ? ar
                ? "أسبوع"
                : "Week"
              : preset === "month"
                ? ar
                  ? "شهر"
                  : "Month"
                : ar
                  ? "الكل"
                  : "All"}
        </button>
      ))}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`flex h-9 items-center gap-1 px-3 text-xs rounded-full border transition-colors sm:h-8 ${dateFilter === "custom" ? "bg-foreground text-background border-foreground" : "border-border hover:bg-muted"}`}
            data-testid={`${testId}-custom`}
          >
            <CalendarIcon className="w-2.5 h-2.5" />
            {dateFilter === "custom" && customLabel
              ? customLabel
              : ar
                ? "تاريخ"
                : "Date"}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-[min(20rem,calc(100vw-2rem))] p-0 overflow-hidden"
          data-testid="popover-pos-date-filter"
        >
          <div className="p-3 border-b border-border">
            <p className="text-[11px] font-semibold text-muted-foreground mb-2">
              {ar
                ? "اضغط على اسم الشهر لتصفية الشهر بالكامل"
                : "Click the month name to filter the whole month"}
            </p>
            <Calendar
              mode="range"
              selected={pendingRange}
              onSelect={(range) => {
                syncInputsFromRange(range);
                if (range?.from && range?.to) {
                  onApply("custom", { from: range.from, to: range.to });
                  setOpen(false);
                }
              }}
              month={calendarMonth}
              onMonthChange={setCalendarMonth}
              locale={locale}
              numberOfMonths={1}
              className="p-0 pointer-events-auto"
              components={{
                CaptionLabel: ({ displayMonth }) => (
                  <button
                    type="button"
                    onClick={() => applyMonth(displayMonth)}
                    className="text-sm font-semibold hover:underline underline-offset-2"
                    title={
                      ar ? "تصفية الشهر بالكامل" : "Filter the entire month"
                    }
                    data-testid="button-calendar-month-caption"
                  >
                    {format(displayMonth, "MMMM yyyy", { locale })}
                  </button>
                ),
              }}
            />
          </div>

          <div className="p-3 space-y-2">
            <p className="text-[11px] font-semibold text-muted-foreground">
              {ar ? "تاريخ يدوي" : "Manual dates"}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">
                  {ar ? "من" : "From"}
                </span>
                <input
                  type="date"
                  value={fromInput}
                  onChange={(e) => {
                    setFromInput(e.target.value);
                    const parsed = parse(
                      e.target.value,
                      "yyyy-MM-dd",
                      new Date(),
                    );
                    if (isValid(parsed)) {
                      const toParsed = toInput
                        ? parse(toInput, "yyyy-MM-dd", new Date())
                        : parsed;
                      syncInputsFromRange({
                        from: parsed,
                        to: isValid(toParsed) ? toParsed : parsed,
                      });
                    }
                  }}
                  className="w-full h-8 rounded-md border border-border bg-background px-2 text-xs"
                  data-testid="input-pos-date-from"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">
                  {ar ? "إلى" : "To"}
                </span>
                <input
                  type="date"
                  value={toInput}
                  onChange={(e) => {
                    setToInput(e.target.value);
                    const parsedTo = parse(
                      e.target.value,
                      "yyyy-MM-dd",
                      new Date(),
                    );
                    const parsedFrom = fromInput
                      ? parse(fromInput, "yyyy-MM-dd", new Date())
                      : parsedTo;
                    if (isValid(parsedFrom) && isValid(parsedTo)) {
                      syncInputsFromRange({ from: parsedFrom, to: parsedTo });
                    }
                  }}
                  className="w-full h-8 rounded-md border border-border bg-background px-2 text-xs"
                  data-testid="input-pos-date-to"
                />
              </label>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={applyManualRange}
                className="flex-1 h-8 rounded-md bg-foreground text-background text-xs font-semibold hover:bg-foreground/90 transition-colors"
                data-testid="button-apply-pos-date-filter"
              >
                {ar ? "تطبيق" : "Apply"}
              </button>
              <button
                type="button"
                onClick={() => {
                  onApply("all");
                  setOpen(false);
                }}
                className="h-8 px-3 rounded-md border border-border text-xs font-medium hover:bg-muted transition-colors"
                data-testid="button-clear-pos-date-filter"
              >
                {ar ? "مسح" : "Clear"}
              </button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {dateFilter === "custom" && customLabel && (
        <button
          type="button"
          onClick={() => onApply("all")}
          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded-full border border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/30 dark:text-violet-300"
          data-testid="badge-active-custom-date-filter"
        >
          {customLabel}
          <X className="w-2.5 h-2.5" />
        </button>
      )}
    </div>
  );
}

/* ── Invoices column (shoes / everything-else) ────────────────────────────
   The shop runs two separate cash registers — one for shoes, one for every
   other category — so the reports invoices list is split into two matching
   columns instead of one combined list. Both columns share the same date
   filter (applied by the caller before splitting), but each gets its own
   cash/card payment filter, select-all, and delete-selected. */
type PosPaymentFilter = "all" | "cash" | "card" | "split" | "delivery" | "cancelled";
interface PosInvoicesColumnProps {
  ar: boolean;
  title: string;
  icon: React.ReactNode;
  orders: any[];
  testIdPrefix: string;
  paymentFilter: PosPaymentFilter;
  onPaymentFilterChange: (v: PosPaymentFilter) => void;
  selectedOrderIds: Set<number>;
  toggleOrderSelected: (id: number) => void;
  setSelectedOrderIds: (updater: (prev: Set<number>) => Set<number>) => void;
  onDeleteSelected: () => void;
  reprintOrder: (order: any) => void;
  onView: (order: any) => void;
  /** Putting an invoice right after the sale (the admin's). */
  onEdit?: (order: any) => void;
  onDelete: (order: any) => void;
  allowTransferStatus?: boolean;
  onSetTransferStatus?: (ids: number[], transferred: boolean) => void;
  revenueScope?: "shoes" | "other";
  shoeCategoryIds?: Set<number>;
  productCategoryById?: Map<number, number>;
}

function PosInvoicesColumn({
  ar,
  title,
  icon,
  orders,
  testIdPrefix,
  paymentFilter,
  onPaymentFilterChange,
  selectedOrderIds,
  toggleOrderSelected,
  setSelectedOrderIds,
  onDeleteSelected,
  reprintOrder,
  onView,
  onEdit,
  onDelete,
  allowTransferStatus = false,
  onSetTransferStatus,
  revenueScope,
  shoeCategoryIds,
  productCategoryById,
}: PosInvoicesColumnProps) {
  const getColumnAmount = (order: any): number => {
    if (revenueScope && shoeCategoryIds && productCategoryById) {
      return getPosOrderScopedRevenue(
        order,
        revenueScope,
        shoeCategoryIds,
        productCategoryById,
      );
    }
    return saleOf(order).kept;
  };
  const getColumnDiscount = (order: any): number => {
    if (revenueScope && shoeCategoryIds && productCategoryById) {
      return getPosOrderScopedDiscount(
        order,
        revenueScope,
        shoeCategoryIds,
        productCategoryById,
      );
    }
    return soldDiscount(order);
  };
  // Cash/card breakdown for this order, scaled down to match whatever share
  // of the order belongs to this column (shoes vs. everything else) — a
  // split invoice with items from both registers only contributes its
  // proportional slice of its cash/card amounts to each column.
  const getColumnSplit = (order: any): { cash: number; card: number } => {
    const full = getPosOrderPaymentSplit(order);
    if (revenueScope && shoeCategoryIds && productCategoryById) {
      const scopedRevenue = getColumnAmount(order);
      const fullTotal = Math.max(saleOf(order).kept, 0.01);
      const share = scopedRevenue / fullTotal;
      return { cash: full.cash * share, card: full.card * share };
    }
    return full;
  };
  const visibleOrders = orders.filter((o: any) => {
    if (paymentFilter === "all") return true;
    // delivery: the sales sent out from the page (marked delivery on the POS), whatever they were paid with
    if (paymentFilter === "delivery") return (o.saleChannel ?? o.sale_channel) === "delivery";
    // What came back whole was not paid in any way.
    if (paymentFilter === "cancelled" || isPosCancelled(o)) return paymentFilter === "cancelled" && isPosCancelled(o);
    const method = o.payment_method || o.paymentMethod || "cash";
    return method === paymentFilter;
  });
  // Invoices that came back whole stay in the list and out of every sum.
  const standingOrders = visibleOrders.filter((o: any) => !isPosCancelled(o));
  const cancelledCount = visibleOrders.length - standingOrders.length;
  const filters: PosPaymentFilter[] = ["all", "cash", "card", "split", "delivery"];
  if (paymentFilter === "cancelled" || orders.some(isPosCancelled)) filters.push("cancelled");
  const visibleTotal = standingOrders.reduce(
    (s: number, o: any) => s + getColumnAmount(o),
    0,
  );
  // Cash/card actually collected across the currently visible invoices —
  // this is what tells the admin how much is really in the cash drawer vs.
  // how much went through the card machine, including each split
  // invoice's own cash/card portions (previously split invoices' card
  // amounts were invisible here, which under-counted the card total).
  const visibleCash = standingOrders.reduce(
    (s: number, o: any) => s + getColumnSplit(o).cash,
    0,
  );
  const visibleCard = standingOrders.reduce(
    (s: number, o: any) => s + getColumnSplit(o).card,
    0,
  );
  // In the Split filter, show how much of the card portion has already
  // been marked as transferred. Only transferred, card-eligible invoices
  // contribute to this figure; the cash portion is never counted.
  const visibleTransferredCard = standingOrders.reduce((s: number, o: any) => {
    const transferred = o.transferred === true || o.transferred === "true";
    if (!transferred || !canMarkPosOrderTransferred(o)) return s;
    return s + getColumnSplit(o).card;
  }, 0);
  const selectedInColumn = visibleOrders.filter((o: any) =>
    selectedOrderIds.has(o.id),
  ).length;
  const selectedTransferIds = allowTransferStatus
    ? visibleOrders
        .filter((o: any) => selectedOrderIds.has(o.id) && canMarkPosOrderTransferred(o))
        .map((o: any) => o.id)
        .filter((id: any) => typeof id === "number")
    : [];
  const allSelected =
    visibleOrders.length > 0 &&
    visibleOrders.every((o: any) => selectedOrderIds.has(o.id));

  return (
    <div className="border border-border rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30 flex-wrap gap-2">
        <h3 className="font-semibold text-sm flex items-center gap-2">
          {icon}
          {title}
          <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
            {paymentFilter === "cancelled" ? cancelledCount : standingOrders.length}
          </span>
        </h3>
        <div className="flex items-center gap-1 flex-wrap">
          {selectedInColumn > 0 && (
            <>
              {allowTransferStatus && onSetTransferStatus && (
                <>
                  {selectedTransferIds.length > 0 && (
                    <button
                      onClick={() => onSetTransferStatus(selectedTransferIds, true)}
                      className="flex h-9 items-center gap-1.5 px-3 text-[11px] font-semibold rounded-full border border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/30 transition-colors"
                      data-testid={`button-mark-transferred-${testIdPrefix}`}
                    >
                      <Check className="w-3 h-3" />
                      {ar ? `تم التحويل (${selectedTransferIds.length})` : `Mark transferred (${selectedTransferIds.length})`}
                    </button>
                  )}
                  {selectedTransferIds.length > 0 && (
                    <button
                      onClick={() => onSetTransferStatus(selectedTransferIds, false)}
                      className="flex h-9 items-center gap-1.5 px-3 text-[11px] font-semibold rounded-full border border-border text-muted-foreground hover:bg-muted transition-colors"
                      data-testid={`button-unmark-transferred-${testIdPrefix}`}
                    >
                      <X className="w-3 h-3" />
                      {ar ? "إلغاء التحويل" : "Remove transferred"}
                    </button>
                  )}
                </>
              )}
              <button
                onClick={onDeleteSelected}
                className="flex h-9 items-center gap-1.5 px-3 text-[11px] font-semibold rounded-full border border-red-300 text-red-600 hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-950/30 transition-colors"
                data-testid={`button-delete-selected-${testIdPrefix}`}
              >
                <Trash2 className="w-3 h-3" />
                {ar
                  ? `حذف المحدد (${selectedInColumn})`
                  : `Delete selected (${selectedInColumn})`}
              </button>
            </>
          )}
          {filters.map((f) => (
            <button
              key={f}
              onClick={() => onPaymentFilterChange(f)}
              className={`flex h-9 items-center gap-1 px-2.5 text-[11px] rounded-full border transition-colors sm:h-8 ${paymentFilter === f ? "bg-foreground text-background border-foreground" : "border-border hover:bg-muted"}`}
              data-testid={`button-payment-filter-${testIdPrefix}-${f}`}
            >
              {f === "cash" ? (
                <Banknote className="w-2.5 h-2.5" />
              ) : f === "card" ? (
                <CreditCard className="w-2.5 h-2.5" />
              ) : f === "split" ? (
                <Split className="w-2.5 h-2.5" />
              ) : f === "delivery" ? (
                <Truck className="w-2.5 h-2.5" />
              ) : f === "cancelled" ? (
                <Undo2 className="w-2.5 h-2.5" />
              ) : (
                <Filter className="w-2.5 h-2.5" />
              )}
              {f === "all"
                ? ar
                  ? "الكل"
                  : "All"
                : f === "cash"
                  ? ar
                    ? "نقدي"
                    : "Cash"
                  : f === "card"
                    ? ar
                      ? "بطاقة"
                      : "Card"
                    : f === "delivery"
                      ? ar
                        ? "توصيل"
                        : "Delivery"
                      : f === "cancelled"
                        ? ar
                          ? "مُعادة"
                          : "Came back"
                      : ar
                        ? "مختلط"
                        : "Split"}
            </button>
          ))}
        </div>
      </div>
      {visibleOrders.length > 0 && (
        <button
          onClick={() => {
            const allIds = visibleOrders
              .map((o: any) => o.id)
              .filter((id: any) => typeof id === "number");
            setSelectedOrderIds((prev) => {
              const next = new Set(prev);
              if (allSelected) {
                allIds.forEach((id: number) => next.delete(id));
              } else {
                allIds.forEach((id: number) => next.add(id));
              }
              return next;
            });
          }}
          className="flex h-11 items-center gap-2 w-full px-3 sm:px-4 text-xs font-medium text-muted-foreground hover:bg-muted/40 border-b border-border transition-colors"
          data-testid={`button-select-all-${testIdPrefix}`}
        >
          <span
            className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${allSelected ? "bg-foreground border-foreground" : "border-border"}`}
          >
            {allSelected && <Check className="w-2.5 h-2.5 text-background" />}
          </span>
          {ar ? "تحديد الكل" : "Select all"}
        </button>
      )}
      {visibleOrders.length === 0 ? (
        <div className="text-muted-foreground text-sm text-center py-10">
          {ar ? "لا توجد فواتير" : "No transactions"}
        </div>
      ) : (
        <div className="max-h-[70dvh] divide-y divide-border overflow-y-auto md:max-h-96">
          {visibleOrders.map((order: any, i: number) => {
            const date = new Date(
              order.created_at || order.createdAt || Date.now(),
            );
            const items = order.items || [];
            const method =
              order.payment_method || order.paymentMethod || "cash";
            const isSelected = selectedOrderIds.has(order.id);
            const isTransferred =
              canMarkPosOrderTransferred(order) &&
              (order.transferred === true || order.transferred === "true");
            const isCancelled = isPosCancelled(order);
            const totalQty = isCancelled ? saleOf(order).lines.reduce((s, l) => s + l.quantity, 0) : saleOf(order).units;
            // A delivery is looked for by what is in it, so its sizes and colours are said too.
            const itemWords = (it: any) =>
              [itemName(it.name, it.productId), ...(isDeliverySale(order) ? [it.size, it.color] : [])].filter(Boolean).join(" ");
            return (
              <div
                key={order.id ?? i}
                onDoubleClick={() => onView(order)}
                title={ar ? "دبل كلك للفتح" : "Double-click to open"}
                className={`flex flex-wrap items-center gap-x-3 gap-y-2.5 px-3 py-3 hover:bg-muted/30 transition-colors cursor-pointer sm:flex-nowrap sm:px-4 ${isSelected ? "bg-muted/40" : ""}`}
                data-testid={`row-order-${testIdPrefix}-${order.id}`}
              >
                <button
                  onClick={() => toggleOrderSelected(order.id)}
                  aria-pressed={isSelected}
                  aria-label={ar ? "تحديد الفاتورة" : "Select invoice"}
                  className={`relative w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors before:absolute before:-inset-3 before:content-[''] ${isSelected ? "bg-foreground border-foreground" : "border-border hover:border-foreground/50"}`}
                  data-testid={`checkbox-select-order-${testIdPrefix}-${order.id}`}
                >
                  {isSelected && (
                    <Check className="w-3 h-3 text-background" />
                  )}
                </button>
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${isCancelled ? "bg-red-50 dark:bg-red-950/40 text-red-500" : method === "card" ? "bg-blue-100 dark:bg-blue-950 text-blue-600" : method === "split" ? "bg-purple-100 dark:bg-purple-950 text-purple-600" : "bg-green-100 dark:bg-green-950 text-green-600"}`}
                >
                  {isCancelled ? (
                    <Undo2 className="w-3.5 h-3.5" />
                  ) : method === "card" ? (
                    <CreditCard className="w-3.5 h-3.5" />
                  ) : method === "split" ? (
                    <Split className="w-3.5 h-3.5" />
                  ) : (
                    <Banknote className="w-3.5 h-3.5" />
                  )}
                </div>
                <div className={`min-w-0 flex-1 ${isCancelled ? "opacity-70" : ""}`}>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <span className="text-xs font-bold ltr-num">
                      #{order.id}
                    </span>
                    {isCancelled ? (
                      <span className="flex items-center gap-0.5 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-950 dark:text-red-300" data-testid={`badge-cancelled-${testIdPrefix}-${order.id}`}>
                        {isDeliverySale(order) ? (ar ? "ملغي · رجع" : "Cancelled · came back") : ar ? "مُعادة بالكامل" : "Returned"}
                      </span>
                    ) : (standingReturns(order).length > 0 || saleOf(order).lines.some((l) => l.returned > 0)) && (
                      <span className="flex items-center gap-0.5 rounded-full bg-orange-100 px-1.5 py-0.5 text-[9px] font-bold text-orange-800 dark:bg-orange-950 dark:text-orange-300" data-testid={`badge-part-back-${testIdPrefix}-${order.id}`}>
                        <Undo2 className="w-2.5 h-2.5" />
                        {ar ? "المُعاد منها" : "Part came back"}
                      </span>
                    )}
                    {(order.saleChannel ?? order.sale_channel) === "delivery" && (
                      <span
                        className="flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"
                        data-testid={`badge-delivery-${testIdPrefix}-${order.id}`}
                      >
                        <Truck className="w-2.5 h-2.5" />
                        {ar ? "توصيل" : "Delivery"}
                        {(order.deliveryCity ?? order.delivery_city) ? ` · ${order.deliveryCity ?? order.delivery_city}` : ""}
                      </span>
                    )}
                    {(order.saleChannel ?? order.sale_channel) === "delivery" && (order.deliveryCustomer ?? order.delivery_customer) && (
                      <span className="min-w-0 truncate text-[10px] font-semibold text-foreground/80" data-testid={`text-delivery-customer-${order.id}`}>
                        {order.deliveryCustomer ?? order.delivery_customer}
                      </span>
                    )}
                    {isExchangeOrder(order.note) && (
                      <span
                        className="flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300"
                        data-testid={`badge-exchange-${testIdPrefix}-${order.id}`}
                      >
                        <ArrowLeftRight className="w-2.5 h-2.5" />
                        {ar ? "تبديل" : "Exchange"}
                      </span>
                    )}
                    {Array.isArray(order.exchangeHistory) && order.exchangeHistory.length > 0 && (
                      <span
                        className="flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300"
                        data-testid={`badge-exchanged-before-${testIdPrefix}-${order.id}`}
                        title={ar ? "تم التبديل من هذه الفاتورة سابقاً" : "This invoice was exchanged before"}
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                        {ar ? "تم التبديل منها" : "Exchanged before"}
                      </span>
                    )}
                    {Array.isArray(order.swapHistory) && order.swapHistory.length > 0 && (
                      <span
                        className="flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300"
                        data-testid={`badge-swapped-${testIdPrefix}-${order.id}`}
                        title={ar ? "تم تبديل قطع داخل هذه الفاتورة" : "Pieces were swapped on this invoice"}
                      >
                        <ArrowLeftRight className="w-2.5 h-2.5" />
                        {ar ? "فيها تبديل" : "Swapped"}
                      </span>
                    )}
                    {invoiceEdits(order).length > 0 && (
                      <span
                        className="flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300"
                        data-testid={`badge-edited-${testIdPrefix}-${order.id}`}
                      >
                        <Pencil className="w-2.5 h-2.5" />
                        {ar ? "معدّلة" : "Edited"}
                      </span>
                    )}
                    {isTransferred && (
                      <span
                        className="flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                        data-testid={`badge-transferred-${testIdPrefix}-${order.id}`}
                      >
                        <Check className="w-2.5 h-2.5" />
                        {ar ? "تم التحويل" : "Transferred"}
                      </span>
                    )}
                    <span className="text-[11px] text-muted-foreground">
                      <span aria-hidden="true">· </span>
                      <span className="ltr-num">{format(date, "yyyy-MM-dd · hh:mm a")}</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {pieceCount(totalQty, ar)}
                    {items.length > 0 &&
                      ` · ${items
                        .slice(0, 2)
                        .map(itemWords)
                        .join(tx("، ", ", "))}${items.length > 2 ? "..." : ""}`}
                  </p>
                  {getPosOrderSellerName(order) && (
                    <p
                      className="text-[11px] text-muted-foreground mt-0.5 truncate"
                      data-testid={`text-cashier-${testIdPrefix}-${order.id}`}
                    >
                      {ar ? "الكاشير: " : "Cashier: "}
                      <bdi className="font-semibold text-foreground/80">{getPosOrderSellerName(order)}</bdi>
                    </p>
                  )}
                </div>
                <div className="flex w-full flex-shrink-0 items-center gap-2 sm:w-auto">
                  <div className="me-auto ps-[5.25rem] sm:me-0 sm:ps-0 sm:text-end">
                    {getColumnDiscount(order) > 0 && !isCancelled && (
                      <p className="mx-1 text-[9px] text-muted-foreground line-through ltr-num">
                        ₪
                        {(
                          getColumnAmount(order) + getColumnDiscount(order)
                        ).toFixed(2)}
                      </p>
                    )}
                    <span className={`text-sm font-bold ltr-num ${isCancelled ? "font-semibold text-muted-foreground line-through" : ""}`}>
                      ₪{(isCancelled ? getPosOrderTotal(order) : getColumnAmount(order)).toFixed(2)}
                    </span>
                    {method === "split" && !isCancelled && (() => {
                      const { cash, card } = getColumnSplit(order);
                      return (
                        <p className="text-[9px] text-muted-foreground ltr-num flex items-center gap-1 sm:justify-end mt-0.5">
                          <Banknote className="w-2.5 h-2.5" /> ₪{cash.toFixed(2)}
                          <span className="mx-0.5">·</span>
                          <CreditCard className="w-2.5 h-2.5" /> ₪{card.toFixed(2)}
                        </p>
                      );
                    })()}
                  </div>
                  {!isCancelled && <button
                    onClick={(e) => {
                      e.stopPropagation();
                      reprintOrder(order);
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border hover:bg-muted hover:border-foreground/30 transition-colors sm:h-8 sm:w-8"
                    title={ar ? "إعادة طباعة" : "Reprint"}
                    data-testid={`button-reprint-order-${testIdPrefix}-${order.id}`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                  </button>}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onView(order);
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border hover:bg-muted hover:border-foreground/30 transition-colors sm:h-8 sm:w-8"
                    data-testid={`button-view-order-${testIdPrefix}-${order.id}`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  {onEdit && typeof order.id === "number" && canEditInvoice(order) && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit(order);
                      }}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border hover:bg-muted hover:border-foreground/30 transition-colors sm:h-8 sm:w-8"
                      title={ar ? "تعديل" : "Edit"}
                      aria-label={ar ? "تعديل الفاتورة" : "Edit the invoice"}
                      data-testid={`button-edit-order-${testIdPrefix}-${order.id}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(order);
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 dark:border-red-800 dark:hover:bg-red-950/30 transition-colors sm:h-8 sm:w-8"
                    title={ar ? "حذف" : "Delete"}
                    data-testid={`button-delete-order-${testIdPrefix}-${order.id}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {standingOrders.length > 0 && (
        <div className="border-t border-border bg-muted/40">
          <div className="flex items-center justify-between px-4 py-3 text-sm font-semibold">
            <span className="text-muted-foreground">
              {ar ? "إجمالي الفواتير المعروضة" : "Filtered invoices total"}
              {cancelledCount > 0 && <span className="text-xs font-normal"> {ar ? `(باستثناء ${cancelledCount} مُعادة)` : `(without ${cancelledCount} that came back)`}</span>}
            </span>
            <span className="text-base font-bold ltr-num">₪{visibleTotal.toFixed(2)}</span>
          </div>
          {/* Cash vs. card actually collected — includes each split
              invoice's own cash/card share, so the card figure here is
              what should go toward the card machine's total. */}
          <div className="flex items-center justify-between px-4 pb-2.5 text-[11px] text-muted-foreground flex-wrap gap-2">
            <span className="flex items-center gap-1">
              <Banknote className="w-3 h-3 text-green-600" />
              {ar ? "نقدي" : "Cash"}: <span className="font-semibold text-foreground ltr-num">₪{visibleCash.toFixed(2)}</span>
            </span>
            <span className="flex items-center gap-1">
              <CreditCard className="w-3 h-3 text-blue-600" />
              {ar ? "بطاقة" : "Card"}: <span className="font-semibold text-foreground ltr-num">₪{visibleCard.toFixed(2)}</span>
            </span>
            {paymentFilter === "split" && allowTransferStatus && (
              <span
                className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300"
                data-testid={`summary-transferred-card-${testIdPrefix}`}
              >
                <Check className="w-3 h-3" />
                {ar ? "تم التحويل من البطاقة" : "Transferred card"}:
                <span className="ltr-num">₪{visibleTransferredCard.toFixed(2)}</span>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function POS() {
  const { language } = useLanguage();
  const { toast } = useToast();
  const qc = useQueryClient();
  const ar = language === "ar";
  const colourName = (name?: string | null) => pieceColour(name, ar);
  const { data: siteSettings } = useSiteSettings();
  const { data: currentUser } = useAuth();
  const isEmployee = currentUser?.role === "employee";
  const isAdmin = currentUser?.role === "admin";
  const reportsPageEnabled =
    siteSettings?.reports_page_enabled !== "false" && !isEmployee;

  /* Tab */
  const [activeTab, setActiveTab] = useState<"pos" | "dashboard">("pos");

  /* Product grid */
  const [categoryFilter, setCategoryFilter] = useState<number | "all">("all");
  const [subcategoryFilter, setSubcategoryFilter] = useState<number | "all">(
    "all",
  );
  // Category id whose subcategory drawer is currently open — opened by a
  // double-click (desktop) or double-tap (touch) on that category's pill.
  const [openSubcategoryFor, setOpenSubcategoryFor] = useState<number | null>(
    null,
  );
  const lastCatTapRef = useRef<{ id: number | "all"; time: number }>({
    id: "all",
    time: 0,
  });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [barcodeInput, setBarcodeInput] = useState("");

  // Debounce search so filtering only runs 150ms after typing stops
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(t);
  }, [search]);

  /* Cart */
  const [cart, setCart] = useState<PosCartItem[]>([]);
  const [colorEditIdx, setColorEditIdx] = useState<number | null>(null);
  const [sizeEditIdx, setSizeEditIdx] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [discountType, setDiscountType] = useState<"percent" | "fixed">(
    "fixed",
  );
  const [discountValue, setDiscountValue] = useState("");

  /* Held carts */
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>([]);

  /* Payment */
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "card" | "split" | null
  >(null);
  const [cashReceived, setCashReceived] = useState("");
  const [cardReceived, setCardReceived] = useState("");
  // What to hand back after a sale, an exchange or a return: it closes by itself.
  const [done, setDone] = useState<Done | null>(null);
  const [completing, setCompleting] = useState(false);
  const completingRef = useRef(false);
  // The pieces of the sale that has just closed: pressed in that very moment, "hold" must not put them aside again.
  const soldCart = useRef<PosCartItem[] | null>(null);
  // The last sale stays in the empty invoice, to print it again or read its change.
  const [completedOrder, setCompletedOrder] = useState<CompletedOrder | null>(
    null,
  );
  // A phone has no printer beside it, and its print window would open over every sale.
  const [autoPrint, setAutoPrint] = useState(() => !isPhone());

  /* On a phone the products fill the screen and the invoice opens over them; the rest of the buttons are one tap away */
  const [mobileOS] = useState(isMobileOS);
  const [phoneSide, setPhoneSide] = useState<"products" | "invoice">("products");
  const [toolsOpen, setToolsOpen] = useState(false);

  /* On-screen touch keyboard (a phone or a tablet brings its own) */
  const [oskEnabled, setOskEnabled] = useState(() => {
    if (mobileOS) return false;
    try {
      const stored = localStorage.getItem("pos_osk_enabled");
      return stored === null ? true : stored === "1";
    } catch {
      return true;
    }
  });
  const [oskTarget, setOskTarget] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const oskContainerRef = useRef<HTMLDivElement | null>(null);

  /* Product picker modal */
  const [pickerProduct, setPickerProduct] = useState<Product | null>(null);
  const [cartImageView, setCartImageView] = useState<{ src: string; name: string } | null>(null);
  const [pickerSize, setPickerSize] = useState("");
  const [pickerColor, setPickerColor] = useState("");
  const [pickerQty, setPickerQty] = useState(1);
  const [pickerIsHintSize, setPickerIsHintSize] = useState(false);

  /* Dashboard */
  const [expandedOrder, setExpandedOrder] = useState<any | null>(null);
  // Invoice id currently showing the cash/card split entry form in the
  // reports detail view (switching an invoice to مختلط needs two amounts,
  // unlike the one-click cash/card switch, so it opens an inline editor).
  const [editingSplitFor, setEditingSplitFor] = useState<number | null>(null);
  const [splitCashInput, setSplitCashInput] = useState("");
  const [splitCardInput, setSplitCardInput] = useState("");
  const [dateFilter, setDateFilter] = useState<PosDateFilterPreset>("all");
  const [customDateRange, setCustomDateRange] = useState<{
    from?: Date;
    to?: Date;
  }>({});
  const handleDateFilterApply = useCallback(
    (filter: PosDateFilterPreset, range?: { from?: Date; to?: Date }) => {
      setDateFilter(filter);
      if (filter === "custom" && range?.from) {
        setCustomDateRange({ from: range.from, to: range.to ?? range.from });
      } else {
        setCustomDateRange({});
      }
    },
    [],
  );
  /** The dates of the withdrawals in the statistics. */
  const [takenDates, setTakenDates] = useState<{ filter: PosDateFilterPreset; range: { from?: Date; to?: Date } }>({ filter: "month", range: {} });
  const [chartView, setChartView] = useState<"today" | "week">("today");

  /* Return / refund */
  const [returnMode, setReturnMode] = useState(false);
  const [returnSearch, setReturnSearch] = useState("");

  /* Exchange */
  const [exchangeMode, setExchangeMode] = useState(false);
  const [exchangeSearch, setExchangeSearch] = useState("");
  const [exchangeOrder, setExchangeOrder] = useState<any | null>(null);
  const [exchangeOverride, setExchangeOverride] = useState(false);
  const [dressOverrideItems, setDressOverrideItems] = useState<Set<number>>(new Set());

  /* Delivery invoices — swap a piece directly on the invoice (admin only).
     The dialog reads scanned barcodes itself, so the POS scanner capture
     below stands down while it is open (swapOpenRef). */
  const [swapTarget, setSwapTarget] = useState<{ order: any; itemIndexes: number[]; override?: boolean } | null>(null);
  // Pieces of an invoice ticked to be swapped together (the places of its lines). Another invoice, or a
  // swap made on this one, starts with none.
  const [ticks, setTicks] = useState<{ invoice: string; lines: number[] }>({ invoice: "", lines: [] });
  const tickKey = (order: any) => `${order?.id}|${invoiceRevision(order)}`;
  const tickedOn = (order: any) => (order && ticks.invoice === tickKey(order) ? ticks.lines : []);
  const setTicked = (order: any, lines: number[]) => setTicks({ invoice: tickKey(order), lines });
  const tickPiece = (order: any, line: number) => setTicked(order, tickedOn(order).includes(line) ? tickedOn(order).filter((i) => i !== line) : [...tickedOn(order), line]);
  // How many swaps the invoice had when the exchange window opened it: the ones after are this visit's.
  const [exchangeSwapBase, setExchangeSwapBase] = useState(0);
  const closeInvoice = () => {
    setExpandedOrder(null);
    setTicks({ invoice: "", lines: [] });
  };
  const closeExchange = () => {
    setExchangeMode(false);
    setTicks({ invoice: "", lines: [] });
    setExchangeOrder(null);
    setExchangeSearch("");
    setExchangeOverride(false);
    setDressOverrideItems(new Set());
  };
  const outsideExchange = useOutsidePress(closeExchange);
  const outsideReturn = useOutsidePress(() => {
    setReturnMode(false);
    setReturnSearch("");
  });
  // The invoice whose pieces came back, being taken in (admin only).
  const [pieceReturn, setPieceReturn] = useState<any | null>(null);
  // The invoice being put right after the sale (admin only).
  const [editTarget, setEditTarget] = useState<any | null>(null);
  const swapOpenRef = useRef(false);
  // Cash being taken out of the drawer.
  const [cashOpen, setCashOpen] = useState(false);
  swapOpenRef.current = !!swapTarget || !!pieceReturn || !!editTarget || cashOpen;

  /* Collapsible cart extras */
  const [showNote, setShowNote] = useState(false);
  // On for a sale made through the Instagram page / WhatsApp and sent out for delivery.
  const [isDelivery, setIsDelivery] = useState(false);
  // A delivery sale also records where it is going (zone + city), so it is counted in the
  // reports' "orders by delivery region / by city" beside the website orders.
  const [deliveryRegion, setDeliveryRegion] = useState("");
  const [deliveryCity, setDeliveryCity] = useState("");
  const [deliveryCustomer, setDeliveryCustomer] = useState("");
  // What is typed in the search above the invoice lists.
  const [invoiceQuery, setInvoiceQuery] = useState("");
  const [invoiceSearchFocused, setInvoiceSearchFocused] = useState(false);
  const deliveryZones = useMemo(() => getShippingZones(siteSettings as any), [siteSettings]);
  const [showDiscount, setShowDiscount] = useState(false);

  /* Refs */
  const barcodeRef = useRef<HTMLInputElement>(null);
  const exchangeSearchRef = useRef<HTMLInputElement>(null);
  const returnSearchRef = useRef<HTMLInputElement>(null);
  // The invoice's number, for a return or an exchange: the search waiting to start, how the keys come in
  // (a scanner's are a few ms apart), and the last search asked for, so a slow answer never replaces a newer one.
  const invoiceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const invoiceKeys = useRef({ last: 0, quick: 0 });
  const invoiceLookup = useRef(0);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);
  const cashRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLInputElement>(null);
  const cartEndRef = useRef<HTMLDivElement>(null);

  /* Queries */
  const { data: rawProducts = [], isError: productsFailed, isPending: productsPending } = useProducts();
  const queuedSales = useOfflineQueue((st) => st.sales);
  // Let the POS open with no internet next time (production build only; POS pages only).
  useEffect(() => { registerPosServiceWorker(); }, []);
  // Stock on screen already accounts for sales saved on this device but not uploaded yet.
  const products = useMemo(() => applyPendingToProducts(rawProducts as any[], queuedSales) as typeof rawProducts, [rawProducts, queuedSales]);
  // Keep a copy of the product list on this device, so the POS still has products if the page is opened offline.
  useEffect(() => {
  if (rawProducts.length === 0) return;
  const t = window.setTimeout(() => void saveProductsSnapshot(rawProducts), 2000);
  return () => window.clearTimeout(t);
  }, [rawProducts]);
  useEffect(() => {
  if (rawProducts.length > 0 || !productsFailed) return;
  void loadProductsSnapshot().then((snap) => {
  if (snap?.products?.length) qc.setQueryData(["/api/products"], snap.products);
  });
  }, [productsFailed, rawProducts.length]);
  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
  });
  const { data: subcategories = [] } = useQuery<Subcategory[]>({
    queryKey: ["/api/subcategories"],
  });
  const { data: readPosOrders, refetch: refetchOrders } = useQuery<any[]>({
    queryKey: ["/api/pos/orders"],
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const allPosOrders = useMemo(() => readPosOrders ?? [], [readPosOrders]);
  const soldHere = useSoldAtTill(readPosOrders ?? null);
  // An invoice that came back whole stays in the list, but it is no sale: every figure on this page
  // (the day, the months, the chart, the export) goes by the invoices that stand.
  const posOrders = useMemo(() => allPosOrders.filter((o: any) => !isPosCancelled(o)), [allPosOrders]);

  const parsedExchangeInvoices = useMemo(
    () =>
      posOrders
        .filter((order: any) => isExchangeOrder(order?.note))
        .map((order: any) => ({
          order,
          parsed: parseExchangeInvoiceNote(order?.note),
        }))
        .filter((entry) => !!entry.parsed),
    [posOrders],
  );

  const getLinkedExchangeInvoiceForEvent = useCallback(
    (originalOrderId: number, event: any) => {
      if (event?.sourceOrderId) {
        return posOrders.find((order: any) => Number(order.id) === Number(event.sourceOrderId)) || null;
      }

      const candidates = parsedExchangeInvoices.filter(
        (entry) => Number(entry.parsed?.originalInvoiceId || 0) === Number(originalOrderId),
      );
      if (candidates.length === 0) return null;
      if (candidates.length === 1) return candidates[0].order;

      const eventSignature = getHistoryItemsSignature(event?.returnedItems || []);
      const signatureMatches = candidates.filter(
        (entry) => getHistoryItemsSignature(entry.parsed?.returnedItems || []) === eventSignature,
      );
      const pool = signatureMatches.length > 0 ? signatureMatches : candidates;

      const targetTime = new Date(event?.exchangedAt || "").getTime();
      if (Number.isFinite(targetTime) && targetTime > 0) {
        return (
          pool
            .map((entry) => ({
              order: entry.order,
              diff: Math.abs(
                new Date(entry.order?.createdAt || entry.order?.created_at || 0).getTime() - targetTime,
              ),
            }))
            .sort((a, b) => a.diff - b.diff)[0]?.order || null
        );
      }

      return pool[0]?.order || null;
    },
    [parsedExchangeInvoices, posOrders],
  );

  const expandedOrderExchangeSummary = useMemo(
    () => parseExchangeInvoiceNote(expandedOrder?.note),
    [expandedOrder?.note],
  );

  // Exchange notes are deliberately readable text so old invoices remain
  // understandable, but the note alone cannot show photos, barcodes or a
  // reliable unit price. Reconnect each returned line to the original invoice
  // and current product record for a complete exchange-only detail view.
  const expandedExchangeOriginalOrder = useMemo(() => {
    const originalId = expandedOrderExchangeSummary?.originalInvoiceId;
    if (!originalId) return null;
    return (
      posOrders.find((order: any) => Number(order?.id) === Number(originalId)) ||
      null
    );
  }, [expandedOrderExchangeSummary?.originalInvoiceId, posOrders]);

  const expandedExchangeReturnedItems = useMemo(() => {
    if (!expandedOrderExchangeSummary) return [];
    const originalItems = Array.isArray(expandedExchangeOriginalOrder?.items)
      ? expandedExchangeOriginalOrder.items
      : [];
    const history = Array.isArray(expandedExchangeOriginalOrder?.exchangeHistory)
      ? expandedExchangeOriginalOrder.exchangeHistory
      : [];
    const linkedHistory = history.find(
      (event: any) => Number(event?.sourceOrderId) === Number(expandedOrder?.id),
    );
    const fallbackHistory = linkedHistory || history[history.length - 1];
    const sourceItems: ParsedExchangeNoteItem[] =
      expandedOrderExchangeSummary.returnedItems.length > 0
        ? expandedOrderExchangeSummary.returnedItems
        : (Array.isArray(fallbackHistory?.returnedItems)
            ? fallbackHistory.returnedItems.map((item: any) => {
                const quantity = Math.max(1, Number(item?.quantity) || 1);
                const unitPrice = Number(item?.price);
                return {
                  name: String(item?.name || ""),
                  productId: Number(item?.productId ?? item?.product_id ?? 0) || undefined,
                  quantity,
                  size: item?.size || undefined,
                  color: item?.color || undefined,
                  lineTotal: Number.isFinite(unitPrice) ? unitPrice * quantity : undefined,
                };
              })
            : []);

    return sourceItems.map((noteItem) => {
      const noteProductId = Number(noteItem.productId || 0);
      const originalLine =
        originalItems.find((item: any) => {
          const sameProduct = noteProductId > 0
            ? Number(item?.productId ?? item?.product_id) === noteProductId
            : String(item?.name || "").trim() === noteItem.name.trim();
          if (!sameProduct) return false;
          if (noteItem.size && String(item?.size || "") !== noteItem.size) return false;
          if (noteItem.color && String(item?.color || "") !== noteItem.color) return false;
          return true;
        }) ||
        originalItems.find(
          (item: any) =>
            noteProductId > 0 &&
            Number(item?.productId ?? item?.product_id) === noteProductId,
        ) ||
        null;
      const productId = Number(
        noteProductId || originalLine?.productId || originalLine?.product_id || 0,
      );
      const product =
        (products as unknown as Product[]).find(
          (candidate) => Number(candidate.id) === productId,
        ) || null;
      const size = noteItem.size || originalLine?.size || undefined;
      const color = noteItem.color || originalLine?.color || undefined;
      const variants =
        ((product?.colorVariants as ColorVariant[] | undefined) || []);
      const image = product
        ? getProductImage(product, color) || variants[0]?.mainImage || ""
        : String(
            originalLine?.mainImage ||
              originalLine?.image ||
              originalLine?.imageUrl ||
              "",
          );
      const quantity = Math.max(1, Number(noteItem.quantity) || 1);
      const storedUnitPrice = Number(originalLine?.price);
      const parsedLineTotal = Number(noteItem.lineTotal);
      const productUnitPrice = Number(product?.discountPrice || product?.price);
      const unitPrice = Number.isFinite(storedUnitPrice)
        ? storedUnitPrice
        : Number.isFinite(parsedLineTotal)
          ? parsedLineTotal / quantity
          : Number.isFinite(productUnitPrice)
            ? productUnitPrice
            : 0;
      const lineTotal = Number.isFinite(parsedLineTotal)
        ? parsedLineTotal
        : unitPrice * quantity;

      return {
        ...noteItem,
        productId: productId || noteItem.productId,
        name: noteItem.name || originalLine?.name || product?.name || "",
        size,
        color,
        quantity,
        barcode: originalLine?.barcode || product?.barcode || null,
        image,
        unitPrice,
        lineTotal,
      };
    });
  }, [expandedExchangeOriginalOrder, expandedOrder?.id, expandedOrderExchangeSummary, products]);

  const getExchangeDisplayItem = useCallback(
    (rawItem: any, sourceInvoice?: any) => {
      const productId = Number(rawItem?.productId ?? rawItem?.product_id ?? 0);
      const invoiceItems = Array.isArray(sourceInvoice?.items) ? sourceInvoice.items : [];
      const invoiceLine =
        invoiceItems.find(
          (item: any) =>
            Number(item?.productId ?? item?.product_id ?? 0) === productId &&
            String(item?.size || "") === String(rawItem?.size || "") &&
            String(item?.color || "") === String(rawItem?.color || ""),
        ) ||
        invoiceItems.find(
          (item: any) => Number(item?.productId ?? item?.product_id ?? 0) === productId,
        ) ||
        null;
      const product =
        (products as unknown as Product[]).find(
          (candidate) => Number(candidate.id) === productId,
        ) || null;
      const size = rawItem?.size || invoiceLine?.size || undefined;
      const color = rawItem?.color || invoiceLine?.color || undefined;
      const variants = ((product?.colorVariants as ColorVariant[] | undefined) || []);
      const image = product
        ? getProductImage(product, color) || variants[0]?.mainImage || ""
        : String(
            rawItem?.mainImage ||
              rawItem?.image ||
              rawItem?.imageUrl ||
              invoiceLine?.mainImage ||
              invoiceLine?.image ||
              invoiceLine?.imageUrl ||
              "",
          );

      return {
        productId,
        name: String(rawItem?.name || invoiceLine?.name || product?.name || ""),
        quantity: Math.max(1, Number(rawItem?.quantity) || Number(invoiceLine?.quantity) || 1),
        size,
        color,
        image,
      };
    },
    [products],
  );

  // The pieces swapped on an invoice (shown on the invoice and in the exchange window).
  /** The lines of a delivery's invoice that can be swapped from the invoice itself (by the admin). */
  const swappableLines = (order: any): number[] =>
    isAdmin && isDeliverySale(order) && !isPosCancelled(order) && Number.isInteger(Number(order?.id)) ? invoiceLines(order).filter((l) => l.out > 0).map((l) => l.index) : [];

  const renderSwapHistory = (history: any, margin: string, testId: string) => {
    const groups = swapsTogether<any>(history);
    if (groups.length === 0) return null;
    return (
      <div className={`${margin} rounded-xl border border-blue-200 bg-blue-50/50 dark:bg-blue-950/15 p-2.5`} data-testid={testId}>
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 text-blue-900 dark:text-blue-100">
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
            <p className="text-[11px] font-bold">
              {ar ? "تبديل داخل هذه الفاتورة" : "Swapped on this invoice"}
            </p>
          </div>
          {groups.length > 1 && (
            <span className="rounded-full bg-blue-100 dark:bg-blue-900/40 px-2 py-0.5 text-[9px] font-bold text-blue-800 dark:text-blue-100">
              {ar ? counted(groups.length, "عملية", "عمليتين", "عمليات") : `${groups.length} swaps`}
            </span>
          )}
        </div>
        <div className="space-y-2">
          {groups.map((events, groupIndex) => {
            const event = events[0];
            const swapDiff = events.reduce((sum, e) => sum + (parseFloat(e?.priceDifference || 0) || 0), 0);
            return (
              <div key={groupIndex} className="space-y-2 rounded-xl border border-blue-200 bg-background p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9px] text-muted-foreground min-w-0 truncate">
                    {event?.swappedAt && (
                      <span className="ltr-num">{format(new Date(event.swappedAt), "yyyy-MM-dd · hh:mm a")}</span>
                    )}
                    {event?.byName && <> · {event.byName}</>}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                      swapDiff > 0.005
                        ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                        : swapDiff < -0.005
                          ? "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                          : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {swapDiff > 0.005 ? (
                      <>{ar ? "دفع الزبون" : "Paid by the customer"} <span className="ltr-num">₪{swapDiff.toFixed(2)}</span></>
                    ) : swapDiff < -0.005 ? (
                      <>{ar ? "يُعاد للزبون" : "Back to customer"} <span className="ltr-num">₪{Math.abs(swapDiff).toFixed(2)}</span></>
                    ) : ar ? "لا يوجد فرق في السعر" : "No price difference"}
                  </span>
                </div>
                {events.map((e, eventIndex) => {
                  // One piece can be swapped for several — older entries only carry "to" — or for none, when others paid for it.
                  const toItems: ExchangeDisplayItem[] = (e?.toItems?.length ? e.toItems : e?.to ? [{ ...e.to, quantity: e?.quantity }] : []).map((it: any) => getExchangeDisplayItem(it));
                  return (
                    <div key={eventIndex} className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] gap-1.5 items-center">
                      <ExchangeHistoryProductCard item={getExchangeDisplayItem({ ...(e?.from || {}), quantity: e?.quantity })} tone="returned" ar={ar} />
                      <div className="flex items-center justify-center text-blue-600 dark:text-blue-300">
                        <ArrowLeftRight className="w-4 h-4" />
                      </div>
                      <div className="space-y-1.5 min-w-0">
                        {toItems.map((toItem, toIndex) => (
                          <ExchangeHistoryProductCard key={toIndex} item={toItem} tone="new" ar={ar} />
                        ))}
                        {toItems.length === 0 && <p className="px-2 text-[11px] font-semibold text-muted-foreground">{ar ? "بدون بديل" : "Nothing instead"}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const [deleteAllOrdersConfirmOpen, setDeleteAllOrdersConfirmOpen] = useState(false);
  const deleteAllOrdersMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/pos/orders", {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: ({ deleted }) => {
      qc.invalidateQueries({ queryKey: ["/api/pos/orders"] });
      toast({
        title: ar
          ? `تم حذف ${deleted} فاتورة/معاملة بنجاح`
          : `${deleted} invoice(s)/transaction(s) deleted successfully`,
      });
      setDeleteAllOrdersConfirmOpen(false);
    },
    onError: (err: any) => {
      toast({
        title: ar ? "فشل الحذف" : "Failed to delete",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  // Autofocus helper: skips stealing focus from a field the cashier is
  // actively typing in, but otherwise wins the race against the browser's
  // default "keep focus on the button I just clicked" behavior (e.g. the
  // persistent sidebar nav button that opened this page never unmounts,
  // so a single focus() call on mount can lose to it — hence the second
  // attempt a couple of frames later).
  const focusField = useCallback((ref: React.RefObject<HTMLInputElement>) => {
    const run = () => {
      const el = ref.current;
      if (!el) return;
      const active = document.activeElement as HTMLElement | null;
      const activeIsOtherField =
        active &&
        active !== el &&
        active !== document.body &&
        (active.tagName === "INPUT" || active.tagName === "TEXTAREA");
      if (!activeIsOtherField) el.focus();
    };
    run();
    requestAnimationFrame(() => requestAnimationFrame(run));
  }, []);

  // Ready for the scanner when the till opens (it is drawn once the account is known), and again when a window over it closes.
  const overTill = exchangeMode || returnMode || swapOpenRef.current || !!expandedOrder;
  const signedIn = !!currentUser;
  useEffect(() => {
    if (activeTab === "pos" && signedIn && !overTill) focusField(barcodeRef);
  }, [activeTab, signedIn, overTill, focusField]);

  /** Nothing is looked up any more, and an answer still on its way is dropped. */
  const stopInvoiceLookup = useCallback(() => {
    if (invoiceTimer.current) clearTimeout(invoiceTimer.current);
    invoiceTimer.current = null;
    invoiceLookup.current += 1;
  }, []);
  /** A number coming in: a scan is looked up as soon as it ends; one typed by hand waits for `pause`, or for Enter. */
  const invoiceTyped = (value: string, look: (code: string, quiet?: boolean) => void, pause?: number) => {
    const now = Date.now(), keys = invoiceKeys.current;
    keys.quick = now - keys.last <= 60 ? keys.quick + 1 : 0;
    keys.last = now;
    stopInvoiceLookup();
    if (!value.trim()) return;
    if (keys.quick >= 2) invoiceTimer.current = setTimeout(() => look(value), 80);
    else if (pause) invoiceTimer.current = setTimeout(() => look(value, true), pause);
  };

  // Exchange/Return open with the invoice number field ready to type or
  // scan into immediately — no extra click needed before a cashier can
  // start the lookup.
  useEffect(() => {
    if (exchangeMode) {
      focusField(exchangeSearchRef);
    }
    return stopInvoiceLookup;
  }, [exchangeMode, focusField, stopInvoiceLookup]);

  useEffect(() => {
    if (returnMode) {
      focusField(returnSearchRef);
    }
    return stopInvoiceLookup;
  }, [returnMode, focusField, stopInvoiceLookup]);

  // Coming back to this browser tab/window (alt-tab, or the OS-level POS
  // window regaining focus) should also drop the cursor back into the
  // barcode field, same as first opening the page.
  useEffect(() => {
    const onWindowFocus = () => {
      if (activeTab === "pos" && !exchangeMode && !returnMode) {
        focusField(barcodeRef);
      }
    };
    window.addEventListener("focus", onWindowFocus);
    return () => window.removeEventListener("focus", onWindowFocus);
  }, [activeTab, exchangeMode, returnMode, focusField]);

  /* Report page — select invoices to delete */
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<number>>(new Set());
  const [deleteSelectedConfirmOpen, setDeleteSelectedConfirmOpen] = useState(false);
  const toggleOrderSelected = (id: number) => {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  /** Deleted invoices give their pieces back: the stock and the figures are read again. */
  const afterDelete = () => {
    for (const key of ["/api/pos/orders", "/api/products", "/api/stats", "/api/admin/low-stock", "/api/admin/pos-profit"]) qc.invalidateQueries({ queryKey: [key] });
  };
  const deleteSelectedOrdersMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      const res = await fetch("/api/pos/orders", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: ({ deleted, lost }) => {
      afterDelete();
      toast({
        title: ar
          ? `تم حذف ${deleted} فاتورة/معاملة بنجاح`
          : `${deleted} invoice(s)/transaction(s) deleted successfully`,
      });
      if (lost?.length) toast(lostPieces(lost, ar));
      setSelectedOrderIds(new Set());
      setDeleteSelectedConfirmOpen(false);
    },
    onError: (err: any) => {
      toast({
        title: ar ? "فشل الحذف" : "Failed to delete",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const updateTransferStatusMutation = useMutation({
    mutationFn: async ({ ids, transferred }: { ids: number[]; transferred: boolean }) => {
      const res = await fetch("/api/pos/orders/transfer-status", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, transferred }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || "Failed to update transfer status");
      return { ...body, ids, transferred };
    },
    onSuccess: ({ updated, ids, transferred }) => {
      qc.invalidateQueries({ queryKey: ["/api/pos/orders"] });
      setSelectedOrderIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id: number) => next.delete(id));
        return next;
      });
      toast({
        title: transferred
          ? (ar ? `تم تحويل ${updated} فاتورة أحذية` : `${updated} shoe invoice(s) marked transferred`)
          : (ar ? `تم إلغاء التحويل عن ${updated} فاتورة أحذية` : `Transferred status removed from ${updated} shoe invoice(s)`),
      });
    },
    onError: (err: any) => {
      toast({
        title: ar ? "فشل تحديث حالة التحويل" : "Failed to update transfer status",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  /* ── Reprint an existing invoice from the reports list ─────────────
     Converts the raw POS-order row (as returned by /api/pos/orders) back
     into the CompletedOrder shape triggerPrint expects. */
  const reprintOrder = (order: any) => {
    const rawItems = order.items || [];
    const items: PosCartItem[] = rawItems.map((it: any) => {
      const matched = products.find(
        (p) => p.id === (it.productId ?? it.product_id),
      );
      return {
        product: (matched || ({ name: it.name } as Product)) as Product,
        quantity: it.quantity || 1,
        size: it.size || undefined,
        color: it.color || undefined,
        unitPrice: parseFloat(it.price || 0),
      };
    });
    const subtotal = getPosOrderStoredSubtotal(order);
    const discountAmount = getPosOrderDiscount(order);
    const total = getPosOrderTotal(order);
    const paymentMethod = (order.payment_method || order.paymentMethod || "cash") as
      | "cash"
      | "card"
      | "split";
    const cashReceived = parseFloat(order.cash_amount ?? order.cashAmount ?? 0) || 0;
    const cardReceived = parseFloat(order.card_amount ?? order.cardAmount ?? 0) || 0;
    triggerPrint({
      id: order.id,
      items,
      subtotal,
      discountAmount,
      total,
      date: new Date(order.created_at || order.createdAt || Date.now()),
      cashReceived,
      cardReceived,
      change:
        paymentMethod === "cash" && cashReceived > total
          ? cashReceived - total
          : 0,
      paymentMethod,
      note: order.note || "",
      sellerName: getPosOrderSellerName(order) || undefined,
    });
  };

  /* An invoice whose lines, total or state just changed (a swap, a delivery that came back): the open
     window shows it straight away, in both key styles the lists read, and stock and figures follow. */
  const showChangedInvoice = (updated: any) => {
    setExpandedOrder((prev: any) =>
      prev && prev.id === updated.id
        ? {
            ...prev,
            ...updated,
            total_amount: updated.totalAmount,
            subtotal_amount: updated.subtotalAmount,
            discount_amount: updated.discountAmount,
            cash_amount: updated.cashAmount,
            card_amount: updated.cardAmount,
          }
        : prev,
    );
    for (const key of ["/api/products", "/api/pos/orders", "/api/stats", "/api/admin/low-stock", "/api/admin/pos-profit"]) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  };

  /* ── Delete a single invoice from the reports list ──────────────── */
  const [deleteOrderConfirm, setDeleteOrderConfirm] = useState<any | null>(null);
  const deleteRestocks = (
    <span className="mt-2 block font-semibold text-foreground" data-testid="text-delete-restock">
      {ar ? "ستُعاد القطع إلى المخزون." : "The pieces go back into stock."}
    </span>
  );
  const deleteSingleOrderMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch("/api/pos/orders", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [id] }),
      });
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: ({ lost }, id) => {
      afterDelete();
      toast(lost?.length ? lostPieces(lost, ar) : { title: ar ? "تم حذف الفاتورة بنجاح" : "Invoice deleted successfully" });
      setSelectedOrderIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setExpandedOrder((prev: any) => (prev && prev.id === id ? null : prev));
      setDeleteOrderConfirm(null);
    },
    onError: (err: any) => {
      toast({
        title: ar ? "فشل الحذف" : "Failed to delete",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  /* ── Switch an invoice between cash/card/split from the reports detail view ── */
  const updateOrderPaymentMethodMutation = useMutation({
    mutationFn: async ({
      id,
      paymentMethod,
      cashAmount,
      cardAmount,
    }: {
      id: number;
      paymentMethod: "cash" | "card" | "split";
      cashAmount?: number;
      cardAmount?: number;
    }) => {
      const res = await fetch(`/api/pos/orders/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod, cashAmount, cardAmount }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.message || "Failed to update payment method");
      }
      return res.json();
    },
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["/api/pos/orders"] });
      setExpandedOrder((prev: any) =>
        prev && prev.id === updated.id
          ? {
              ...prev,
              payment_method: updated.paymentMethod,
              paymentMethod: updated.paymentMethod,
              cash_amount: updated.cashAmount,
              cashAmount: updated.cashAmount,
              card_amount: updated.cardAmount,
              cardAmount: updated.cardAmount,
            }
          : prev,
      );
      setEditingSplitFor(null);
      toast({
        title: ar ? "تم تغيير طريقة الدفع" : "Payment method changed",
      });
    },
    onError: (err: any) => {
      toast({
        title: ar ? "فشل تغيير طريقة الدفع" : "Failed to change payment method",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  useEffect(() => {
    if (!reportsPageEnabled && activeTab === "dashboard") setActiveTab("pos");
  }, [reportsPageEnabled, activeTab]);

  // Closing the invoice modal or opening a different invoice should always
  // drop any in-progress مختلط split entry rather than leaving it stale.
  useEffect(() => {
    setEditingSplitFor(null);
    setSplitCashInput("");
    setSplitCardInput("");
  }, [expandedOrder?.id]);

  /* ── BroadcastChannel ref ──────────────────────────────────────────── */
  const posChannel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    try { posChannel.current = new BroadcastChannel("lucerne-pos"); } catch {}
    return () => { try { posChannel.current?.close(); } catch {} };
  }, []);

  /* ── Customer-facing display window ───────────────────────────────────
     Opens automatically as its own full-size window whenever the POS page
     loads, so the cashier never has to remember to click it. Reuses the
     same named window on repeat opens/clicks instead of stacking new ones.
     Defaults to the SAME screen as the cashier (fully visible) — it only
     moves to a second monitor if the browser can actually confirm one
     exists (Window Management API), so it never gets pushed off-screen
     and out of sight on a single-monitor setup.
     Browsers may block a popup that isn't triggered by a direct click, so
     we fall back to a one-click banner if the auto-open gets blocked. */
  const customerWindowRef = useRef<Window | null>(null);
  const [customerScreenBlocked, setCustomerScreenBlocked] = useState(false);

  const openCustomerDisplay = useCallback(async () => {
    if (customerWindowRef.current && !customerWindowRef.current.closed) {
      customerWindowRef.current.focus();
      return customerWindowRef.current;
    }

    // Default: same screen as the cashier, filling it completely.
    let left = 0;
    let top = 0;
    let w = window.screen.availWidth || 1280;
    let h = window.screen.availHeight || 800;

    try {
      const getScreenDetails = (window as any).getScreenDetails;
      if (typeof getScreenDetails === "function") {
        const details = await getScreenDetails.call(window);
        const other = details.screens.find((s: any) => s !== details.currentScreen);
        // Only move off this screen if a second monitor is confirmed to exist.
        if (other) {
          left = other.availLeft;
          top = other.availTop;
          w = other.availWidth;
          h = other.availHeight;
        }
      }
    } catch {
      /* Window Management API unavailable/denied — stay on the same screen */
    }

    const win = window.open(
      "/admin/pos-customer",
      "lucerne-pos-customer-display",
      `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,scrollbars=no`,
    );
    if (win) {
      customerWindowRef.current = win;
      setCustomerScreenBlocked(false);
      try {
        win.moveTo(left, top);
        win.resizeTo(w, h);
      } catch {}
    } else {
      setCustomerScreenBlocked(true);
    }
    return win;
  }, []);

  // Must run inside a real click — the browser requires a genuine user
  // gesture before it will even ask permission to see connected monitors.
  const moveCustomerDisplayToSecondScreen = useCallback(async () => {
    try {
      const getScreenDetails = (window as any).getScreenDetails;
      if (typeof getScreenDetails !== "function") return; // Not Chrome/Edge
      const details = await getScreenDetails.call(window);
      const other = details.screens.find((s: any) => s !== details.currentScreen);
      if (!other) return; // No second monitor connected

      const { availLeft: left, availTop: top, availWidth: w, availHeight: h } = other;
      if (customerWindowRef.current && !customerWindowRef.current.closed) {
        try {
          customerWindowRef.current.moveTo(left, top);
          customerWindowRef.current.resizeTo(w, h);
          customerWindowRef.current.focus();
          return;
        } catch {}
      }
      const win = window.open(
        "/admin/pos-customer",
        "lucerne-pos-customer-display",
        `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,scrollbars=no`,
      );
      if (win) {
        customerWindowRef.current = win;
        setCustomerScreenBlocked(false);
      }
    } catch {
      /* Permission denied or API unavailable — leave the display where it is */
    }
  }, []);

  useEffect(() => {
    // Auto-open the customer display only inside the Electron POS app
    // (preload.js exposes window.electronPOS there). In a normal browser
    // the cashier opens it manually with the customer-screen button, so
    // visiting the POS page on the website no longer pops up a window.
    const isElectronPOS = typeof (window as any).electronPOS !== "undefined"
      || /electron/i.test(navigator.userAgent);
    if (!isElectronPOS) return;
    (async () => {
      const win = await openCustomerDisplay();
      if (!win) setCustomerScreenBlocked(true);
    })();
    // Only auto-open once when the POS page first mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Fullscreen / kiosk mode ──────────────────────────────────────────
     POS is used to sell products in-store, so it opens straight into the
     clean, professional checkout look by default (admin sidebar/top bar
     hidden) — no need to click the toggle first. The admin can still
     shrink it back down with the button whenever they want; that choice
     is remembered across visits. */
  const [posFullscreen, setPosFullscreen] = useState(() => {
    // On a phone or a tablet the till always fills the screen; the admin's menu slides in over it.
    if (mobileOS) return true;
    try {
      const stored = localStorage.getItem("pos_fullscreen");
      return stored === null ? true : stored === "1";
    } catch {
      return true;
    }
  });

  const [adminMenu, setAdminMenu] = useState(false);

  const toggleFullscreen = useCallback(() => {
    setPosFullscreen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("pos_fullscreen", next ? "1" : "0");
      } catch {}
      // Best-effort real browser fullscreen — silently ignored if the
      // browser/embedding context blocks it (e.g. some iframes).
      if (next) {
        if (!mobileOS) document.documentElement.requestFullscreen?.().catch(() => {});
        moveCustomerDisplayToSecondScreen();
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      return next;
    });
  }, [moveCustomerDisplayToSecondScreen]);

  // Try to engage real browser fullscreen as soon as the page loads (when
  // defaulting into kiosk mode). Browsers often block this without a user
  // gesture, so if the immediate attempt is blocked we quietly retry on
  // the cashier's very first click/keypress anywhere on the page.
  useEffect(() => {
    // On a phone the page already fills the screen; the browser's own full screen would only be in the way.
    if (!posFullscreen || mobileOS) return;
    const tryFullscreen = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };
    tryFullscreen();
    document.addEventListener("click", tryFullscreen, { once: true });
    document.addEventListener("keydown", tryFullscreen, { once: true });
    return () => {
      document.removeEventListener("click", tryFullscreen);
      document.removeEventListener("keydown", tryFullscreen);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the toggle in sync if the admin exits native fullscreen with Esc
  // (or the browser UI) without using our button.
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && posFullscreen && !mobileOS) {
        setPosFullscreen(false);
        try {
          localStorage.setItem("pos_fullscreen", "0");
        } catch {}
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [posFullscreen]);

  /* ── On-screen keyboard: appears the instant any real text field gets
     focus — no separate click to a keyboard icon first. Turning it off
     (toolbar toggle) or navigating away from every field hides it again.
     Does not touch fullscreen/kiosk sizing in any way. */
  const setOskEnabledPersist = useCallback((v: boolean) => {
    setOskEnabled(v);
    try {
      localStorage.setItem("pos_osk_enabled", v ? "1" : "0");
    } catch {}
  }, []);

  useEffect(() => {
    if (!oskEnabled) {
      setOskTarget(null);
      return;
    }
    const isEditable = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement => {
      if (!el) return false;
      const tag = el.tagName;
      if (tag !== "INPUT" && tag !== "TEXTAREA") return false;
      const field = el as HTMLInputElement;
      if (field.readOnly || field.disabled) return false;
      const type = (field.type || "text").toLowerCase();
      const excluded = [
        "button", "checkbox", "radio", "range", "color",
        "file", "submit", "reset", "hidden", "date", "month", "week", "time",
      ];
      return !excluded.includes(type);
    };
    // The barcode field is driven by a physical scanner and is kept
    // focused almost constantly by the app itself (after every add-to-cart,
    // every checkout, tab switches, etc.) — none of that is the cashier
    // asking to type, so the keyboard must never auto-open for it.
    const isBarcodeField = (el: Element | null) => !!el && el === barcodeRef.current;
    // A search that a window opens with the cursor in it, ready for the scanner: its keyboard comes when it is pressed.
    const isReadyField = (el: Element) => (el as HTMLElement).dataset.ready !== undefined;

    // A press closes the keyboard when it is over, not when it starts: a window that was lifted above
    // the keyboard comes down as it goes, and a button that moves away under the finger is never
    // clicked (every button in the returns and exchange windows needed two presses).
    let pressing = false;
    let openedByPress = false;
    let pressTimer: number | undefined;
    const pressDone = () => {
      window.clearTimeout(pressTimer);
      if (pressing && !openedByPress) setOskTarget(null);
      pressing = false;
      openedByPress = false;
    };

    const open = (t: HTMLInputElement | HTMLTextAreaElement) => {
      openedByPress = pressing;
      setOskTarget(t);
      // Let the keyboard finish rendering first, then bring the field
      // (and whatever modal/section it's in — exchange, return, etc.)
      // up above it instead of leaving it hidden behind the keyboard.
      requestAnimationFrame(() => {
        setTimeout(() => {
          t.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 80);
      });
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as Element;
      if (isBarcodeField(t)) return;
      if (isReadyField(t)) setOskTarget(null);
      else if (isEditable(t)) open(t);
    };
    const onFocusOut = () => {
      // Give focus a tick to land on whatever's next — another field
      // keeps the keyboard open, nothing editable closes it. Keyboard
      // buttons never actually take focus (tabIndex=-1 + preventDefault
      // on mousedown), so this never fires just from tapping a key.
      setTimeout(() => {
        const active = document.activeElement;
        if (!pressing && (isBarcodeField(active) || !isEditable(active))) setOskTarget(null);
      }, 0);
    };
    // Belt-and-braces: clicking anything that isn't a text field and isn't
    // the keyboard itself (product cards, buttons, empty space — none of
    // which necessarily steal DOM focus the way a real field does) closes
    // the keyboard as soon as the click is made, so it never lingers over the screen.
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element;
      if (oskContainerRef.current?.contains(target)) return;
      if (isBarcodeField(target)) return;
      if (isEditable(target)) return;
      window.clearTimeout(pressTimer);
      pressing = true;
      openedByPress = false;
    };
    // The click comes after the finger lifts (on a touch screen a moment after); a press that ends in
    // no click at all (a scroll) is over a moment later.
    const onPointerEnd = () => {
      if (pressing) pressTimer = window.setTimeout(pressDone, 350);
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element;
      if (isEditable(t) && isReadyField(t)) open(t);
      if (pressing) setTimeout(pressDone, 0);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", onPointerEnd, true);
    document.addEventListener("pointercancel", onPointerEnd, true);
    document.addEventListener("click", onClick, true);
    return () => {
      window.clearTimeout(pressTimer);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", onPointerEnd, true);
      document.removeEventListener("pointercancel", onPointerEnd, true);
      document.removeEventListener("click", onClick, true);
    };
  }, [oskEnabled]);

  /* ── Stock helpers ─────────────────────────────────────────────────── */
  const getAvailableStock = useCallback(
    (product: Product, size?: string, color?: string): number => {
      const colorVariants =
        (product.colorVariants as ColorVariant[] | undefined) || [];
      let rawStock: number;
      if (colorVariants.length > 0 && color) {
        const cv = colorVariants.find((c) => c.name === color);
        if (cv && size && cv.sizeInventory)
          rawStock =
            (cv.sizeInventory as Record<string, number>)[size] ??
            product.stockQuantity;
        else rawStock = product.stockQuantity;
      } else if (
        size &&
        (product.sizeInventory as Record<string, number>)?.[size] !== undefined
      ) {
        rawStock = (product.sizeInventory as Record<string, number>)[size];
      } else {
        rawStock = product.stockQuantity;
      }
      const inCart = cart
        .filter(
          (i) =>
            i.product.id === product.id && i.size === size && i.color === color,
        )
        .reduce((s, i) => s + i.quantity, 0);
      return Math.max(0, rawStock - inCart);
    },
    [cart],
  );

  /* ── Check if product has any stock at all (size-inventory aware) ───
   * Reads the actual per-size/per-color inventory numbers directly instead
   * of cross-referencing them against the product's top-level `sizes` list.
   * That cross-reference used to silently drop a product from the POS grid
   * whenever `sizes` didn't exactly match the inventory's own keys (stale
   * data, a size added to a color variant but not to the product-level
   * list, etc.) even though the product actually had stock. */
  const isProductInStock = useCallback((product: Product): boolean => {
    const colorVariants =
      (product.colorVariants as ColorVariant[] | undefined) || [];
    if (colorVariants.length > 0) {
      return colorVariants.some((cv) => {
        const inv = cv.sizeInventory as Record<string, number> | undefined;
        if (inv && Object.keys(inv).length > 0) {
          return Object.values(inv).some((q) => (q ?? 0) > 0);
        }
        // This variant has no per-size breakdown recorded — fall back to
        // the product's overall stock count so it isn't hidden by default.
        return product.stockQuantity > 0;
      });
    }
    const sizeInv = product.sizeInventory as Record<string, number> | undefined;
    if (sizeInv && Object.keys(sizeInv).length > 0) {
      return Object.values(sizeInv).some((q) => (q ?? 0) > 0);
    }
    return product.stockQuantity > 0;
  }, []);

  /* ── Total available for a product considering cart ─────────────── */
  const getProductCartAvail = useCallback(
    (product: Product): number => {
      const sizes = (product.sizes as string[]) || [];
      const colorVariants =
        (product.colorVariants as ColorVariant[] | undefined) || [];
      if (colorVariants.length > 0) {
        return colorVariants.reduce((total, cv) => {
          const inv = cv.sizeInventory as Record<string, number> | undefined;
          if (inv && sizes.length > 0)
            return (
              total +
              sizes.reduce(
                (s, sz) => s + getAvailableStock(product, sz, cv.name),
                0,
              )
            );
          return total + getAvailableStock(product, undefined, cv.name);
        }, 0);
      }
      const sizeInv = product.sizeInventory as
        | Record<string, number>
        | undefined;
      if (sizeInv && sizes.length > 0)
        return sizes.reduce(
          (s, sz) => s + getAvailableStock(product, sz, undefined),
          0,
        );
      return getAvailableStock(product, undefined, undefined);
    },
    [getAvailableStock],
  );

  /* ── Cart computed ─────────────────────────────────────────────────── */
  // Money is kept to whole agorot (2 decimals) everywhere. Without this a
  // percentage discount produced totals like 84.9915 that the cashier could
  // never match exactly ("Insufficient amount" when paying the 84.99 shown).
  const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const cartSubtotal = roundMoney(cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0));
  const discountAmount = useMemo(() => {
    const v = Math.max(0, parseFloat(discountValue) || 0);
    if (discountType === "percent")
      return roundMoney(Math.min(cartSubtotal * (v / 100), cartSubtotal));
    return roundMoney(Math.min(v, cartSubtotal));
  }, [cartSubtotal, discountType, discountValue]);
  const cartTotal = roundMoney(Math.max(0, cartSubtotal - discountAmount));
  const cashAmt = parseFloat(cashReceived) || 0;
  const cardAmt = parseFloat(cardReceived) || 0;
  const splitTotal = cashAmt + cardAmt;
  const changeAmount =
    paymentMethod === "split"
      ? Math.max(0, splitTotal - cartTotal)
      : Math.max(0, cashAmt - cartTotal);
  // The same values under other names, for completeSale, which replaces them for delivery orders.
  const paymentMethodChoice = paymentMethod;
  const cashAmtEntered = cashAmt;
  const changeEntered = changeAmount;

  /* ── Broadcast cart to customer screen (deferred so UI stays snappy) ── */
  // After a sale her screen shows the thanks and her change; the empty invoice behind it must not wipe that.
  const cartPieces = cart.reduce((n, i) => n + i.quantity, 0);
  const justSold = useRef(false);
  useEffect(() => {
    if (cart.length > 0) justSold.current = false;
    else if (justSold.current) return;
    const payload = {
      items: cart.map((i) => ({
        productName: (i.product as any).nameEn || i.product.name,
        productNameAr: (i.product as any).nameAr || i.product.name,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        size: i.size,
        color: i.color,
        image: getProductImage(i.product, i.color),
      })),
      subtotal: cartSubtotal,
      discountAmount,
      total: cartTotal,
      completed: false,
      currency: "₪",
    };
    // Defer to next idle frame — cart UI renders first, broadcast happens after
    const id = requestAnimationFrame(() => {
      try {
        posChannel.current?.postMessage({ type: "CART_UPDATE", payload });
        localStorage.setItem("lucerne_pos_cart", JSON.stringify(payload));
      } catch {}
    });
    return () => cancelAnimationFrame(id);
  }, [cart, discountAmount, cartTotal, cartSubtotal]);
  // The next customer's first piece puts the last one's change away.
  useEffect(() => {
    if (cart.length > 0) setDone(null);
  }, [cart.length]);

  /* ── Product filter (uses debounced search to avoid per-keystroke re-renders) */
  const filteredProducts = useMemo(() => {
    // What sells the most at the till is on top.
    let list = bestSellersFirst(products.filter((p) => isProductInStock(p)), soldHere);
    if (categoryFilter !== "all")
      list = list.filter((p) => p.categoryId === categoryFilter);
    if (subcategoryFilter !== "all")
      list = list.filter((p) => {
        const ids = (p as any).subcategoryIds as number[] | undefined;
        if (Array.isArray(ids) && ids.length) return ids.includes(subcategoryFilter);
        return (p as any).subcategoryId === subcategoryFilter;
      });
    if (debouncedSearch.trim()) {
      const q = debouncedSearch.toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          ((p as any).nameEn || "").toLowerCase().includes(q) ||
          (p as any).nameAr?.toLowerCase().includes(q) ||
          ((p as any).barcode ?? "").toLowerCase().includes(q) ||
          // The product number ("245", "#245", "رقم المنتج 245") — that piece comes first.
          isProductNumber(p, debouncedSearch),
      );
      list = productNumberFirst(list, debouncedSearch);
    }
    return list;
  }, [products, categoryFilter, subcategoryFilter, debouncedSearch, isProductInStock, soldHere]);

  /* Steady handlers for the memoized product cards: the same functions on every draw, so the cards are
     not redrawn just because the POS redrew; they always run the newest openPicker / printProductBarcode. */
  const cardActionsRef = useRef<{
    open: (product: Product) => void;
    barcode: (product: Product, e: React.MouseEvent) => void;
  } | null>(null);
  const onCardOpen = useCallback((product: Product) => cardActionsRef.current?.open(product), []);
  const onCardBarcode = useCallback(
    (product: Product, e: React.MouseEvent) => cardActionsRef.current?.barcode(product, e),
    [],
  );
  // The beep's audio engine takes a moment to start: prepare it in a quiet moment after the POS opens,
  // so the first add to the cart does not stall on it.
  useEffect(() => {
    const w = window as any;
    const id = w.requestIdleCallback ? w.requestIdleCallback(() => getSharedAudioCtx(), { timeout: 4000 }) : window.setTimeout(() => getSharedAudioCtx(), 2500);
    return () => (w.cancelIdleCallback && w.requestIdleCallback ? w.cancelIdleCallback(id) : window.clearTimeout(id));
  }, []);

  /* ── Pre-compute cart availability for every product once per cart change ── */
  const cartAvailMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const p of products) map.set(p.id, getProductCartAvail(p));
    return map;
  }, [products, cart, getProductCartAvail]);

  /* ── addToCart with stock limit ────────────────────────────────────── */
  const addToCart = useCallback(
    (
      product: Product,
      size?: string,
      color?: string,
      qty = 1,
      opts?: { forceNewSize?: boolean },
    ): number => {
      const price = product.discountPrice
        ? parseFloat(product.discountPrice as string)
        : parseFloat(product.price as string);
      const forceNewSize = !!opts?.forceNewSize;
      let actualQty: number;
      if (forceNewSize) {
        // Selling a size that isn't tracked in inventory yet — there's no
        // real "available" number to check against, so just cap it at a
        // sane safety ceiling instead of blocking the sale entirely.
        actualQty = Math.min(qty, POS_NEW_SIZE_MAX_QTY);
      } else {
        const avail = getAvailableStock(product, size, color);
        if (avail <= 0) {
          toast({
            title: ar ? "المخزون نفد لهذا المنتج" : "Out of stock",
            variant: "destructive",
          });
          return 0;
        }
        actualQty = Math.min(qty, avail);
        if (actualQty < qty)
          toast({
            title: ar
              ? `تم الإضافة بالكمية المتاحة (${actualQty})`
              : `Added ${actualQty} (max available)`,
            duration: 2000,
          });
      }
      const existingIdx = cart.findIndex(
        (i) =>
          i.product.id === product.id &&
          i.size === (size || undefined) &&
          i.color === (color || undefined),
      );
      if (existingIdx >= 0) {
        setCart((prev) =>
          prev.map((item, idx) =>
            idx === existingIdx
              ? { ...item, quantity: item.quantity + actualQty }
              : item,
          ),
        );
      } else {
        setCart((prev) => [
          ...prev,
          {
            product,
            quantity: actualQty,
            size: size || undefined,
            color: color || undefined,
            unitPrice: price,
            isNewSize: forceNewSize || undefined,
          },
        ]);
      }
      playAddToCartSound();
      return actualQty;
    },
    [cart, getAvailableStock, toast, ar],
  );

  /* ── updateQty with stock limit ────────────────────────────────────── */
  const updateQty = (idx: number, delta: number) => {
    setCart((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const nq = item.quantity + delta;
        if (nq <= 0) return item;
        if (delta > 0) {
          if (item.isNewSize) {
            if (item.quantity >= POS_NEW_SIZE_MAX_QTY) {
              toast({
                title: ar
                  ? `الحد الأقصى لمقاس غير مضاف هو ${POS_NEW_SIZE_MAX_QTY}`
                  : `Max ${POS_NEW_SIZE_MAX_QTY} for an untracked size`,
                variant: "destructive",
              });
              return item;
            }
            return { ...item, quantity: Math.min(nq, POS_NEW_SIZE_MAX_QTY) };
          }
          const avail = getAvailableStock(item.product, item.size, item.color);
          if (avail <= 0) {
            toast({
              title: ar ? "لا يوجد مخزون إضافي" : "No more stock",
              variant: "destructive",
            });
            return item;
          }
          return { ...item, quantity: Math.min(nq, item.quantity + avail) };
        }
        return { ...item, quantity: nq };
      }),
    );
  };

  const removeItem = (idx: number) =>
    setCart((prev) => prev.filter((_, i) => i !== idx));

  /* ── Change the colour of a piece on the invoice ───────────────────
     It keeps its size when the new colour has it; otherwise it takes the first size that colour
     has, and the cashier is told. The quantity is what is left of it, and an equal line on the
     invoice takes it in, the same way adding a duplicate does. */
  const changeCartItemColor = (idx: number, color: string) => {
    setColorEditIdx(null);
    const item = cart[idx];
    if (!item || item.color === color) return;
    const left = (size?: string) => getAvailableStock(item.product, size, color);
    const size = !item.size || left(item.size) > 0 ? item.size : ((item.product.sizes as string[] | undefined) || []).find((s) => left(s) > 0);
    const quantity = item.size && !size ? 0 : Math.min(item.quantity, left(size));
    if (quantity <= 0) {
      toast({ title: ar ? "نفد هذا اللون من المخزون" : "Out of stock in this colour", variant: "destructive" });
      return;
    }
    setCart((prev) => {
      const same = prev.findIndex((it, i) => i !== idx && it.product.id === item.product.id && it.size === size && it.color === color);
      if (same < 0) return prev.map((it, i) => (i === idx ? { ...it, color, size, quantity } : it));
      return prev.map((it, i) => (i === same ? { ...it, quantity: it.quantity + quantity } : it)).filter((_, i) => i !== idx);
    });
    if (size !== item.size) toast({ title: ar ? `المقاس ${item.size} غير متوفر بهذا اللون، وتم اختيار المقاس ${size}` : `Size ${item.size} is not left in this colour: size ${size} was chosen` });
  };

  useEffect(() => {
    if (colorEditIdx === null) return;
    const close = () => setColorEditIdx(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [colorEditIdx]);

  /* ── Change the size of an item already sitting in the cart ─────────
     Mirrors changeCartItemColor: keeps the current color, caps quantity
     to whatever's available in the new size, and merges into an
     existing identical cart line if one already exists for that
     product/new-size/color combo. */
  const changeCartItemSize = (idx: number, newSize: string) => {
    setCart((prev) => {
      const item = prev[idx];
      if (!item || item.size === newSize) return prev;
      const avail = getAvailableStock(item.product, newSize, item.color);
      if (avail <= 0) {
        toast({
          title: ar ? "المخزون نفد لهذا المقاس" : "Out of stock for this size",
          variant: "destructive",
        });
        return prev;
      }
      const newQty = Math.min(item.quantity, avail);
      const mergeIdx = prev.findIndex(
        (it, i) =>
          i !== idx &&
          it.product.id === item.product.id &&
          it.size === newSize &&
          it.color === item.color,
      );
      if (mergeIdx >= 0) {
        const merged = [...prev];
        merged[mergeIdx] = {
          ...merged[mergeIdx],
          quantity: merged[mergeIdx].quantity + newQty,
        };
        merged.splice(idx, 1);
        return merged;
      }
      const updated = [...prev];
      updated[idx] = { ...item, size: newSize, quantity: newQty };
      return updated;
    });
    setSizeEditIdx(null);
  };

  useEffect(() => {
    if (sizeEditIdx === null) return;
    const close = () => setSizeEditIdx(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [sizeEditIdx]);

  /** The barcode or the number a piece was found by has done its work once the piece is on the invoice: the search is
      empty for the next one. A name stays, with what it found. */
  const dropCode = () => setSearch((was) => (/^[\d\s#-]+$/.test(normalizeArabicDigits(was)) || findByBarcode(products, was) ? "" : was));
  /** The cursor to the barcode field, and the keyboard away from the window that opens. */
  const toScanner = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    barcodeRef.current?.focus();
  };

  /* ── Picker ──────────────────────────────────────────────────────── */
  const openPicker = (product: Product, matchedColorName?: string) => {
    setPickerIsHintSize(false);
    const colors = (product.colorVariants as ColorVariant[] | undefined) || [];
    const sizes = (product.sizes as string[]) || [];
    // If the scan matched a color-specific barcode, jump straight to that
    // color instead of defaulting to the first one in the list.
    const firstColor =
      matchedColorName && colors.some((c) => c.name === matchedColorName)
        ? matchedColorName
        : colors.length > 0
          ? colors[0].name
          : "";
    const firstSize = sizes.length > 0 ? sizes[0] : "";
    if (colors.length <= 1 && sizes.length <= 1) {
      addToCart(product, firstSize || undefined, firstColor || undefined);
      toast({
        title: ar ? `تمت الإضافة: ${pName(product)}` : `Added: ${pName(product)}`,
        duration: 1200,
      });
      dropCode();
      barcodeRef.current?.focus();
      return;
    }
    // Auto-select the first size that actually has stock for the chosen color
    const getStockForSize = (sz: string, color: string) => {
      const cv = (
        (product.colorVariants as ColorVariant[] | undefined) || []
      ).find((c) => c.name === color);
      if (cv && cv.sizeInventory)
        return (cv.sizeInventory as Record<string, number>)[sz] ?? 0;
      const sizeInv = product.sizeInventory as
        | Record<string, number>
        | undefined;
      if (sizeInv && sz in sizeInv) return sizeInv[sz] ?? 0;
      return product.stockQuantity;
    };
    const firstAvailSize =
      sizes.find((sz) => getStockForSize(sz, firstColor) > 0) ?? "";
    setPickerProduct(product);
    setPickerColor(firstColor);
    setPickerSize(firstAvailSize);
    setPickerQty(1);
  };

  const confirmPicker = () => {
    if (!pickerProduct) return;
    const sizes = (pickerProduct.sizes as string[]) || [];
    if (sizes.length > 0 && !pickerSize) {
      toast({
        title: ar ? "اختر المقاس" : "Select a size",
        variant: "destructive",
      });
      return;
    }
    addToCart(
      pickerProduct,
      pickerSize || undefined,
      pickerColor || undefined,
      pickerQty,
      { forceNewSize: pickerIsHintSize },
    );
    setPickerProduct(null);
    dropCode();
    barcodeRef.current?.focus();
  };

  /* ── Barcode lookup — shared by manual field entry & global scanner capture ── */
  const waitingCode = useRef<{ code: string; byNumber: boolean } | null>(null);
  const processBarcode = useCallback(
    (rawCode: string, allowProductNumber = false) => {
      const code = rawCode.trim().toLowerCase();
      if (!code) return;
      // The till was just opened and its products are still coming: the code waits for them.
      if (products.length === 0 && (productsPending || productsFailed)) {
        waitingCode.current = { code: rawCode, byNumber: allowProductNumber };
        toast({ title: ar ? "يرجى الانتظار، جارٍ تحميل المنتجات" : "One moment, the products are still loading", duration: 2500 });
        return;
      }
      // Search cached products list by barcode — instant, no network round-trip.
      // A color's own barcode opens that exact color instead of the first one.
      const found = findByBarcode(products, rawCode);
      // Typed by hand (not scanned): no barcode matched, so try it as the product number
      // ("245", "#245", "رقم المنتج 245"). A barcode always wins over a product number.
      const typedId = !found && allowProductNumber ? typedProductNumber(rawCode) : null;
      const byNumber = typedId !== null ? products.find((p) => Number(p.id) === typedId) : undefined;
      if (!found && !byNumber) {
        toast({
          title: ar ? "لم يُعثر على المنتج" : "Product not found",
          description: ar ? `لا يوجد منتج بهذا الرقم: ${rawCode.trim()}` : `No product has this code: ${rawCode.trim()}`,
          variant: "destructive",
        });
        return;
      }
      openPicker((found?.product || byNumber)!, found?.color);
    },
    [products, productsPending, productsFailed, ar, toast, openPicker],
  );
  useEffect(() => {
    const waiting = waitingCode.current;
    if (!waiting || products.length === 0) return;
    waitingCode.current = null;
    processBarcode(waiting.code, waiting.byNumber);
  }, [products, processBarcode]);

  /** What the phone's camera read: the piece's sizes open once it has closed. */
  const cameraCode = (code: string) => {
    if (products.length === 0 && (productsPending || productsFailed)) return "wait" as const;
    const hit = findByBarcode(products, code);
    return hit ? () => openPicker(hit.product, hit.color) : false;
  };

  const handleBarcodeEnter = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key !== "Enter" || !barcodeInput.trim()) return;
      e.preventDefault();
      const value = barcodeInput;
      setBarcodeInput("");
      processBarcode(value, true);
    },
    [barcodeInput, processBarcode],
  );

  /* ── Hold & Recall ───────────────────────────────────────────────── */
  /** The invoice being worked on, as it goes on hold. */
  const currentInvoice = (): HeldCart => ({
    id: heldIdCounter++,
    cart: [...cart],
    total: cartTotal,
    discountType,
    discountValue,
    note,
    isDelivery,
    deliveryRegion,
    deliveryCity,
    deliveryCustomer,
    time: new Date(),
  });
  const holdCart = () => {
    if (cart.length === 0 || cart === soldCart.current || completingRef.current) return;
    const open = currentInvoice();
    setHeldCarts((prev) => [...prev, open]);
    setPhoneSide("products");
    setCart([]);
    setDiscountValue("");
    setNote("");
    setIsDelivery(false);
    setDeliveryRegion("");
    setDeliveryCity("");
    setDeliveryCustomer("");
    setPaymentMethod(null);
    setCashReceived("");
    setCardReceived("");
    toast({ title: ar ? "تم تعليق الفاتورة" : "Cart held", duration: 1500 });
  };
  const recallCart = (id: number) => {
    const held = heldCarts.find((h) => h.id === id);
    if (!held || completingRef.current) return;
    // The invoice that is open isn't lost: it goes on hold, in the place of the one that comes back.
    const open = cart.length > 0 && cart !== soldCart.current ? currentInvoice() : null;
    setHeldCarts((prev) => prev.flatMap((h) => (h.id !== id ? [h] : open ? [open] : [])));
    setPhoneSide("invoice");
    setCart(held.cart);
    setDiscountType(held.discountType);
    setDiscountValue(held.discountValue);
    setNote(held.note);
    setIsDelivery(!!held.isDelivery);
    setDeliveryRegion(held.deliveryRegion || "");
    setDeliveryCity(held.deliveryCity || "");
    setDeliveryCustomer(held.deliveryCustomer || "");
    setPaymentMethod(null);
    setCashReceived("");
    setCardReceived("");
    toast({ title: open ? (ar ? "تم استرجاع الفاتورة وتعليق الفاتورة الحالية" : "It is back, and the open one is on hold") : ar ? "تم استرجاع الفاتورة" : "Cart recalled", duration: 1500 });
  };
  // The last one put aside stands first.
  const heldInvoices = useMemo<HeldInvoice[]>(
    () => heldCarts.map((h) => ({
      id: h.id,
      photos: Array.from(new Set(h.cart.map((i) => getProductImage(i.product, i.color)).filter(Boolean))),
      names: Array.from(new Set(h.cart.map((i) => pName(i.product)))),
      pieces: h.cart.reduce((n, i) => n + i.quantity, 0),
      total: h.total,
      time: h.time,
    })).reverse(),
    [heldCarts, ar],
  );

  /* ── Auto-scroll cart to bottom when new item added ─────────────── */
  useEffect(() => {
    cartEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [cart.length]);

  /* ── Print barcode for a product ────────────────────────────────── */
  // Labels are the same as the ones printed from the admin products page:
  // 6cm × 4cm, product name, color, brand, barcode, price — same barcode
  // settings and the same stylesheet, so a tag printed here is identical
  // to one printed there. The barcode is rendered locally via
  // renderBarcodeSvg (bundled JsBarcode, no CDN script), so everything is
  // embedded in the popup from the start.
  type BarcodeLabel = { key: string; colorName: string | null; barcode: string };
  const [barcodePick, setBarcodePick] = useState<{
    product: Product;
    labels: BarcodeLabel[];
    picked: Record<string, boolean>;
  } | null>(null);

  // One label per color for a multi-color product (a color's own barcode if
  // it has one, otherwise the main barcode) — the same rule as the products
  // page. Single-color / no-color products get exactly one label.
  const barcodeLabelsFor = (product: Product): BarcodeLabel[] => {
    const main = ((product as any).barcode as string | null)?.trim() || String(product.id);
    const colors = (((product as any).colorVariants as ColorVariant[] | undefined) || [])
      .map((v) => ({ name: (v.name || "").trim(), barcode: v.barcode?.trim() || null }))
      .filter((v) => v.name);
    const uniqueColors = Array.from(new Map(colors.map((c) => [c.name, c])).values());
    if (uniqueColors.length > 1) {
      return uniqueColors.map((c, i) => ({ key: `c${i}`, colorName: c.name, barcode: c.barcode || main }));
    }
    return [{ key: "main", colorName: null, barcode: main }];
  };

  const printBarcodeLabelsFor = (product: Product, labels: BarcodeLabel[]) => {
    if (labels.length === 0) return;
    const price = (product as any).price;
    const discountPrice = (product as any).discountPrice;
    const hasDiscount = discountPrice && Number(discountPrice) > 0 && price;
    const displayPrice = hasDiscount
      ? Number(discountPrice).toFixed(0)
      : price ? Number(price).toFixed(0) : null;
    const labelsHtml = labels
      .map(({ colorName, barcode }, i) => {
        const barcodeSvg = renderBarcodeSvg(barcode, { height: 28, width: 1.4, fontSize: 10, textMargin: 2 });
        return `
        <div class="label" id="wrap_${product.id}_${i}">
          <div class="pname">${escHtml(product.name.slice(0, 34))}</div>
          ${colorName ? `<div class="color">${escHtml(colorName.slice(0, 24))}</div>` : ""}
          <div class="brand">LUCERNE BOUTIQUE</div>
          <div class="bc-wrap">${barcodeSvg}</div>
          ${displayPrice ? `
          <div class="price-row">
            ${hasDiscount ? `<span class="price-original">&#8362;${Number(price).toFixed(0)}</span>` : ""}
            <span class="price-main">&#8362;${displayPrice}</span>
          </div>` : ""}
        </div>`;
      })
      .join("");
    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) return;
    w.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>Barcodes</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: #fff; color: #000; }
  .grid { display: flex; flex-wrap: wrap; gap: 0; }

  /* 6cm wide × 4cm tall — identical to the products page labels */
  .label {
    width: 6cm;
    height: 4cm;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 2px 4px;
    border: 0.5px dashed #ccc;
    page-break-inside: avoid;
    break-inside: avoid;
    overflow: visible;
  }
  .pname {
    width: 100%;
    max-width: 100%;
    font-size: 7.5pt;
    line-height: 1.15;
    font-family: "Segoe UI", Tahoma, Arial, sans-serif;
    font-weight: 700;
    color: #000;
    max-height: 2.4em;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    direction: rtl;
    text-align: center;
    margin-bottom: 1px;
  }
  .color {
    font-size: 7pt;
    font-family: "Segoe UI", Tahoma, Arial, sans-serif;
    font-weight: 600;
    color: #000;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-bottom: 1px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  .brand {
    font-size: 7.5pt;
    font-family: Georgia, "Times New Roman", serif;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: #000;
    font-weight: 700;
    margin-bottom: 1px;
    white-space: nowrap;
    text-align: center;
  }
  .bc-wrap {
    width: 100%;
    display: flex;
    justify-content: center;
  }
  .bc-wrap svg {
    width: 90%;
    max-width: 90%;
    max-height: 1.5cm;
  }
  .price-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    margin-top: 1px;
  }
  .price-main {
    font-size: 10.5pt;
    font-family: "Segoe UI", Tahoma, Arial, sans-serif;
    font-weight: 800;
    color: #000;
  }
  .price-original {
    font-size: 7pt;
    font-family: "Segoe UI", Tahoma, Arial, sans-serif;
    color: #000;
    text-decoration: line-through;
  }

  @page { size: auto; margin: 5mm; }
  @media print {
    html, body { margin: 0; }
    .grid { gap: 0; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
    .pname, .brand, .color, .price-main, .price-original { color: #000 !important; }
  }
</style>
</head>
<body>
<div class="grid">${labelsHtml}</div>
</body>
</html>`);
    w.document.close();
    // Give the popup a moment to lay out the embedded SVG/fonts before
    // invoking the browser's print dialog.
    setTimeout(() => {
      w.focus();
      w.print();
    }, 250);
  };

  // One label → print straight away. Several color labels → let the
  // cashier choose which ones to print (all ticked to start with).
  const printProductBarcode = (product: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    const labels = barcodeLabelsFor(product);
    if (labels.length > 1) {
      setBarcodePick({ product, labels, picked: Object.fromEntries(labels.map((l) => [l.key, true])) });
      return;
    }
    printBarcodeLabelsFor(product, labels);
  };

  /* ── Print invoice ───────────────────────────────────────────────── */
  const triggerPrint = (order: CompletedOrder) => {
    const dateStr = format(order.date, "yyyy-MM-dd");
    const timeStr = format(order.date, "hh:mm a");
    const itemsHtml = order.items
      .map(
        (item) => `
      <tr>
        <td class="td-name">${escHtml(item.product.name)}${item.size || item.color ? `<span class="variant">${escHtml([item.size, item.color].filter(Boolean).join(" · "))}</span>` : ""}</td>
        <td class="td-qty" style="direction:ltr;unicode-bidi:isolate;">${item.quantity}</td>
        <td class="td-price" style="direction:ltr;unicode-bidi:isolate;">₪${(item.unitPrice * item.quantity).toFixed(2)}</td>
      </tr>`,
      )
      .join("");
    const isExchangeInvoice = isExchangeOrder(order.note);
    // Whoever sold, employee or admin, in Arabic or English.
    const cashier = (order.sellerName || "").trim();
    const sellerHtml = cashier ? `<div class="cashier">الكاشير: <b><bdi>${escHtml(cashier)}</bdi></b></div>` : "";
    const noteHtml = order.note
      ? `<div class="${isExchangeInvoice ? "order-note exchange-note" : "order-note"}">${escHtml(order.note).replace(/\n/g, "<br>")}</div>`
      : "";
    const splitHtml =
      order.paymentMethod === "split"
        ? `
      <div class="cash-row"><span>نقدي</span><span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">₪${order.cashReceived.toFixed(2)}</span></div>
      <div class="cash-row"><span>بطاقة</span><span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">₪${order.cardReceived.toFixed(2)}</span></div>`
        : "";
    const receiptHtml = `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>${isExchangeInvoice ? "فاتورة تبديل" : "فاتورة"} ${order.offlineNumber ?? `#${order.id}`}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:#fff;color:#1a1a1a;max-width:360px;margin:0 auto;padding:0 20px 20px;font-size:13px}
  .hdr{text-align:center;padding-bottom:18px}.hdr-bar{height:3px;background:linear-gradient(90deg,#e8d5b7,#1a1a1a 40%,#e8d5b7);margin-bottom:6px;border-radius:2px}
  .hdr-logo{font-size:26px;font-weight:800;letter-spacing:8px;text-transform:uppercase;color:#111;line-height:1}
  .hdr-sub{font-size:10px;letter-spacing:5px;text-transform:uppercase;color:#888;margin-top:4px}
  .hdr-city{font-size:11px;color:#aaa;margin-top:6px;letter-spacing:1px}
  .hdr-bar-bottom{height:1px;background:linear-gradient(90deg,transparent,#ccc,transparent);margin-top:14px}
  .meta{display:flex;justify-content:space-between;align-items:center;margin:14px 0;padding:10px 12px;background:#f7f5f2;border-radius:6px}
  .meta-inv{font-size:13px;font-weight:700;color:#111}.meta-date{font-size:11px;color:#666}.meta-time{font-size:10px;color:#aaa}
  .cashier{text-align:right;margin:-6px 0 12px;padding:0 12px;font-size:11px;color:#555}.cashier b{color:#111}
  .exchange-badge{display:flex;align-items:center;justify-content:center;gap:6px;background:#1c3d7a;color:#fff;font-size:12px;font-weight:800;letter-spacing:1px;padding:8px 10px;border-radius:6px;margin-top:12px;text-transform:uppercase}
  .order-note{background:#fffbe6;border:1px solid #ffe58f;border-radius:5px;padding:7px 10px;margin-bottom:12px;font-size:11px;color:#7a6000;white-space:pre-wrap;line-height:1.6}
  .order-note.exchange-note{background:#eef4ff;border:1.5px solid #b6cdfb;color:#1c3d7a;font-size:11px;font-weight:600}
  table{width:100%;border-collapse:collapse;margin-top:4px}thead tr{border-bottom:2px solid #1a1a1a}
  th{padding:7px 6px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#555}
  th:first-child{text-align:right}th:nth-child(2){text-align:center}th:last-child{text-align:left}
  td{padding:9px 6px;vertical-align:top;border-bottom:1px dashed #e0dcd6}
  .td-name{text-align:right;font-size:12px;font-weight:500;line-height:1.4}.td-qty{text-align:center;font-size:12px;color:#555}
  .td-price{text-align:left;font-size:12px;font-weight:600;white-space:nowrap}
  .variant{display:block;font-size:10px;color:#999;margin-top:2px;font-weight:400}
  .totals{margin-top:6px}.totals-row{display:flex;justify-content:space-between;align-items:center;padding:5px 6px;font-size:12px;color:#555}
  .totals-row.discount{color:#cc3333}.totals-divider{height:1px;background:#e0dcd6;margin:4px 0}
  .totals-final{display:flex;justify-content:space-between;align-items:center;padding:12px 6px 10px;border-top:2px solid #1a1a1a;margin-top:2px}
  .totals-final .label{font-size:14px;font-weight:700}.totals-final .amount{font-size:20px;font-weight:800;letter-spacing:-0.5px}
  .cash-row{display:flex;justify-content:space-between;padding:6px 8px;font-size:12px;color:#555;background:#fafaf8;border-radius:4px;margin-top:4px}
  .change-row{display:flex;justify-content:space-between;padding:10px 8px;background:#f0faf0;border:1px solid #c3e6c3;border-radius:6px;margin-top:6px}
  .change-row .label{font-size:13px;font-weight:700;color:#1a6b1a}.change-row .amount{font-size:15px;font-weight:800;color:#1a6b1a}
  .ftr{text-align:center;margin-top:22px;padding-top:16px}.ftr-dots{letter-spacing:3px;color:#ccc;font-size:14px;margin-bottom:10px}
  .ftr-thanks{font-size:14px;font-weight:600;color:#333;margin-bottom:4px}.ftr-brand{font-size:10px;letter-spacing:4px;text-transform:uppercase;color:#bbb}
  .ftr-policy{font-size:10px;color:#888;margin-top:6px;line-height:1.5;border-top:1px dashed #e0dcd6;padding-top:8px}
  .ftr-policy:first-of-type{margin-top:10px}
  .ftr-policy.strong{color:#555;font-weight:700}
  .ftr-policy.exchange-lock{color:#111;font-weight:800;border:1.5px solid #111;border-radius:5px;padding:8px 6px;margin-top:8px}
  .ftr-qr{margin-top:14px;padding-top:12px;border-top:1px dashed #e0dcd6;text-align:center}
  .ftr-qr-title{font-size:13px;font-weight:800;color:#111}
  .ftr-qr-row{display:flex;justify-content:center;align-items:flex-start;gap:3mm;margin-top:6px}
  .ftr-qr-item{flex:1 1 0;min-width:0;max-width:33mm}
  .ftr-qr-code svg{display:block;width:100%;height:auto}
  .ftr-qr-name{font-size:11px;font-weight:700;color:#222;margin-top:3px;line-height:1.4}
  .ftr-qr-url{font-size:10px;font-weight:700;color:#333;margin-top:1px;direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere}
  .inv-barcode{display:flex;justify-content:center;width:100%;margin-top:16px}
  .inv-barcode svg{max-width:100%;height:auto}
  @media print{
    body{min-height:unset}
    @page{size:80mm auto;margin:0 4mm 4mm 4mm}
    /* Force full black ink + bold weight so receipt/thermal printers render everything crisply */
    *{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;color-adjust:exact !important;}
    body,.hdr-logo,.hdr-sub,.hdr-city,.meta-inv,.meta-date,.meta-time,.order-note,
    th,.td-name,.td-qty,.td-price,.variant,
    .totals-row,.totals-row.discount,.totals-final .label,.totals-final .amount,
    .cash-row,.change-row .label,.change-row .amount,
    .ftr-thanks,.ftr-brand,.ftr-policy,.ftr-dots,
    .ftr-qr-title,.ftr-qr-name,.ftr-qr-url{
      color:#000 !important;
      font-weight:700 !important;
      -webkit-text-stroke:0.2px #000;
    }
    .cashier,.cashier b{color:#000 !important;font-weight:700 !important;-webkit-text-stroke:0.2px #000;}
    .hdr-bar,.hdr-bar-bottom,thead tr,table,.totals-final,td,.change-row,.order-note,.ftr-qr{
      border-color:#000 !important;
      background:#fff !important;
    }
    .exchange-badge{
      background:#000 !important;
      color:#fff !important;
      border:1.5px solid #000 !important;
    }
    svg path{fill:#000 !important;}
    .inv-barcode svg text{fill:#000 !important;}
  }
</style></head><body>
<div class="hdr"><div class="hdr-bar"></div><svg style="width:60px;height:46px;margin:0 auto 2px;display:block;" version="1.0" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 393 297"><g transform="translate(0,297) scale(0.1,-0.1)" fill="#000" stroke="#000" stroke-width="6"><path d="M2685 2594 c-179 -27 -296 -59 -490 -136 -259 -103 -609 -284 -965 -501 -126 -77 -160 -104 -160 -124 0 -26 34 -12 158 65 434 269 823 464 1138 571 167 57 252 73 379 75 100 1 115 -1 160 -25 105 -53 147 -157 126 -310 -15 -115 -53 -252 -108 -389 -114 -287 -230 -468 -408 -638 -133 -127 -246 -199 -407 -257 -76 -27 -77 -27 -101 -9 -113 89 -164 123 -242 160 -128 61 -190 76 -342 81 -115 5 -141 3 -201 -16 -114 -34 -167 -103 -125 -159 11 -15 37 -37 59 -49 52 -30 240 -89 334 -105 102 -17 356 -17 449 1 l74 15 49 -55 c67 -75 133 -175 176 -267 33 -70 37 -85 37 -163 0 -78 -2 -89 -27 -122 -16 -20 -53 -48 -85 -64 -55 -27 -64 -28 -198 -28 -145 0 -184 8 -345 66 -194 71 -407 241 -518 414 -151 234 -171 410 -152 1340 4 223 3 256 -13 301 -37 107 -122 196 -225 235 -71 26 -176 37 -187 19 -12 -19 23 -40 64 -40 69 0 161 -41 217 -96 57 -57 104 -160 104 -227 0 -39 -17 -49 -39 -24 -6 8 -35 19 -64 26 -103 23 -199 -28 -248 -133 -59 -124 -18 -252 87 -274 60 -13 151 6 196 40 18 14 37 26 42 27 6 0 10 -131 11 -337 2 -555 40 -725 211 -949 208 -272 589 -458 899 -440 163 10 250 52 298 146 64 128 4 322 -165 534 -32 39 -58 75 -58 80 0 4 10 12 23 17 12 5 56 23 99 40 222 90 465 318 620 583 130 221 234 512 257 716 20 186 -46 322 -179 366 -48 16 -166 26 -215 19z m-1854 -495 c30 -12 55 -50 64 -99 9 -50 -36 -135 -92 -174 -34 -23 -53 -29 -102 -30 -53 -1 -64 2 -87 26 -38 37 -44 107 -14 175 45 104 128 141 231 102z m759 -1010 c92 -23 220 -84 294 -139 100 -73 76 -85 -169 -85 -189 1 -281 15 -424 66 -113 39 -145 59 -149 91 -5 38 38 61 173 92 38 9 200 -6 275 -25z"/></g></svg><div class="hdr-logo">LUCERNE</div><div class="hdr-sub">B O U T I Q U E</div><div class="hdr-city">رام الله</div><div class="hdr-bar-bottom"></div>${isExchangeInvoice ? `<div class="exchange-badge">🔄 فاتورة تبديل &nbsp;·&nbsp; EXCHANGE INVOICE</div>` : ""}</div>
<div class="meta"><div class="meta-inv">${isExchangeInvoice ? "فاتورة تبديل" : "فاتورة"} &nbsp;<span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">${order.offlineNumber ?? `#${order.id}`}</span></div><div style="text-align:left;"><div class="meta-date" style="direction:ltr;unicode-bidi:isolate;">${dateStr}</div><div class="meta-time" style="direction:ltr;unicode-bidi:isolate;">${timeStr}</div></div></div>
${order.offlineNumber ? `<div style="text-align:center;font-size:10px;font-weight:700;border:1.5px dashed #000;border-radius:5px;padding:5px 6px;margin:0 0 10px;">فاتورة مؤقتة — تُعتمد تلقائياً عند عودة الاتصال</div>` : ""}
${sellerHtml}
${noteHtml}
<table><thead><tr><th>المنتج</th><th>الكمية</th><th>المجموع</th></tr></thead><tbody>${itemsHtml}</tbody></table>
<div class="totals">
  ${order.discountAmount > 0 ? `<div class="totals-divider"></div><div class="totals-row"><span>المجموع الفرعي</span><span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">₪${order.subtotal.toFixed(2)}</span></div><div class="totals-row discount"><span>خصم</span><span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">- ₪${order.discountAmount.toFixed(2)}</span></div>` : ""}
  <div class="totals-final"><span class="label">الإجمالي</span><span class="amount" style="direction:ltr;unicode-bidi:isolate;display:inline-block;">₪${order.total.toFixed(2)}</span></div>
  ${splitHtml}
  ${order.paymentMethod === "cash" && order.cashReceived > 0 ? `<div class="cash-row"><span>المبلغ المدفوع</span><span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">₪${order.cashReceived.toFixed(2)}</span></div><div class="change-row"><span class="label">الباقي للزبون</span><span class="amount" style="direction:ltr;unicode-bidi:isolate;display:inline-block;">₪${order.change.toFixed(2)}</span></div>` : ""}
</div>
<div class="inv-barcode">${renderBarcodeSvg(String(order.offlineNumber ?? order.id), { height: 40, width: 1.8, fontSize: 12 })}</div>
<div class="ftr"><div class="ftr-dots">· · · · · · · · · · · ·</div><div class="ftr-thanks">شكراً لتسوقكم</div><div class="ftr-brand">LUCERNE BOUTIQUE</div>${isExchangeInvoice ? `<div class="ftr-policy exchange-lock">أي منتج في فاتورة التبديل هذه لا يمكن تبديله مرة أخرى</div>` : `<div class="ftr-policy strong">يجب إحضار هذه الفاتورة لإتمام أي عملية تبديل</div><div class="ftr-policy">مدة التبديل: يومان (٤٨ ساعة) من تاريخ الشراء فقط</div>`}<div class="ftr-policy">القطع الرسمية لا تُبدَّل &nbsp;·&nbsp; الفساتين لا تُبدَّل &nbsp;·&nbsp; العبايات لا تُبدَّل &nbsp;·&nbsp; لا يوجد إرجاع لجميع القطع</div></div>
<div class="ftr-qr"><div class="ftr-qr-title">امسح الرمز</div><div class="ftr-qr-row"><div class="ftr-qr-item"><div class="ftr-qr-code">${RECEIPT_SITE_QR_SVG}</div><div class="ftr-qr-name">موقعنا الإلكتروني</div><div class="ftr-qr-url">${RECEIPT_SITE_HOST}</div></div><div class="ftr-qr-item"><div class="ftr-qr-code">${RECEIPT_INSTAGRAM_QR_SVG}</div><div class="ftr-qr-name">انستغرام</div><div class="ftr-qr-url">${RECEIPT_INSTAGRAM_NAME}</div></div></div></div>
</body></html>`;

    void printPage(receiptHtml, true);
  };

  /**
   * Prints a page on the till's printer. In the desktop app it goes straight to the printer, with no
   * dialog and no click; a browser shows its own print window. False when it could not be printed (it has been said).
   */
  const printPage = async (html: string, invoiceSaved = false): Promise<boolean> => {
    const electronPOS = (window as any).electronPOS;
    if (electronPOS?.printReceipt) {
      const failed = await electronPOS.printReceipt(html).then((res: any) => (res && res.ok === false ? res.error : null), (err: any) => err || "failed");
      if (failed) toast({ ...describePrintFailure(failed, ar, { invoiceSaved }), variant: "destructive" });
      return !failed;
    }
    const doc = printFrameRef.current?.contentDocument || printFrameRef.current?.contentWindow?.document;
    const win = printFrameRef.current?.contentWindow;
    if (!doc || !win) return false;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      win.focus();
      win.print();
    }, 150);
    return true;
  };

  /* ── The day on paper: everything, the shoes alone, or the other departments alone. `detail`: with every
     piece sold (the cash count of the till's bar) ── */
  const [printingDay, setPrintingDay] = useState(false);
  const { list: takenOut, loading: takenLoading, failed: takenFailed, refetch: refetchWithdrawals } = useWithdrawals();
  const printDay = async (scope: "all" | "shoes" | "other", detail = false) => {
    if (printingDay) return;
    setPrintingDay(true);
    try {
      // What is on the server right now, and what still waits on this device. With no connection it prints what
      // the till already has, and says so.
      const online = (await ensureOnline()) && (await checkConnectionNow()), now = new Date();
      let orders: any[] = allPosOrders, sent = qc.getQueryData<any[]>(["/api/pos/withdrawals"]) ?? [];
      if (online) {
        const late = new Promise<undefined>((r) => setTimeout(r, 6000));
        const [invoices, cash] = await Promise.all([refetchOrders(), refetchWithdrawals()].map((asked: Promise<any>) => Promise.race([asked.then((r) => r.data, () => undefined), late])));
        if (invoices) orders = invoices;
        if (cash) sent = cash;
      }
      const queue = useOfflineQueue.getState(), taken = allTaken(sent, queue.withdrawals);
      // A sale that was sent a moment before the line was cut again is not in the list this till has yet.
      const newest = orders.reduce((most, o) => Math.max(most, Number(o?.id) || 0), 0);
      const waiting = queue.sales.map((sale) => (!online && sale.status === "synced" && (sale.serverOrderId ?? 0) > newest ? { ...sale, status: "pending" as const } : sale));
      const isShoes = (id: number) => { const c = productCategoryById.get(id); return c != null && shoeCategoryIds.has(c); };
      const inScope = scope === "all" ? undefined : scope === "shoes" ? isShoes : (id: number) => !isShoes(id);
      const out = scope === "all" ? taken : [];
      let day = daySummary(orders, waiting, now, out, inScope);
      // Counted after midnight: the drawer is still last night's.
      if (dayIsEmpty(day) && now.getHours() < 6) day = daySummary(orders, waiting, subDays(now, 1), out, inScope);
      if (dayIsEmpty(day)) {
        toast({ title: ar ? "لا توجد مبيعات اليوم بعد" : "No sales today yet" });
        return;
      }
      // The browser cuts a long page itself; the till's printer gets one paper after the other.
      const inApp = !!(window as any).electronPOS?.printReceipt;
      const department = scope === "shoes" ? (ar ? "قسم الأحذية" : "Shoes") : scope === "other" ? (ar ? "باقي الأقسام" : "Other departments") : "";
      const papers = daySummaryPapers(day, { ar, detail, department, offline: !online, ...(detail ? { printedBy: (currentUser?.fullName || "").trim() } : {}), ...(inApp ? {} : { linesOnPaper: Infinity }) });
      for (const html of papers) if (!(await printPage(html))) return;
    } finally {
      setPrintingDay(false);
    }
  };

  /* ── Export to Excel ─────────────────────────────────────────────── */
  const exportToExcel = async () => {
    const rows = posOrders.map((o: any) => ({
      [tx("رقم الفاتورة", "Invoice No.")]: o.id,
      [tx("التاريخ", "Date")]: o.created_at || o.createdAt ? format(new Date(o.created_at || o.createdAt), "yyyy-MM-dd hh:mm a") : "",
      [tx("طريقة الدفع", "Payment method")]: o.payment_method || o.paymentMethod || "",
      [tx("القطع", "Pieces")]: saleOf(o).units,
      [tx("المجموع الفرعي", "Subtotal")]: saleOf(o).gross.toFixed(2),
      [tx("الخصم", "Discount")]: soldDiscount(o).toFixed(2),
      [tx("الإجمالي", "Total")]: saleOf(o).kept.toFixed(2),
      [tx("المُعاد منها", "Returned")]: returnedValue(o).toFixed(2),
      [tx("ملاحظة", "Note")]: o.note || "",
      [tx("المنتجات", "Items")]: (o.items || [])
        .map((i: any) => `${itemName(i.name, i.productId)}×${i.quantity}`)
        .join(", "),
    }));
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(tx("المبيعات", "Sales"));
    if (rows.length > 0) {
      ws.addRow(Object.keys(rows[0]));
      rows.forEach((row) => ws.addRow(Object.values(row)));
    }
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lucerne-pos-${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  /* ── Complete sale ───────────────────────────────────────────────── */
  const completeSale = async () => {
    // A delivery order is paid to the courier later, so nothing is asked at the till: it is
    // saved as cash for the exact total (no "received" amount, no change) and no receipt prints.
    const delivery = isDelivery;
    const paymentMethod = delivery ? ("cash" as const) : paymentMethodChoice;
    const cashAmt = delivery ? cartTotal : cashAmtEntered;
    const changeAmount = delivery ? 0 : changeEntered;
    if (cart.length === 0 || !paymentMethod || completingRef.current) return;
    if (paymentMethod === "cash" && cashAmt < cartTotal) {
      toast({
        title: ar ? "المبلغ المدفوع أقل من الإجمالي" : "Insufficient amount",
        variant: "destructive",
      });
      return;
    }
    if (paymentMethod === "split" && Math.abs(splitTotal - cartTotal) > 0.01) {
      toast({
        title: ar
          ? `مجموع الدفع لا يتطابق مع الإجمالي (₪${cartTotal.toFixed(2)})`
          : `Split amounts must equal ₪${cartTotal.toFixed(2)}`,
        variant: "destructive",
      });
      return;
    }
    completingRef.current = true;
    setCompleting(true);
    // One unique id per sale, sent with the request. If the connection dies mid-request we can't know whether the
    // server saved it, so the sale is retried later with the SAME id: the server then returns the invoice it already
    // made instead of creating a second one.
    const clientRef = newClientRef();
    const saleBody = {
      totalAmount: cartTotal.toFixed(2),
      subtotalAmount: cartSubtotal.toFixed(2),
      discountAmount: discountAmount.toFixed(2),
      paymentMethod,
      note: note || null,
      saleChannel: isDelivery ? "delivery" : "store",
      deliveryRegion: isDelivery ? deliveryRegion || null : null,
      deliveryCity: isDelivery ? deliveryCity.trim() || null : null,
      deliveryCustomer: isDelivery ? deliveryCustomer.trim() || null : null,
      cashAmount:
        paymentMethod === "cash"
          ? cashAmt
          : paymentMethod === "split"
            ? cashAmt
            : null,
      cardAmount:
        paymentMethod === "card"
          ? cartTotal
          : paymentMethod === "split"
            ? cardAmt
            : null,
      items: cart.map((i) => ({
        productId: i.product.id,
        name: i.product.name,
        barcode: (i.product as any).barcode || null,
        quantity: i.quantity,
        price: i.unitPrice.toFixed(2),
        size: i.size,
        color: i.color,
        newSize: i.isNewSize || undefined,
      })),
    };

    // Finish the sale on screen: receipt dialog, customer display, cleared cart, print. Used for normal sales AND
    // for sales saved on this device (those carry a temporary OFF- invoice number).
    const finalizeSale = (order: any, offlineNumber?: string) => {
      const finished: CompletedOrder = {
        id: order.id ?? 0,
        offlineNumber,
        items: [...cart],
        subtotal: cartSubtotal,
        discountAmount,
        total: cartTotal,
        date: new Date(),
        // 0 for a delivery order: nobody handed cash over, so no "received / change" lines.
        cashReceived: delivery ? 0 : cashAmt,
        cardReceived: delivery ? 0 : cardAmt,
        change: changeAmount,
        paymentMethod,
        note,
        isDelivery: delivery,
        sellerName:
          getPosOrderSellerName(order) ||
          (currentUser?.fullName || "").trim() ||
          undefined,
      };
      soldCart.current = cart;
      setCompletedOrder(finished);
      setPhoneSide("products");
      /* Broadcast completion to customer screen */
      try {
        const completedPayload = {
          items: finished.items.map((i) => ({
            productName: (i.product as any).nameEn || i.product.name,
            productNameAr: (i.product as any).nameAr || i.product.name,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            size: i.size,
            color: i.color,
            image: getProductImage(i.product, i.color),
          })),
          subtotal: finished.subtotal,
          discountAmount: finished.discountAmount,
          total: finished.total,
          received: finished.change > 0 ? finished.cashReceived : undefined,
          change: finished.change > 0 ? finished.change : undefined,
          completed: true,
          currency: "₪",
        };
        justSold.current = true;
        posChannel.current?.postMessage({ type: "CART_UPDATE", payload: completedPayload });
        localStorage.setItem("lucerne_pos_cart", JSON.stringify(completedPayload));
      } catch {}
      setCart([]);
      setDiscountValue("");
      setNote("");
      setIsDelivery(false);
    setDeliveryRegion("");
    setDeliveryCity("");
    setDeliveryCustomer("");
      setPaymentMethod(null);
      setCashReceived("");
      setCardReceived("");
      // On this till's list at once, whatever the connection does next.
      if (order.id) qc.setQueryData<any[]>(["/api/pos/orders"], (list) => (list && !list.some((o) => o.id === order.id) ? [order, ...list] : list));
      qc.invalidateQueries({ queryKey: ["/api/products"] });
      qc.invalidateQueries({ queryKey: ["/api/pos/orders"] });
      qc.invalidateQueries({ queryKey: ["/api/stats"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/low-stock"] });
      setDone({
        id: Date.now(),
        title: delivery ? (ar ? "تم تسجيل طلب التوصيل" : "Delivery order saved") : ar ? "تم البيع" : "Sale done",
        number: offlineNumber ?? `#${order.id}`,
        change: changeAmount,
        note: [
          paymentMethod === "card" ? (ar ? "مدفوعة بالبطاقة." : "Paid by card.") : "",
          paymentMethod === "split" ? (ar ? `نقدي ₪${cashAmt.toFixed(2)} وبطاقة ₪${cardAmt.toFixed(2)}.` : `Cash ₪${cashAmt.toFixed(2)} and card ₪${cardAmt.toFixed(2)}.`) : "",
          offlineNumber ? (ar ? "لا يوجد اتصال: حُفظت على الجهاز وستُرسل تلقائياً عند عودته." : "No connection: saved on this device, it uploads by itself when it is back.") : "",
        ].filter(Boolean).join(" ") || undefined,
      });
      // Delivery orders are packed, not handed over the counter: no receipt is printed.
      if (autoPrint && !delivery) triggerPrint(finished);
      barcodeRef.current?.focus();
    };

    // Save the sale on THIS device to upload later. Returns false only if even that failed.
    const saveOffline = async (): Promise<boolean> => {
      try {
        const sale = await enqueueSale({
          clientRef,
          payload: saleBody,
          total: cartTotal,
          sellerId: currentUser?.id,
          sellerName: (currentUser?.fullName || "").trim() || undefined,
        });
        finalizeSale({ id: 0 }, sale.offlineNumber);
        return true;
      } catch {
        return false;
      }
    };

    try {
      // No connection → keep the sale on this device (with a temporary invoice number) instead of refusing it.
      if (!(await ensureOnline())) {
        if (await saveOffline()) return;
        toast({
          title: ar ? "لا يوجد اتصال بالإنترنت" : "No internet connection",
          description: ar
            ? "تعذّر حفظ البيع على هذا الجهاز. السلة محفوظة كما هي، أعد المحاولة."
            : "The sale could not be saved on this device. Your cart is kept as it is, so try again.",
          variant: "destructive",
        });
        return;
      }
      const res = await fetch("/api/pos/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        // A weak connection must never leave the cashier stuck on a spinner.
        signal: timeoutSignal(30000),
        body: JSON.stringify({ ...saleBody, clientRef }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const stockError = res.status === 409;
        toast({
          title: stockError
            ? (ar ? "مخزون غير كافٍ" : "Out of Stock")
            : (ar ? "فشل في إتمام البيع" : "Sale failed"),
          description:
            body.message === "split_mismatch"
              ? (ar ? `يجب أن يساوي مجموع النقدي والبطاقة ₪${cartTotal.toFixed(2)}.` : `Cash and card must add up to ₪${cartTotal.toFixed(2)}.`)
              : body.message || undefined,
          variant: "destructive",
        });
        if (body.message === "price_changed") qc.invalidateQueries({ queryKey: ["/api/products"] });
        if (stockError) {
          qc.invalidateQueries({ queryKey: ["/api/products"] });
          /* Reconcile the cart against real, fresh stock so the cashier can
             immediately press Complete Sale again with what's available
             (e.g. a website customer bought the piece a second ago). */
          try {
            const fres = await fetch("/api/products", { cache: "no-store", credentials: "include" });
            if (fres.ok) {
              const fdata = await fres.json();
              const list: any[] = Array.isArray(fdata) ? fdata : (fdata?.data ?? []);
              const byId = new Map(list.map((pr: any) => [pr.id, pr]));
              const availFor = (pr: any, size?: string, color?: string): number => {
                if (!pr) return 0;
                const cvs: any[] = pr.colorVariants || [];
                if (cvs.length > 0 && color) {
                  const cv = cvs.find((c: any) => c.name === color);
                  if (!cv) return 0;
                  const inv = cv.sizeInventory || {};
                  if (size) return Math.max(0, Number(inv[size] ?? 0));
                  return Object.values(inv).reduce((t: number, q: any) => t + (Number(q) || 0), 0);
                }
                const inv = pr.sizeInventory || {};
                if (size && inv[size] !== undefined) return Math.max(0, Number(inv[size] ?? 0));
                return Math.max(0, Number(pr.stockQuantity ?? 0));
              };
              const removed: string[] = [];
              const reduced: string[] = [];
              setCart((prev) => {
                const next: typeof prev = [];
                const used = new Map<string, number>();
                for (const item of prev) {
                  const key = `${item.product.id}|${item.size || ""}|${item.color || ""}`;
                  const already = used.get(key) || 0;
                  const avail = availFor(byId.get(item.product.id), item.size, item.color) - already;
                  if (avail <= 0) {
                    removed.push(pName(item.product));
                    continue;
                  }
                  const q = Math.min(item.quantity, avail);
                  if (q < item.quantity) reduced.push(`${pName(item.product)} ×${q}`);
                  used.set(key, already + q);
                  next.push({ ...item, quantity: q });
                }
                return next;
              });
              if (removed.length > 0 || reduced.length > 0) {
                toast({
                  title: ar ? "تم تحديث السلة حسب المخزون الفعلي" : "Cart updated to real stock",
                  description: [
                    removed.length > 0 ? (ar ? `أزيل: ${removed.join("، ")}` : `Removed: ${removed.join(", ")}`) : "",
                    reduced.length > 0 ? (ar ? `عُدّل: ${reduced.join("، ")}` : `Adjusted: ${reduced.join(", ")}`) : "",
                  ].filter(Boolean).join(" — "),
                });
              }
            }
          } catch {}
        }
        return;
      }
      const order = await res.json();
      finalizeSale(order);
    } catch (err: any) {
      if (isNetworkError(err) || isTimeoutError(err)) {
      // The request was sent but we never got an answer, so the sale may or may not have been saved. That is safe:
      // we keep it on this device and upload it again with the same id — if the server did save it, the upload just
      // returns that invoice instead of creating a duplicate.
      if (!(await saveOffline())) {
      toast({
      title: ar ? "انقطع الاتصال أثناء إتمام البيع" : "Connection lost while completing the sale",
      description: ar
      ? "لا نعرف إن كانت الفاتورة قد حُفظت. افتح سجل الفواتير وتأكد قبل إعادة المحاولة حتى لا تتكرر."
      : "We can't tell if the invoice was saved. Check the invoice log before trying again so it isn't duplicated.",
      variant: "destructive",
      });
      }
      } else {
        toast({
          title: ar ? "خطأ في الاتصال" : "Connection error",
          description: err?.message,
          variant: "destructive",
        });
      }
    } finally {
      completingRef.current = false;
      setCompleting(false);
    }
  };

  /** Enter after what the customer gave ends the sale, as the button does. */
  const payOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const entered = e.currentTarget.value;
    if (!/^\d{7,}$/.test(entered)) return void completeSale();
    // A long number is no money: it is a barcode, from a scanner too slow to be told from a person.
    setCashReceived("");
    setCardReceived("");
    toScanner();
    processBarcode(entered);
  };

  /* ── Return/Refund ───────────────────────────────────────────────── */
  const searchReturn = useCallback(async (codeOverride?: string) => {
    const code = normalizeArabicDigits(codeOverride ?? returnSearch).replace(/#/g, "").trim();
    if (!code) return;
    stopInvoiceLookup();
    const lookup = invoiceLookup.current;
    try {
      const res = await fetch(`/api/pos/orders/${encodeURIComponent(code)}`, { credentials: "include" });
      const order = await res.json().catch(() => null);
      if (lookup !== invoiceLookup.current) return;
      if (!res.ok || !order?.id) {
        toast({ title: ar ? "الفاتورة غير موجودة" : "Invoice not found", description: ar ? `لا توجد فاتورة بالرقم ${code}` : `There is no invoice ${code}`, variant: "destructive" });
        return;
      }
      if (isPosCancelled(order)) {
        toast({ title: ar ? `أُعيدت الفاتورة #${order.id} سابقاً` : `Invoice #${order.id} came back before`, description: ar ? "أُعيدت جميع قطعها إلى المخزون." : "All its pieces are back in stock.", variant: "destructive" });
        return;
      }
      if (hasExchangeInvoice(order)) {
        toast({ title: ar ? `الفاتورة #${order.id} عليها تبديل قديم` : `Invoice #${order.id} has an old exchange`, description: ar ? "تم التبديل بفاتورة أخرى، لذلك لا يمكن إرجاعها من هنا." : "It was made on a second invoice, so it can't be returned here.", variant: "destructive" });
        return;
      }
      setReturnMode(false);
      setReturnSearch("");
      setPieceReturn(order);
    } catch (err: any) {
      if (lookup !== invoiceLookup.current) return;
      toast({ title: ar ? "تعذّر البحث" : "The search didn't work", description: isNetworkError(err) ? (ar ? "لا يوجد اتصال بالإنترنت. أعد المحاولة عند عودته." : "No connection. Try again when it is back.") : err?.message, variant: "destructive" });
    }
  }, [returnSearch, ar, toast, stopInvoiceLookup]);

  /* ── Exchange ────────────────────────────────────────────────────── */
  const EXCHANGE_DAYS_LIMIT = 2;
  const DRESSES_CATEGORY_ID = 1;

  const isExchangeExpired = (order: any): boolean => {
    const orderDate = new Date(order.created_at || order.createdAt || "");
    const diffMs = Date.now() - orderDate.getTime();
    return diffMs > EXCHANGE_DAYS_LIMIT * 86400000;
  };

  const getItemCategoryId = (item: any): number | null => {
    const p = (products as Product[]).find((pr) => pr.id === item.productId);
    return p ? p.categoryId : null;
  };

  const searchExchange = useCallback(async (codeOverride?: string, quiet = false) => {
    const code = normalizeArabicDigits(codeOverride ?? exchangeSearch).replace(/#/g, "").trim();
    if (!code) return;
    stopInvoiceLookup();
    const lookup = invoiceLookup.current;
    try {
      const res = await fetch(`/api/pos/orders/${encodeURIComponent(code)}`, { credentials: "include" });
      const order = await res.json().catch(() => null);
      if (lookup !== invoiceLookup.current) return;
      if (!res.ok || !order?.id) {
        if (!quiet) toast({ title: ar ? "الفاتورة غير موجودة" : "Invoice not found", description: ar ? `لا توجد فاتورة بالرقم ${code}` : `There is no invoice ${code}`, variant: "destructive" });
        return;
      }
      if (isPosCancelled(order)) {
        toast({ title: ar ? `أُعيدت الفاتورة #${order.id}` : `Invoice #${order.id} came back`, description: ar ? "أُعيدت جميع قطعها إلى المتجر، ولا يوجد ما يمكن تبديله منها." : "All its pieces came back to the shop, so there is nothing to exchange.", variant: "destructive" });
        return;
      }
      // The invoice was asked for (not found while she still types its number): the keyboard makes way for its pieces,
      // and the field is ready for another number.
      if (!quiet) {
        exchangeSearchRef.current?.blur();
        setExchangeSearch("");
      }
      setExchangeOrder(order);
      setExchangeSwapBase(Array.isArray(order.swapHistory ?? order.swap_history) ? (order.swapHistory ?? order.swap_history).length : 0);
      setExchangeOverride(false);
      setDressOverrideItems(new Set());
    } catch (err: any) {
      if (lookup !== invoiceLookup.current) return;
      toast({ title: ar ? "تعذّر البحث" : "The search didn't work", description: isNetworkError(err) ? (ar ? "لا يوجد اتصال بالإنترنت. أعد المحاولة عند عودته." : "No connection. Try again when it is back.") : err?.message, variant: "destructive" });
    }
  }, [exchangeSearch, ar, toast, stopInvoiceLookup]);

  /* ── The barcode scanner ─────────────────────────────────────────────
     A scan is read wherever the cursor is (lib/scanner.ts) and goes where it belongs:
      - in the exchange or the returns window it is a printed invoice's: that invoice opens;
      - over the invoices too, and a product's barcode finds the invoices it is on;
      - otherwise the piece goes on the invoice.
     The windows that change an invoice (its exchange, its correction) read their own. */
  useScanned(
    (code) => {
      // The pieces that came back, the cash taken out: they read no barcode, and none goes to the till behind them.
      if (swapOpenRef.current) return;
      if (exchangeMode) {
        // With an invoice open, another one's barcode opens that one. A product's is for the window of its exchange.
        if (!exchangeOrder || code.length < 8 || !findByBarcode(products, code)) void searchExchange(code);
      } else if (returnMode) {
        void searchReturn(code);
      } else if (activeTab !== "pos") {
        openInvoiceByCode(code);
      } else {
        dropCode();
        toScanner();
        processBarcode(code);
      }
    },
    {
      // The statistics page has fields of its own: a scan is read there from the search of the invoices, or from none.
      takes: (field) => activeTab !== "dashboard" || exchangeMode || returnMode || !field || field.dataset.codes !== undefined,
      // The shop's first invoices have one or two digits. They are read too, but not where something is typed: the last
      // digit pressed there is no scan.
      shortest: (field) => (!field && !swapOpenRef.current && (exchangeMode || returnMode || activeTab !== "pos") ? 1 : 3),
    },
  );

  /* ── Dashboard computed ──────────────────────────────────────────── */
  // Local calendar date, not UTC (toISOString()) — see printShiftSummary
  // for why: UTC-based day boundaries can misattribute orders placed near
  // local midnight to the wrong day depending on server timezone.
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const todayOrders = posOrders.filter((o: any) => {
    const raw = o.created_at || o.createdAt;
    return !!raw && format(new Date(raw), "yyyy-MM-dd") === todayStr;
  });
  const todayRevenue = todayOrders.reduce(
    (s: number, o: any) => s + saleOf(o).kept,
    0,
  );
  const totalRevenue = posOrders.reduce(
    (s: number, o: any) => s + saleOf(o).kept,
    0,
  );

  // A search looks through every invoice, whatever day filter is on (an invoice scanned or
  // looked up by its customer is usually not from today).
  // What is typed above the invoice lists, or scanned from a printed invoice.
  const invoiceSearch = invoiceQuery.trim().replace(/^#+/, "").trim();
  const filteredOrders = useMemo(() => {
    // Smart search: the invoice number first ("30" shows #30 before #300; "#30" only #30), then words in
    // any order from the customer, city, pieces and barcodes — with Arabic spelling variants and small typos.
    if (invoiceSearch)
      return smartSearch(allPosOrders, invoiceQuery, (o: any) => {
        const items: any[] = Array.isArray(o.items) ? o.items : [];
        const offline = o.offlineNumber ?? o.offline_number;
        return {
          ids: [o.id, offline],
          text: [
            o.deliveryCustomer ?? o.delivery_customer, o.deliveryCity ?? o.delivery_city, offline,
            ...items.flatMap((it) => [it?.name, it?.barcode, it?.size, it?.color]),
          ],
        };
      });
    return allPosOrders.filter((o: any) =>
      orderMatchesPosDateFilter(o, dateFilter, todayStr, customDateRange),
    );
  }, [allPosOrders, dateFilter, todayStr, customDateRange, invoiceSearch, invoiceQuery]);

  /** An invoice's number read from its barcode opens it; anything else is looked for in the list. */
  const openInvoiceByCode = (typed: string) => {
    const code = normalizeArabicDigits(typed).replace(/#/g, "").trim();
    // The keyboard makes way for what was found.
    (document.activeElement as HTMLElement | null)?.blur();
    if (!code) return;
    const isIt = (o: any) => String(o.id) === code || String(o.offlineNumber ?? o.offline_number ?? "").toUpperCase() === code.toUpperCase();
    const open = (order: any) => {
      setInvoiceQuery("");
      setExpandedOrder(order);
    };
    const found = allPosOrders.find(isIt);
    if (found) return open(found);
    setInvoiceQuery(code);
    // Sold on another screen since the list was read: it is read again.
    if (/^\d{1,7}$/.test(code)) void refetchOrders().then(({ data }) => { const now = data?.find(isIt); if (now) open(now); });
  };

  // The POS month by month: cash and card taken in the shop, and the delivery orders (paid to
  // the courier) on their own, so the three add up to the month's total. Newest month first.
  const [monthsOpen, setMonthsOpen] = useState(false);
  // From a product's sales window: show that invoice in the invoice list (search by its number).
  const openInvoiceFromSales = (invoiceId: number) => {
    setPickerProduct(null);
    setActiveTab("dashboard");
    setInvoiceQuery(String(invoiceId));
    setTimeout(() => {
      document.querySelector('[data-testid="input-invoice-search"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 250);
  };
  // Profit is the admin's: same rule as the sales report, worked out on the server.
  const { data: posProfit } = useQuery<{
    today: number;
    monthly: Record<string, number>;
    monthlyShoes?: Record<string, number>;
    monthlyOther?: Record<string, number>;
  }>({
    queryKey: ["/api/admin/pos-profit", posOrders.length],
    queryFn: async () => {
      const res = await fetch("/api/admin/pos-profit?refresh=1", { credentials: "include" });
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
    enabled: isAdmin && activeTab === "dashboard",
    staleTime: 30_000,
  });

  const posMonthlyRows = useMemo(() => {
    const months = new Map<string, { cash: number; card: number; delivery: number; deliveryOrders: number; cancelled: number }>();
    for (const o of allPosOrders as any[]) {
      const raw = o.createdAt || o.created_at;
      const when = raw ? new Date(raw) : null;
      if (!when || Number.isNaN(when.getTime())) continue;
      const key = format(when, "yyyy-MM");
      const row = months.get(key) ?? { cash: 0, card: 0, delivery: 0, deliveryOrders: 0, cancelled: 0 };
      if (isPosCancelled(o)) {
        // Only counted, so the month tells how many invoices came back.
        row.cancelled += 1;
      } else if ((o.saleChannel ?? o.sale_channel) === "delivery") {
        row.delivery += saleOf(o).kept;
        row.deliveryOrders += 1;
      } else {
        const paid = getPosOrderPaymentSplit(o);
        row.cash += paid.cash;
        row.card += paid.card;
      }
      months.set(key, row);
    }
    return Array.from(months.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .slice(0, 12)
      .map(([month, row]) => ({ month, ...row, total: row.cash + row.card + row.delivery }));
  }, [allPosOrders]);

  /* ── Shoes vs. everything-else classification ────────────────────────
     The shop runs two separate cash registers — one for shoes, one for
     every other category — so invoices need to be split the same way.
     Orders only store productId per line item (no categoryId snapshot),
     so classification is done by looking each line item's product up in
     the already-loaded product list and checking its category. */
  const shoeCategoryIds = useMemo(() => {
    const ids = new Set<number>();
    (categories || []).forEach((c: any) => {
      const name = (c.name || "").toLowerCase();
      const nameAr = c.nameAr || "";
      if (
        name.includes("shoe") ||
        nameAr.includes("حذاء") ||
        nameAr.includes("أحذية") ||
        nameAr.includes("شوز")
      ) {
        ids.add(c.id);
      }
    });
    if (ids.size === 0) ids.add(4); // conventional fallback: Shoes = category id 4
    return ids;
  }, [categories]);

  const productCategoryById = useMemo(() => {
    const m = new Map<number, number>();
    (products || []).forEach((p: any) => {
      if (p.id != null) m.set(p.id, p.categoryId);
    });
    return m;
  }, [products]);

  const isShoesOrder = useCallback(
    (order: any): boolean =>
      orderHasShoeItems(order, shoeCategoryIds, productCategoryById),
    [productCategoryById, shoeCategoryIds],
  );
  const isOtherCategoriesOrder = useCallback(
    (order: any): boolean =>
      orderHasNonShoeItems(order, shoeCategoryIds, productCategoryById),
    [productCategoryById, shoeCategoryIds],
  );

  const shoesOrders = useMemo(
    () => filteredOrders.filter((o: any) => isShoesOrder(o)),
    [filteredOrders, isShoesOrder],
  );
  const otherOrders = useMemo(
    () => filteredOrders.filter((o: any) => isOtherCategoriesOrder(o)),
    [filteredOrders, isOtherCategoriesOrder],
  );

  // The monthly table can be narrowed to one register: shoes alone, or every other category
  // alone. An invoice with pieces from both gives each register its own share of the money,
  // the same way the two invoice lists do.
  const [monthsScope, setMonthsScope] = useState<"all" | "shoes" | "other">("all");
  const posMonthlyShownRows = useMemo(() => {
    if (monthsScope === "all") return posMonthlyRows;
    const months = new Map<string, { cash: number; card: number; delivery: number; deliveryOrders: number; cancelled: number }>();
    for (const o of allPosOrders as any[]) {
      const hasShoes = orderHasShoeItems(o, shoeCategoryIds, productCategoryById);
      // an invoice with no pieces listed goes with "other", the same place its money goes
      const inScope = monthsScope === "shoes" ? hasShoes : !hasShoes || orderHasNonShoeItems(o, shoeCategoryIds, productCategoryById);
      if (!inScope) continue;
      const raw = o.createdAt || o.created_at;
      const when = raw ? new Date(raw) : null;
      if (!when || Number.isNaN(when.getTime())) continue;
      const key = format(when, "yyyy-MM");
      const row = months.get(key) ?? { cash: 0, card: 0, delivery: 0, deliveryOrders: 0, cancelled: 0 };
      const amount = getPosOrderScopedRevenue(o, monthsScope, shoeCategoryIds, productCategoryById);
      if (isPosCancelled(o)) {
        row.cancelled += 1;
      } else if ((o.saleChannel ?? o.sale_channel) === "delivery") {
        row.delivery += amount;
        row.deliveryOrders += 1;
      } else {
        const paid = getPosOrderPaymentSplit(o);
        const share = amount / Math.max(saleOf(o).kept, 0.01);
        row.cash += paid.cash * share;
        row.card += paid.card * share;
      }
      months.set(key, row);
    }
    // the same months as the full table, so a month with nothing in this register shows zeros
    return posMonthlyRows.map((m) => {
      const row = months.get(m.month) ?? { cash: 0, card: 0, delivery: 0, deliveryOrders: 0, cancelled: 0 };
      return { month: m.month, ...row, total: row.cash + row.card + row.delivery };
    });
  }, [monthsScope, posMonthlyRows, allPosOrders, shoeCategoryIds, productCategoryById]);
  const posMonthlyProfit =
    monthsScope === "shoes" ? posProfit?.monthlyShoes : monthsScope === "other" ? posProfit?.monthlyOther : posProfit?.monthly;

  const [allPaymentFilter, setAllPaymentFilter] = useState<PosPaymentFilter>("all");
  const [shoesPaymentFilter, setShoesPaymentFilter] = useState<PosPaymentFilter>("all");
  const [otherPaymentFilter, setOtherPaymentFilter] = useState<PosPaymentFilter>("all");
  // Which per-register invoices the admin is currently looking at — the
  // shoes and "everything else" registers now share one list, switched
  // via the two icon tabs instead of always showing both stacked.
  const [invoiceCategoryTab, setInvoiceCategoryTab] = useState<
    "shoes" | "other"
  >("shoes");

  const chartData = useMemo(() => {
    if (chartView === "today") {
      const hours = Array.from({ length: 24 }, (_, h) => ({
        label: `${h}:00`,
        revenue: 0,
      }));
      todayOrders.forEach((o: any) => {
        const h = new Date(o.created_at || o.createdAt || "").getHours();
        if (!Number.isInteger(h) || h < 0 || h > 23) return; // guard NaN
        hours[h].revenue += saleOf(o).kept;
      });
      return hours
        .filter((h) => h.revenue > 0 || true)
        .map((h) => ({ ...h, revenue: parseFloat(h.revenue.toFixed(2)) }));
    } else {
      const days: Record<string, number> = {};
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        days[format(d, "yyyy-MM-dd")] = 0;
      }
      posOrders.forEach((o: any) => {
        const raw = o.created_at || o.createdAt;
        if (!raw) return;
        const ds = format(new Date(raw), "yyyy-MM-dd");
        if (ds in days) days[ds] += saleOf(o).kept;
      });
      return Object.entries(days).map(([date, revenue]) => ({
        label: format(new Date(date), "MM-dd"),
        revenue: parseFloat(revenue.toFixed(2)),
      }));
    }
  }, [chartView, todayOrders, posOrders, ar]);

  /* ── Picker state ──────────────────────────────────────────────── */
  const pickerVariant = pickerProduct
    ? ((pickerProduct.colorVariants as ColorVariant[] | undefined) || []).find(
        (c) => c.name === pickerColor,
      )
    : null;
  const pickerSizes = sortSizes(
    pickerVariant ? pickerVariant.sizes : (pickerProduct?.sizes as string[]) || []
  );
  // Sizes the product doesn't have configured for this color yet — shown
  // as a distinct "not in inventory" hint row so the cashier can still
  // sell one if a customer asks for it.
  const pickerHintSizes = getPosSizeHints(pickerSizes);
  const pickerSizeInv = pickerVariant
    ? pickerVariant.sizeInventory
    : (pickerProduct?.sizeInventory as Record<string, number>) || {};
  const pickerAvail = pickerProduct
    ? pickerIsHintSize
      ? POS_NEW_SIZE_MAX_QTY
      : pickerSize
        ? getAvailableStock(pickerProduct, pickerSize, pickerColor || undefined)
        : pickerSizes.length === 0
          ? getAvailableStock(pickerProduct, undefined, pickerColor || undefined)
          : 0
    : 0;

  /* ══════════════════════════════════════════════════════════════════ */
  cardActionsRef.current = { open: (p) => openPicker(p), barcode: printProductBarcode };

  // The returns window lists the latest deliveries: they print no receipt, so there is no number to scan.
  const returnableDeliveries = useMemo(
    () => (returnMode ? posOrders.filter((o: any) => isDeliverySale(o) && !hasExchangeInvoice(o)).slice(0, 40) : []),
    [returnMode, posOrders],
  );

  /* The till's buttons, once: a row on both sides of the logo from tablets up, a sheet of tiles on phones. */
  const posTools: PosTool[] = [
    {
      key: "fullscreen",
      label: mobileOS ? (ar ? "قائمة الإدارة" : "Admin menu") : posFullscreen ? (ar ? "تصغير" : "Minimize") : ar ? "ملء الشاشة" : "Fullscreen",
      icon: mobileOS ? Menu : posFullscreen ? Minimize2 : Maximize2,
      onClick: mobileOS ? () => setAdminMenu(true) : toggleFullscreen,
      look: posFullscreen && !mobileOS ? "on" : "plain",
      testId: "button-pos-fullscreen-toggle",
      // The till app (pos-electron) reads this title: "تصغير" in it means the till is already large.
      title: mobileOS ? undefined : posFullscreen ? "تصغير الشاشة · Exit fullscreen" : "فتح بملء الشاشة · Open fullscreen",
    },
    ...(!isEmployee && !mobileOS
      ? [{
          key: "customer",
          label: ar ? "شاشة الزبون" : "Customer Screen",
          icon: Monitor,
          onClick: openCustomerDisplay,
          look: customerScreenBlocked ? ("purpleOn" as const) : ("purple" as const),
          testId: "button-customer-screen",
          title: ar ? "فتح شاشة الزبون في نافذة جديدة" : "Open customer display",
        }]
      : []),
    // Returns are the admin's; employees sell and do exchanges.
    ...(!isEmployee
      ? [{ key: "returns", label: ar ? "مرتجعات" : "Returns", icon: Undo2, onClick: () => setReturnMode(true), look: "orange" as const, testId: "button-return-mode" }]
      : []),
    { key: "exchange", label: ar ? "تبديل" : "Exchange", icon: ArrowLeftRight, onClick: () => setExchangeMode(true), look: "blue", testId: "button-exchange-mode" },
    // The drawer is counted at the end of the day, by the employee or the admin: everything sold today, and the cash it should hold.
    {
      key: "cashcount",
      label: ar ? "جرد الصندوق" : "Cash count",
      icon: Banknote,
      onClick: () => void printDay("all", true),
      look: "green",
      testId: "button-cash-count",
      title: ar ? "طباعة فواتير اليوم والسحوبات والمبلغ المفترض وجوده في الدرج" : "Prints today's invoices, the cash taken out and what should be in the drawer",
    },
    { key: "withdraw", label: ar ? "سحوبات" : "Withdrawals", icon: HandCoins, onClick: () => setCashOpen(true), look: "rose", testId: "button-withdrawals" },
    {
      key: "print",
      label: autoPrint ? (ar ? "طباعة تلقائية ✓" : "Auto-print ✓") : ar ? "طباعة يدوية" : "Manual print",
      icon: Printer,
      onClick: () => setAutoPrint((v) => !v),
      look: autoPrint ? "on" : "plain",
      stays: true,
      testId: "button-auto-print-toggle",
    },
    // A phone or a tablet has its own keyboard.
    ...(!mobileOS
      ? [{
          key: "keyboard",
          label: oskEnabled ? (ar ? "لوحة مفاتيح ✓" : "Keyboard ✓") : ar ? "لوحة مفاتيح ✕" : "Keyboard off",
          icon: Keyboard,
          onClick: () => setOskEnabledPersist(!oskEnabled),
          look: oskEnabled ? ("on" as const) : ("plain" as const),
          stays: true,
          testId: "button-osk-toggle",
          title: ar ? "لوحة مفاتيح على الشاشة عند لمس أي حقل" : "On-screen keyboard on any field tap",
        }]
      : []),
    ...(reportsPageEnabled && activeTab === "pos"
      ? [{ key: "dashboard", label: ar ? "الإحصائيات" : "Dashboard", icon: BarChart3, onClick: () => setActiveTab("dashboard"), look: "plain" as const, testId: "button-toggle-dashboard" }]
      : []),
  ];

  const posToolButton = (tool: PosTool) => (
    <button
      key={tool.key}
      type="button"
      onClick={tool.onClick}
      title={tool.title}
      className={`hidden h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-[13px] font-semibold transition-colors active:scale-[0.98] md:flex xl:h-11 2xl:px-3.5 ${POS_TOOL_LOOK[tool.look]}`}
      data-testid={tool.testId}
    >
      <tool.icon className="h-4 w-4 shrink-0" />
      {tool.label}
    </button>
  );

  return (
    <AdminLayout fullscreen={posFullscreen} menuOpen={adminMenu} onMenuClose={() => setAdminMenu(false)}>
      {/* Full screen: the header keeps its height and the sale takes all the rest, on any screen. */}
      <div className={posFullscreen ? "flex h-full flex-col" : `flex flex-col ${activeTab === "pos" ? "short:-my-4 short:xl:-my-5" : ""}`}>
      {customerScreenBlocked && !isEmployee && (
        <div
          role="button"
          onClick={openCustomerDisplay}
          className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-purple-200 bg-purple-50 px-4 py-2.5 text-sm text-purple-800 cursor-pointer hover:bg-purple-100 dark:bg-purple-950/20 dark:border-purple-800 dark:text-purple-300 dark:hover:bg-purple-950/40 transition-colors"
          data-testid="banner-customer-screen-blocked"
        >
          <span className="flex items-center gap-2">
            <Monitor className="w-4 h-4 shrink-0" />
            {ar
              ? "المتصفح منع فتح شاشة الزبون تلقائياً — اضغط هنا لفتحها بملء الشاشة"
              : "Your browser blocked the customer display from opening automatically — click here to open it full-size"}
          </span>
          <span className="text-xs font-semibold underline shrink-0">
            {ar ? "فتح الآن" : "Open now"}
          </span>
        </div>
      )}
      {/* ── Header: the shop's logo in the middle, the till's buttons on both sides of it.
             With the admin's menu open the logo is in the middle of the bar above, so only the buttons are here. ── */}
      <h1 className="sr-only">{ar ? "نقطة البيع" : "Point of Sale"}</h1>
      <header
        className={`mb-3 shrink-0 ${posFullscreen ? "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5 border-b border-border pb-2.5 sm:gap-4 sm:pb-3 2xl:gap-6" : "flex items-center justify-center gap-2"}`}
        data-testid="pos-header"
      >
        {/* From tablets up: every button in sight, tall enough for a finger. On a phone: the exchange at hand, the rest one tap away */}
        <div className={posFullscreen ? "flex min-w-0 flex-wrap items-center gap-2" : "contents"}>
          {(posFullscreen ? posTools.slice(0, Math.ceil(posTools.length / 2)) : posTools).map(posToolButton)}
          <button
            type="button"
            onClick={() => setExchangeMode(true)}
            className={`flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-[13px] font-semibold md:hidden ${posFullscreen ? "" : "flex-1"} ${POS_TOOL_LOOK.blue}`}
            data-testid="button-exchange-mode-phone"
          >
            <ArrowLeftRight className="h-4 w-4" />
            {ar ? "تبديل" : "Exchange"}
          </button>
        </div>
        {posFullscreen && <LucerneLockup className="text-[1.45rem] sm:text-[1.8rem] xl:text-[2rem] 2xl:text-[2.3rem]" />}
        <div className={posFullscreen ? "flex min-w-0 flex-wrap items-center justify-end gap-2" : "contents"}>
          {posFullscreen && posTools.slice(Math.ceil(posTools.length / 2)).map(posToolButton)}
          <button
            type="button"
            onClick={() => setToolsOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={toolsOpen}
            aria-label={ar ? "باقي الأزرار" : "More"}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground md:hidden"
            data-testid="button-pos-tools"
          >
            <LayoutGrid className="h-5 w-5" />
          </button>
        </div>
      </header>

      {toolsOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50 md:hidden" onClick={() => setToolsOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={ar ? "أزرار نقطة البيع" : "Till buttons"}
            className="w-full rounded-t-3xl bg-background p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            data-testid="sheet-pos-tools"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border" />
            <div className="grid grid-cols-3 gap-2.5">
              {posTools.map((tool) => (
                <button
                  key={tool.key}
                  type="button"
                  onClick={() => {
                    tool.onClick();
                    if (!tool.stays) setToolsOpen(false);
                  }}
                  title={tool.title}
                  className={`flex h-[5.25rem] flex-col items-center justify-center gap-2 rounded-2xl border px-1.5 text-center text-[12.5px] font-semibold leading-tight ${POS_TOOL_LOOK[tool.look]}`}
                  data-testid={tool.testId}
                >
                  <tool.icon className="h-5 w-5" />
                  {tool.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Offline mode lives on the POS page only: connection banner + saved-sales panel */}
      <ConnectionBanner />
      <OfflineSyncPanel />
      {activeTab === "pos" && heldInvoices.length > 0 && <HeldInvoices invoices={heldInvoices} ar={ar} onOpen={recallCart} />}
      {/* ── DASHBOARD TAB ─────────────────────────────────────────── */}
      {activeTab === "dashboard" && (
        <div className="space-y-5">
          {/* Back button */}
          <button
            onClick={() => setActiveTab("pos")}
            className="flex items-center gap-3 w-full sm:w-auto px-6 py-3 bg-foreground text-background rounded-xl font-semibold text-sm hover:bg-foreground/85 active:scale-95 transition-all shadow-md"
            data-testid="button-back-to-pos"
          >
            <ShoppingCart className="w-5 h-5" />
            {ar ? "← العودة إلى نقطة البيع" : "← Back to POS"}
          </button>

          {/* Action buttons */}
          <div className="flex gap-2 flex-wrap">
            <button
              onClick={exportToExcel}
              className="flex items-center gap-2 px-4 py-2 border border-border hover:bg-muted text-sm font-medium transition-colors"
              data-testid="button-export-excel"
            >
              <FileSpreadsheet className="w-4 h-4 text-green-600" />
              {ar ? "تصدير Excel" : "Export Excel"}
            </button>
            <button
              onClick={() => void printDay("all")}
              disabled={printingDay}
              className="flex items-center gap-2 px-4 py-2 border border-border hover:bg-muted text-sm font-medium transition-colors"
              data-testid="button-shift-summary"
            >
              <Printer className="w-4 h-4" />
              {ar ? "ملخص اليوم" : "Today's Summary"}
            </button>
            <button
              onClick={() => void printDay("shoes")}
              disabled={printingDay}
              className="flex items-center justify-center w-10 h-10 border border-border hover:bg-muted text-lg transition-colors"
              title={ar ? "ملخص اليوم — الأحذية" : "Today's Summary — Shoes"}
              data-testid="button-shift-summary-shoes"
            >
              👟
            </button>
            <button
              onClick={() => void printDay("other")}
              disabled={printingDay}
              className="flex items-center justify-center w-10 h-10 border border-border hover:bg-muted text-lg transition-colors"
              title={ar ? "ملخص اليوم — باقي الأقسام" : "Today's Summary — Other Sections"}
              data-testid="button-shift-summary-other"
            >
              👗
            </button>
            <button
              onClick={() => setDeleteAllOrdersConfirmOpen(true)}
              className="flex items-center gap-2 px-4 py-2 border border-red-300 text-red-600 hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-950/30 text-sm font-medium transition-colors"
              data-testid="button-delete-all-pos-orders"
            >
              <Trash2 className="w-4 h-4" />
              {ar ? "حذف نهائي لكل الفواتير" : "Delete all invoices"}
            </button>
          </div>

          {/* Stat cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              {
                label: ar ? "مبيعات اليوم" : "Today's Sales",
                value: `₪${todayRevenue.toFixed(2)}`,
                icon: <Banknote className="w-5 h-5" />,
                bg: "bg-green-50 dark:bg-green-950/30",
                border: "border-green-200 dark:border-green-800",
                color: "text-green-700 dark:text-green-300",
              },
              {
                label: ar ? "ربح اليوم" : "Today's Profit",
                value: posProfit ? withSign(posProfit.today, (v) => `₪${v.toFixed(2)}`) : "…",
                icon: <TrendingUp className="w-5 h-5" />,
                bg: "bg-emerald-50 dark:bg-emerald-950/30",
                border: "border-emerald-300 dark:border-emerald-700",
                color: "text-emerald-700 dark:text-emerald-300",
              },
              {
                label: ar ? "فواتير اليوم" : "Today's Orders",
                value: todayOrders.length,
                icon: <Receipt className="w-5 h-5" />,
                bg: "bg-blue-50 dark:bg-blue-950/30",
                border: "border-blue-200 dark:border-blue-800",
                color: "text-blue-700 dark:text-blue-300",
              },
              {
                label: ar ? "إجمالي المبيعات" : "Total Revenue",
                value: `₪${totalRevenue.toFixed(2)}`,
                icon: <BarChart3 className="w-5 h-5" />,
                bg: "bg-purple-50 dark:bg-purple-950/30",
                border: "border-purple-200 dark:border-purple-800",
                color: "text-purple-700 dark:text-purple-300",
              },
              {
                label: ar ? "إجمالي الفواتير" : "All Invoices",
                value: posOrders.length,
                icon: <ShoppingCart className="w-5 h-5" />,
                bg: "bg-amber-50 dark:bg-amber-950/30",
                border: "border-amber-200 dark:border-amber-800",
                color: "text-amber-700 dark:text-amber-300",
              },
            ].map((stat, i) => (
              <div
                key={i}
                className={`${stat.bg} border ${stat.border} min-w-0 p-3.5 rounded-xl last:col-span-2 sm:p-4 sm:last:col-span-1`}
              >
                <div className={`mb-2 ${stat.color}`}>{stat.icon}</div>
                <p className="text-xs text-muted-foreground font-medium">
                  {stat.label}
                </p>
                <p className={`mt-1 break-words text-xl font-bold ltr-num sm:text-2xl ${stat.color}`}>
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          {/* Revenue chart */}
          <div className="border border-border rounded-xl p-4">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <BarChart3 className="w-4 h-4" />
                {ar ? "تقرير المبيعات" : "Revenue Chart"}
              </h3>
              <div className="flex gap-1">
                {(["today", "week"] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => setChartView(v)}
                    className={`h-9 px-4 text-xs rounded-full border transition-colors sm:h-8 ${chartView === v ? "bg-foreground text-background border-foreground" : "border-border hover:bg-muted"}`}
                  >
                    {v === "today"
                      ? ar
                        ? "اليوم"
                        : "Today"
                      : ar
                        ? "الأسبوع"
                        : "Week"}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart
                data={chartData}
                margin={{ top: 0, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => `₪${v}`} />
                <Tooltip
                  formatter={(v: any) => [`₪${v}`, ar ? "المبيعات" : "Revenue"]}
                />
                <Bar
                  dataKey="revenue"
                  fill="hsl(var(--foreground))"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Invoices — the original combined "all invoices" list is back
              on the right (exactly what was there before), and the two
              cash-register-specific lists (shoes / everything else) are
              stacked one under the other on the left, since the shop runs
              those as two separate physical registers. */}
          {posMonthlyRows.length > 0 && (
            <div className="border border-border rounded-xl overflow-hidden" data-testid="pos-monthly-payments">
              <div className={`w-full px-4 py-2.5 bg-muted/30 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 ${monthsOpen ? "border-b border-border" : ""}`}>
                <button
                  type="button"
                  onClick={() => setMonthsOpen((v) => !v)}
                  aria-expanded={monthsOpen}
                  className="min-w-[15rem] flex-1 font-semibold text-sm flex items-center gap-2 text-start transition-opacity hover:opacity-75"
                  data-testid="button-toggle-pos-monthly"
                >
                  <CalendarDays className="w-4 h-4 shrink-0" />
                  <span>
                    {ar ? "كل شهر: نقدي، بطاقة، طلبات التوصيل والربح" : "Each month: cash, card, delivery orders and profit"}
                    <span className="ms-1.5 whitespace-nowrap text-xs font-normal text-muted-foreground">
                      ({posMonthlyRows.length} {ar ? (posMonthlyRows.length === 1 ? "شهر" : "أشهر") : posMonthlyRows.length === 1 ? "month" : "months"})
                    </span>
                  </span>
                </button>
                {/* Which register: both together, shoes alone, or every other category alone */}
                <div className="flex w-full shrink-0 items-center gap-1.5 sm:w-auto" role="group" aria-label={ar ? "أي قسم" : "Which register"}>
                  <button
                    type="button"
                    onClick={() => { setMonthsScope("all"); setMonthsOpen(true); }}
                    aria-pressed={monthsScope === "all"}
                    className={`h-9 px-3.5 flex items-center justify-center rounded-full border-2 text-xs font-semibold transition-colors ${monthsScope === "all" ? "bg-foreground text-background border-foreground shadow-sm" : "border-border hover:bg-muted"}`}
                    data-testid="button-months-scope-all"
                  >
                    {ar ? "الكل" : "All"}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMonthsScope("shoes"); setMonthsOpen(true); }}
                    aria-pressed={monthsScope === "shoes"}
                    className={`w-9 h-9 flex items-center justify-center rounded-full border-2 text-base transition-colors ${monthsScope === "shoes" ? "bg-foreground text-background border-foreground shadow-sm" : "border-border hover:bg-muted"}`}
                    title={ar ? "الأحذية فقط" : "Shoes only"}
                    aria-label={ar ? "الأحذية فقط" : "Shoes only"}
                    data-testid="button-months-scope-shoes"
                  >
                    👟
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMonthsScope("other"); setMonthsOpen(true); }}
                    aria-pressed={monthsScope === "other"}
                    className={`w-9 h-9 flex items-center justify-center rounded-full border-2 text-base transition-colors ${monthsScope === "other" ? "bg-foreground text-background border-foreground shadow-sm" : "border-border hover:bg-muted"}`}
                    title={ar ? "باقي الأقسام فقط" : "Other sections only"}
                    aria-label={ar ? "باقي الأقسام فقط" : "Other sections only"}
                    data-testid="button-months-scope-other"
                  >
                    👗
                  </button>
                  <button
                    type="button"
                    onClick={() => setMonthsOpen((v) => !v)}
                    aria-label={ar ? (monthsOpen ? "إخفاء الجدول" : "إظهار الجدول") : monthsOpen ? "Hide the table" : "Show the table"}
                    className="ms-auto flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted sm:ms-1"
                    data-testid="button-toggle-pos-monthly-arrow"
                  >
                    <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${monthsOpen ? "rotate-180" : ""}`} />
                  </button>
                </div>
              </div>
              {monthsOpen && <div className="overflow-x-auto max-md:px-4">
                <table className="phone-cards w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-muted-foreground">
                      <th className="text-start font-medium py-2 px-4">{ar ? "الشهر" : "Month"}</th>
                      <th className="text-end font-medium py-2 px-4">
                        <span className="inline-flex items-center gap-1"><Banknote className="w-3.5 h-3.5" />{ar ? "نقدي" : "Cash"}</span>
                      </th>
                      <th className="text-end font-medium py-2 px-4">
                        <span className="inline-flex items-center gap-1"><CreditCard className="w-3.5 h-3.5" />{ar ? "بطاقة" : "Card"}</span>
                      </th>
                      <th className="text-end font-medium py-2 px-4">
                        <span className="inline-flex items-center gap-1"><Truck className="w-3.5 h-3.5" />{ar ? "طلبات التوصيل" : "Delivery orders"}</span>
                      </th>
                      <th className="text-end font-medium py-2 px-4">{ar ? "الإجمالي" : "Total"}</th>
                      <th className="text-end font-medium py-2 px-4">
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300"><TrendingUp className="w-3.5 h-3.5" />{ar ? "الربح" : "Profit"}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {posMonthlyShownRows.map((m) => (
                      <tr key={m.month} className="border-b border-border/60 last:border-0" data-testid={`row-pos-month-${m.month}`}>
                        <td className="py-2.5 px-4 font-semibold whitespace-nowrap">
                          {new Date(`${m.month}-01T00:00:00`).toLocaleDateString(ar ? "ar-u-nu-latn" : "en", { month: "long", year: "numeric" })}
                        </td>
                        <td data-label={ar ? "نقدي" : "Cash"} className="py-2.5 px-4 text-end whitespace-nowrap"><span className="ltr-num">₪{m.cash.toFixed(2)}</span></td>
                        <td data-label={ar ? "بطاقة" : "Card"} className="py-2.5 px-4 text-end whitespace-nowrap"><span className="ltr-num">₪{m.card.toFixed(2)}</span></td>
                        <td data-label={ar ? "طلبات التوصيل" : "Delivery orders"} className="py-2.5 px-4 text-end whitespace-nowrap">
                          <span className="ltr-num">₪{m.delivery.toFixed(2)}</span>
                          <span className="ms-2 text-xs text-muted-foreground">
                            {m.deliveryOrders} {ar ? "طلب" : m.deliveryOrders === 1 ? "order" : "orders"}
                          </span>
                          {m.cancelled > 0 && (
                            <span className="ms-1.5 text-xs font-medium text-red-600 dark:text-red-400 max-md:ms-0 max-md:mt-0.5 max-md:block" data-testid={`text-pos-month-cancelled-${m.month}`}>
                              <span className="max-md:hidden">· </span>{m.cancelled} {ar ? "مُعادة" : "came back"}
                            </span>
                          )}
                        </td>
                        <td data-label={ar ? "الإجمالي" : "Total"} className="py-2.5 px-4 text-end font-bold whitespace-nowrap"><span className="ltr-num">₪{m.total.toFixed(2)}</span></td>
                        <td data-label={ar ? "الربح" : "Profit"} className="py-2.5 px-4 text-end whitespace-nowrap font-bold text-emerald-700 dark:text-emerald-300" data-testid={`text-pos-month-profit-${m.month}`}>
                          <span className="ltr-num">{posProfit ? `₪${((posMonthlyProfit ?? {})[m.month] ?? 0).toFixed(2)}` : "…"}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
            </div>
          )}

          {isAdmin && (
            <WithdrawalsReport
              ar={ar}
              list={takenOut.filter((w) => orderMatchesPosDateFilter(w, takenDates.filter, todayStr, takenDates.range))}
              today={withdrawnSum(takenOut.filter((w) => orderMatchesPosDateFilter(w, "today", todayStr, {})))}
              dates={<PosReportDateFilter ar={ar} testId="button-withdrawals-date" dateFilter={takenDates.filter} customDateRange={takenDates.range} onApply={(filter, range) => setTakenDates({ filter, range: filter === "custom" ? range ?? {} : {} })} />}
              loading={takenLoading}
              failed={takenFailed}
              onOpen={() => void refetchWithdrawals()}
            />
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <CalendarDays className="w-4 h-4" />
                {ar ? "الفواتير" : "Invoices"}
              </h3>
              {/* Find an invoice: its number (typed or scanned from the printed invoice), the delivery customer, or a product barcode */}
              <div className="relative order-last w-full sm:order-none sm:w-80">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  inputMode="search"
                  value={invoiceQuery}
                  onChange={(e) => setInvoiceQuery(e.target.value)}
                  onFocus={() => setInvoiceSearchFocused(true)}
                  onBlur={() => setInvoiceSearchFocused(false)}
                  placeholder={ar ? "رقم الفاتورة أو الباركود" : "Invoice number or barcode"}
                  className="h-9 w-full rounded-full border border-border bg-background ps-9 pe-9 text-sm outline-none transition-colors focus:border-foreground"
                  data-codes=""
                  data-testid="input-invoice-search"
                />
                {invoiceQuery && (
                  <button
                    type="button"
                    onClick={() => setInvoiceQuery("")}
                    className="absolute end-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    aria-label={ar ? "مسح البحث" : "Clear search"}
                    data-testid="button-clear-invoice-search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className={invoiceSearch ? "pointer-events-none opacity-40" : ""}>
                <PosReportDateFilter
                  ar={ar}
                  dateFilter={dateFilter}
                  customDateRange={customDateRange}
                  onApply={handleDateFilterApply}
                />
              </div>
            </div>
            {invoiceSearch && (
              <p className="text-xs text-muted-foreground" data-testid="text-invoice-search-scope">
                {ar ? `${filteredOrders.length} نتيجة من كل التواريخ` : `${filteredOrders.length} result${filteredOrders.length === 1 ? "" : "s"} from all dates`}
              </p>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* First in DOM → right side in this RTL layout: one
                  per-register list, switched between shoes/other via the
                  icon tabs instead of always showing both stacked. */}
              <div>
                <div className="flex items-center gap-1.5 mb-2">
                  <button
                    type="button"
                    onClick={() => setInvoiceCategoryTab("shoes")}
                    className={`w-9 h-9 flex items-center justify-center rounded-full border-2 text-base transition-colors ${invoiceCategoryTab === "shoes" ? "bg-foreground text-background border-foreground shadow-sm" : "border-border hover:bg-muted"}`}
                    title={ar ? "فواتير الأحذية" : "Shoes Invoices"}
                    data-testid="button-invoice-tab-shoes"
                  >
                    👟
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceCategoryTab("other")}
                    className={`w-9 h-9 flex items-center justify-center rounded-full border-2 text-base transition-colors ${invoiceCategoryTab === "other" ? "bg-foreground text-background border-foreground shadow-sm" : "border-border hover:bg-muted"}`}
                    title={ar ? "فواتير الأقسام الأخرى" : "Other Sections Invoices"}
                    data-testid="button-invoice-tab-other"
                  >
                    👗
                  </button>
                </div>
                {invoiceCategoryTab === "shoes" ? (
                  <PosInvoicesColumn
                    ar={ar}
                    title={ar ? "فواتير الأحذية" : "Shoes Invoices"}
                    icon={<Footprints className="w-4 h-4" />}
                    orders={shoesOrders}
                    testIdPrefix="shoes"
                    revenueScope="shoes"
                    shoeCategoryIds={shoeCategoryIds}
                    productCategoryById={productCategoryById}
                    paymentFilter={shoesPaymentFilter}
                    onPaymentFilterChange={setShoesPaymentFilter}
                    selectedOrderIds={selectedOrderIds}
                    toggleOrderSelected={toggleOrderSelected}
                    setSelectedOrderIds={setSelectedOrderIds}
                    onDeleteSelected={() => setDeleteSelectedConfirmOpen(true)}
                    reprintOrder={reprintOrder}
                    onView={setExpandedOrder}
                    onEdit={isAdmin ? setEditTarget : undefined}
                    onDelete={setDeleteOrderConfirm}
                    allowTransferStatus
                    onSetTransferStatus={(ids, transferred) =>
                      updateTransferStatusMutation.mutate({ ids, transferred })
                    }
                  />
                ) : (
                  <PosInvoicesColumn
                    ar={ar}
                    title={ar ? "فواتير الأقسام الأخرى" : "Other Sections Invoices"}
                    icon={<Layers className="w-4 h-4" />}
                    orders={otherOrders}
                    testIdPrefix="other"
                    revenueScope="other"
                    shoeCategoryIds={shoeCategoryIds}
                    productCategoryById={productCategoryById}
                    paymentFilter={otherPaymentFilter}
                    onPaymentFilterChange={setOtherPaymentFilter}
                    selectedOrderIds={selectedOrderIds}
                    toggleOrderSelected={toggleOrderSelected}
                    setSelectedOrderIds={setSelectedOrderIds}
                    onDeleteSelected={() => setDeleteSelectedConfirmOpen(true)}
                    reprintOrder={reprintOrder}
                    onView={setExpandedOrder}
                    onEdit={isAdmin ? setEditTarget : undefined}
                    onDelete={setDeleteOrderConfirm}
                  />
                )}
              </div>
              {/* Second in DOM → left side in this RTL layout: the
                  original combined list, restored exactly as it was */}
              <PosInvoicesColumn
                ar={ar}
                title={ar ? "كل الفواتير" : "All Invoices"}
                icon={<CalendarDays className="w-4 h-4" />}
                orders={filteredOrders}
                testIdPrefix="all"
                paymentFilter={allPaymentFilter}
                onPaymentFilterChange={setAllPaymentFilter}
                selectedOrderIds={selectedOrderIds}
                toggleOrderSelected={toggleOrderSelected}
                setSelectedOrderIds={setSelectedOrderIds}
                onDeleteSelected={() => setDeleteSelectedConfirmOpen(true)}
                reprintOrder={reprintOrder}
                onView={setExpandedOrder}
                onEdit={isAdmin ? setEditTarget : undefined}
                onDelete={setDeleteOrderConfirm}
              />
            </div>
          </div>
          {/* The on-screen keyboard sits at the bottom of the screen, where the invoices are: this
              gives the page room to bring the focused search box up above it. */}
          {oskEnabled && invoiceSearchFocused && <div className="h-[60vh]" aria-hidden="true" />}
        </div>
      )}

      {/* ── POS TAB ────────────────────────────────────────────────── */}
      {activeTab === "pos" && (
        <>
        <div className={`flex min-h-[calc(26rem-var(--held))] gap-3 md:min-h-[calc(30rem-var(--held))] xl:gap-4 ${posFullscreen ? "flex-1" : "h-[calc(100dvh-var(--admin-bar)-6.5rem-var(--held))] xl:h-[calc(100dvh-var(--admin-bar)-7.5rem-var(--held))] short:h-[calc(100dvh-var(--admin-bar)-4.5rem-var(--held))] short:md:min-h-[calc(26rem-var(--held))] short:xl:h-[calc(100dvh-var(--admin-bar)-5rem-var(--held))]"} ${heldInvoices.length > 0 ? "[--held:5.5rem] short:[--held:4.625rem]" : "[--held:0px]"}`}>
          {/* ── LEFT: Products ──────────────────────────────────────── */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* Search + Barcode */}
            <div className="mb-2.5 flex shrink-0 gap-2 md:mb-3">
              {/* A phone or a tablet scans with its camera */}
              {mobileOS && (
                <ScanButton
                  ar={ar}
                  title={ar ? "جارٍ البحث عن الباركود" : "Looking for the barcode"}
                  onCode={cameraCode}
                  className="order-last flex w-14 shrink-0 items-center justify-center rounded-xl bg-foreground text-background shadow-sm transition-transform active:scale-[0.96] disabled:opacity-60"
                  testId="button-scan-camera"
                />

              )}
              {/* Barcode input (on a phone the one search field finds barcodes too) */}
              <div className="hidden md:flex items-stretch rounded-xl border-2 border-border bg-muted/30 overflow-hidden focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 focus-within:bg-background transition-all shadow-sm w-40 lg:w-48 flex-shrink-0">
                <span className="flex items-center ps-3.5 text-muted-foreground">
                  <Barcode className="w-5 h-5" />
                </span>
                <input
                  ref={barcodeRef}
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onKeyDown={handleBarcodeEnter}
                  placeholder={ar ? "باركود أو رقم المنتج..." : "Barcode or product no..."}
                  className="bg-transparent px-2 py-3.5 text-base font-mono outline-none w-full placeholder:text-muted-foreground/60"
                  data-codes=""
                  data-testid="input-barcode-pos"
                />
              </div>
              {/* Text search */}
              <div className="flex items-stretch rounded-xl border-2 border-border bg-muted/30 overflow-hidden focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 focus-within:bg-background transition-all shadow-sm min-w-0 flex-1">
                <span className="flex items-center ps-3.5 text-muted-foreground">
                  <Search className="w-5 h-5" />
                </span>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    // A barcode entered here sells like one entered beside it.
                    const hit = e.key === "Enter" ? findByBarcode(products, e.currentTarget.value) : null;
                    if (!hit) return;
                    e.preventDefault();
                    setSearch("");
                    toScanner();
                    openPicker(hit.product, hit.color);
                  }}
                  placeholder={mobileOS ? (ar ? "الاسم، رقم المنتج أو الباركود..." : "Name, product no. or barcode...") : ar ? "ابحث بالاسم أو رقم المنتج..." : "Search by name or product no..."}
                  enterKeyHint="search"
                  className="min-w-0 bg-transparent px-2 py-3 text-base outline-none w-full placeholder:text-muted-foreground/60 md:py-3.5"
                  data-testid="input-search-pos"
                />
                {search && (
                  <button
                    onClick={() => setSearch("")}
                    className="flex items-center pe-3.5 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>

            {/* Category pills — single tap filters, double tap/double-click
                opens a simple bottom sheet with that category's subcategories.
                A bottom sheet is used instead of an anchored dropdown because
                it never has to fight the row's own horizontal scrolling for
                position — it just always shows up in the same easy spot. */}
            <div
              className="mb-2.5 flex shrink-0 gap-1.5 overflow-x-auto pb-1 pt-0.5 sm:gap-2 md:mb-3 md:pt-0 short:md:mb-2"
              style={{ scrollbarWidth: "none" }}
            >
              <button
                onClick={() => {
                  setCategoryFilter("all");
                  setSubcategoryFilter("all");
                  setOpenSubcategoryFor(null);
                }}
                className={`flex-shrink-0 px-4 py-2 rounded-full text-[13px] sm:text-sm font-semibold transition-all duration-200 border-2 md:px-5 md:py-3 short:md:py-2 ${categoryFilter === "all" ? "bg-foreground text-background border-foreground shadow-md" : "bg-background border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"}`}
                data-testid="button-cat-all"
              >
                {ar ? "الكل" : "All"}
              </button>
              {categories.map((cat) => {
                const catSubs = subcategories.filter(
                  (s) => s.categoryId === cat.id && s.isActive !== false,
                );
                const isActive = categoryFilter === cat.id;
                const hasActiveSub = isActive && subcategoryFilter !== "all";
                return (
                  <button
                    key={cat.id}
                    onClick={() => {
                      const now = Date.now();
                      const isDoubleTap =
                        lastCatTapRef.current.id === cat.id &&
                        now - lastCatTapRef.current.time < 380;
                      lastCatTapRef.current = { id: cat.id, time: now };

                      if (isDoubleTap && catSubs.length > 0) {
                        setCategoryFilter(cat.id);
                        setOpenSubcategoryFor(cat.id);
                        return;
                      }
                      setCategoryFilter(cat.id);
                      setSubcategoryFilter("all");
                      setOpenSubcategoryFor(null);
                    }}
                    onDoubleClick={(e) => {
                      // Desktop mouse users get the native dblclick too,
                      // in addition to the tap-timing detection above.
                      e.preventDefault();
                      if (catSubs.length > 0) {
                        setCategoryFilter(cat.id);
                        setOpenSubcategoryFor(cat.id);
                      }
                    }}
                    className={`group relative flex-shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] sm:text-sm font-semibold transition-all duration-200 border-2 md:px-5 md:py-3 short:md:py-2 ${isActive ? "bg-foreground text-background border-foreground shadow-md" : "bg-background border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"}`}
                    data-testid={`button-cat-${cat.id}`}
                    title={
                      catSubs.length > 0
                        ? ar
                          ? "اضغط مرتين لعرض التصنيفات الفرعية"
                          : "Double-tap to browse subcategories"
                        : undefined
                    }
                  >
                    {ar ? cat.nameAr || cat.name : cat.name}
                    {catSubs.length > 0 && (
                      <Layers
                        className={`w-3 h-3 shrink-0 transition-opacity ${isActive ? "opacity-60" : "opacity-35 group-hover:opacity-60"}`}
                        strokeWidth={2.25}
                      />
                    )}
                    {hasActiveSub && (
                      <span className="absolute top-1.5 end-1.5 flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-purple-500 opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-purple-500 ring-2 ring-background" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Subcategory bottom sheet — one single instance, driven by
                openSubcategoryFor, instead of a popover per pill. Simplest
                and most reliable way to show this on a touchscreen POS. */}
            {(() => {
              const openCat = categories.find(
                (c) => c.id === openSubcategoryFor,
              );
              const openCatSubs = openCat
                ? subcategories.filter(
                    (s) => s.categoryId === openCat.id && s.isActive !== false,
                  )
                : [];
              if (!openCat || openCatSubs.length === 0) return null;
              return (
                <div
                  className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center"
                  onClick={() => setOpenSubcategoryFor(null)}
                  data-testid="subcategory-sheet-backdrop"
                >
                  <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" />
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="relative w-full sm:w-[420px] sm:max-w-[92vw] max-h-[70vh] sm:max-h-[75vh] bg-background rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
                  >
                    {/* Grab handle (mobile) */}
                    <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
                      <span className="w-10 h-1 rounded-full bg-border" />
                    </div>

                    <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
                        <span className="text-sm font-bold text-foreground truncate">
                          {ar
                            ? `${openCat.nameAr || openCat.name} — التصنيفات الفرعية`
                            : `${openCat.name} — subcategories`}
                        </span>
                      </div>
                      <button
                        onClick={() => setOpenSubcategoryFor(null)}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
                        data-testid="button-close-subcategory-sheet"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2 p-4 overflow-y-auto">
                      <button
                        onClick={() => {
                          setSubcategoryFilter("all");
                          setOpenSubcategoryFor(null);
                        }}
                        className={`px-4 py-2.5 rounded-full text-sm font-semibold transition-all duration-200 border-2 ${subcategoryFilter === "all" ? "bg-primary text-primary-foreground border-primary shadow-sm" : "bg-muted/50 border-border/80 text-foreground hover:border-primary/50"}`}
                        data-testid="button-subcat-all"
                      >
                        {ar ? "الكل" : "All"}
                      </button>
                      {openCatSubs.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => {
                            setSubcategoryFilter(s.id);
                            setOpenSubcategoryFor(null);
                          }}
                          className={`px-4 py-2.5 rounded-full text-sm font-semibold transition-all duration-200 border-2 ${subcategoryFilter === s.id ? "bg-primary text-primary-foreground border-primary shadow-sm scale-105" : "bg-muted/50 border-border/80 text-foreground hover:border-primary/50"}`}
                          data-testid={`button-subcat-${s.id}`}
                        >
                          {ar ? s.nameAr || s.name : s.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Product grid */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {filteredProducts.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                  <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
                    <Package className="w-8 h-8 opacity-30" />
                  </div>
                  <p className="text-sm font-medium">
                    {ar ? "لا توجد منتجات" : "No products found"}
                  </p>
                  <p className="text-xs text-muted-foreground/60 mt-1">
                    {ar ? "جرب كلمة بحث مختلفة" : "Try a different search"}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 pb-1 sm:gap-3 md:grid-cols-[repeat(auto-fill,minmax(clamp(7.5rem,12.5vw,13rem),1fr))]">
                  {filteredProducts.map((product, productIdx) => (
                    <PosProductCard
                      key={product.id}
                      product={product}
                      cartAvail={cartAvailMap.get(product.id) ?? 0}
                      ar={ar}
                      priority={productIdx < 10}
                      onOpen={onCardOpen}
                      onBarcode={onCardBarcode}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Phones: the running invoice, always at the bottom; a tap opens it */}
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setPhoneSide("invoice")}
                className="mb-[env(safe-area-inset-bottom)] mt-2.5 flex h-14 shrink-0 items-center gap-3 rounded-2xl bg-foreground px-4 text-background shadow-lg active:scale-[0.99] md:hidden"
                data-testid="button-pos-side-invoice"
              >
                <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-background px-2 text-sm font-bold text-foreground">{cartPieces}</span>
                <span className="text-[15px] font-bold">{ar ? "الفاتورة والدفع" : "Invoice & pay"}</span>
                <span className="ms-auto text-lg font-bold"><span className="ltr-num">₪{cartTotal.toFixed(2)}</span></span>
                {ar ? <ChevronLeft className="h-5 w-5 shrink-0" /> : <ChevronRight className="h-5 w-5 shrink-0" />}
              </button>
            )}
          </div>

          {/* ── RIGHT: Cart (on a phone it opens over the products) ──────── */}
          <div
            className={`shrink-0 flex-col overflow-hidden border-border bg-card [@media(max-height:520px)]:overflow-y-auto md:static md:z-auto md:flex md:w-80 md:rounded-2xl md:border md:shadow-sm xl:w-96 ${phoneSide === "invoice" ? "fixed inset-0 z-40 flex pb-[env(safe-area-inset-bottom)] md:pb-0" : "hidden"}`}
            data-testid="pos-cart-panel"
          >
            {/* Cart header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-black px-3 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] text-white md:px-4 md:py-3.5 short:md:py-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setPhoneSide("products")}
                  className="flex h-10 items-center gap-1 rounded-xl bg-white/15 pe-3.5 ps-2 text-[13px] font-semibold md:hidden"
                  data-testid="button-pos-side-products"
                >
                  {ar ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
                  {ar ? "المنتجات" : "Products"}
                </button>
                <div className="hidden w-7 h-7 rounded-lg bg-white text-black md:flex items-center justify-center flex-shrink-0">
                  <ShoppingCart className="w-3.5 h-3.5" />
                </div>
                <span className="font-bold text-sm text-white">
                  {ar ? "الفاتورة" : "Invoice"}
                </span>
                {cart.length > 0 && (
                  <span className="bg-white text-black text-[10px] font-bold px-2 py-0.5 rounded-full min-w-[20px] text-center">
                    {cart.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {cart.length > 0 && (
                  <button
                    onClick={holdCart}
                    className="flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300 bg-white/10 border border-white/20 px-2.5 py-1.5 rounded-lg hover:bg-white/20 transition-colors font-medium"
                    data-testid="button-hold-cart"
                  >
                    <PauseCircle className="w-3 h-3" />
                    {ar ? "تعليق" : "Hold"}
                  </button>
                )}
                {cart.length > 0 && (
                  <button
                    onClick={() => {
                      setCart([]);
                      setDiscountValue("");
                      setNote("");
                      setPaymentMethod(null);
                      setCashReceived("");
                      setCardReceived("");
                    }}
                    className="w-7 h-7 flex items-center justify-center rounded-lg border border-white/20 text-white/70 hover:text-red-400 hover:border-red-400/40 hover:bg-red-500/10 transition-colors"
                    data-testid="button-clear-cart"
                    title={ar ? "مسح الفاتورة" : "Clear cart"}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Cart items */}
            <div className="min-h-[7.5rem] flex-1 basis-0 overflow-y-auto overscroll-contain [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:overflow-visible">
              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-muted-foreground py-8 px-6">
                  <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-muted/60">
                    <ShoppingCart className="h-7 w-7 opacity-30" />
                  </span>
                  <p className="text-sm font-semibold">
                    {ar ? "الفاتورة فارغة" : "Cart is empty"}
                  </p>
                  <p className="text-xs mt-1.5 text-center text-muted-foreground/70 leading-relaxed">
                    {ar
                      ? "انقر على منتج أو امسح الباركود"
                      : "Click a product or scan a barcode"}
                  </p>
                  {completedOrder && (
                    <div className="mt-8 w-full max-w-xs rounded-2xl border border-border p-3.5 text-foreground" data-testid="pos-last-sale">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="font-semibold text-muted-foreground">{completedOrder.isDelivery ? (ar ? "آخر طلب توصيل" : "Last delivery") : ar ? "آخر المبيعات" : "Last sale"} <span className="ltr-num">{completedOrder.offlineNumber ?? `#${completedOrder.id}`}</span></span>
                        <span className="font-bold ltr-num">₪{completedOrder.total.toFixed(2)}</span>
                      </div>
                      {completedOrder.change > 0 && (
                        <div className="mt-1.5 flex items-baseline justify-between gap-2 text-sm">
                          <span className="text-muted-foreground">{ar ? "الباقي للزبون" : "Change"}</span>
                          <span className="font-bold text-green-700 ltr-num dark:text-green-400" data-testid="last-sale-change">₪{completedOrder.change.toFixed(2)}</span>
                        </div>
                      )}
                      {!completedOrder.isDelivery && (
                        <button
                          type="button"
                          onClick={() => triggerPrint(completedOrder)}
                          className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border text-sm font-semibold transition-colors hover:bg-muted"
                          data-testid="button-last-sale-print"
                        >
                          <Printer className="h-4 w-4" />
                          {ar ? "طباعة الفاتورة" : "Print the receipt"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-border/60">
                  {cart.map((item, idx) => {
                    const availMore = getAvailableStock(
                      item.product,
                      item.size,
                      item.color,
                    );
                    return (
                      <div
                        key={idx}
                        className="flex gap-3 p-3.5 items-start hover:bg-muted/20 transition-colors short:p-2.5"
                      >
                        <button
                          onClick={() => setCartImageView({
                            src: getProductImage(item.product, item.color),
                            name: pName(item.product),
                          })}
                          className="w-14 h-16 bg-muted overflow-hidden flex-shrink-0 rounded-xl relative group cursor-zoom-in short:h-14 short:w-12"
                        >
                          <img
                            src={getProductImage(item.product, item.color)}
                            alt={pName(item.product)}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-200 flex items-center justify-center">
                            <svg className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-lg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M11 19a8 8 0 100-16 8 8 0 000 16zm3-8H8m3-3v6" />
                            </svg>
                          </div>
                        </button>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold truncate">
                            {pName(item.product)}
                          </p>
                          {(item.size || item.color) && (
                            <div className="flex items-center gap-1.5 mt-0.5 relative">
                              {item.size &&
                                (() => {
                                  const sizes =
                                    (item.product.sizes as string[] | undefined) || [];
                                  // New-size items aren't in the product's
                                  // real size list yet, and the size-swap
                                  // dropdown relies on real stock lookups —
                                  // so it's disabled for these until the
                                  // sale is saved and stock catches up.
                                  const canChangeSize =
                                    sizes.length > 1 && !item.isNewSize;
                                  return (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (!canChangeSize) return;
                                        setColorEditIdx(null);
                                        setSizeEditIdx((v) =>
                                          v === idx ? null : idx,
                                        );
                                      }}
                                      className={`flex items-center gap-1 text-xs text-muted-foreground ${canChangeSize ? "hover:text-foreground cursor-pointer" : "cursor-default"}`}
                                      data-testid={`button-change-cart-size-${idx}`}
                                    >
                                      <span>{item.size}</span>
                                      {item.isNewSize && (
                                        <span
                                          className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950/50 text-violet-700 dark:text-violet-400"
                                          data-testid={`badge-new-size-${idx}`}
                                        >
                                          {ar ? "مقاس غير مضاف" : "untracked"}
                                        </span>
                                      )}
                                      {canChangeSize && (
                                        <ChevronDown className="w-3 h-3" />
                                      )}
                                    </button>
                                  );
                                })()}
                              {sizeEditIdx === idx && (
                                <div
                                  ref={showWhole}
                                  className="absolute top-full start-0 mt-1 z-20 bg-background border-2 border-border rounded-xl shadow-lg p-2 flex flex-col gap-1 min-w-[140px]"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {(
                                    (item.product.sizes as string[] | undefined) || []
                                  ).map((sz) => {
                                    const avail = getAvailableStock(
                                      item.product,
                                      sz,
                                      item.color,
                                    );
                                    const isCurrent = sz === item.size;
                                    const isOut = !isCurrent && avail <= 0;
                                    return (
                                      <button
                                        key={sz}
                                        type="button"
                                        disabled={isOut}
                                        onClick={() => changeCartItemSize(idx, sz)}
                                        className={`flex items-center justify-between gap-3 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${isCurrent ? "bg-muted" : isOut ? "opacity-40 cursor-not-allowed" : "hover:bg-muted/60"}`}
                                        data-testid={`option-cart-size-${idx}-${sz}`}
                                      >
                                        <span>{sz}</span>
                                        <span className="text-muted-foreground ltr-num">
                                          {isCurrent ? item.quantity + avail : avail}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              {item.color &&
                                (() => {
                                  const colors = (item.product.colorVariants as ColorVariant[] | undefined) || [];
                                  const code = colors.find((c) => c.name === item.color)?.colorCode;
                                  const canChangeColor = colors.length > 1;
                                  return (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (!canChangeColor) return;
                                        setSizeEditIdx(null);
                                        setColorEditIdx((v) => (v === idx ? null : idx));
                                      }}
                                      className={`flex items-center gap-1 text-xs text-muted-foreground ${canChangeColor ? "hover:text-foreground cursor-pointer" : "cursor-default"}`}
                                      data-testid={`button-change-cart-color-${idx}`}
                                    >
                                      {item.size && <span>·</span>}
                                      {code && <span className="w-3 h-3 rounded-full border border-border shadow-sm flex-shrink-0" style={{ backgroundColor: code }} />}
                                      <span>{colourName(item.color)}</span>
                                      {canChangeColor && <ChevronDown className="w-3 h-3" />}
                                    </button>
                                  );
                                })()}
                              {colorEditIdx === idx && (
                                <div
                                  ref={showWhole}
                                  className="absolute top-full start-0 mt-1 z-20 bg-background border-2 border-border rounded-xl shadow-lg p-2 flex flex-col gap-1 min-w-[170px]"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {((item.product.colorVariants as ColorVariant[] | undefined) || []).map((cv) => {
                                    const isCurrent = cv.name === item.color;
                                    const avail = getAvailableStock(item.product, item.size, cv.name);
                                    // This size is gone in that colour: the sizes it still has are named instead.
                                    const others = avail > 0 || !item.size || item.isNewSize ? [] : ((item.product.sizes as string[] | undefined) || []).filter((sz) => getAvailableStock(item.product, sz, cv.name) > 0);
                                    const isOut = !isCurrent && avail <= 0 && others.length === 0;
                                    return (
                                      <button
                                        key={cv.name}
                                        type="button"
                                        disabled={isOut}
                                        onClick={() => changeCartItemColor(idx, cv.name)}
                                        className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${isCurrent ? "bg-muted" : isOut ? "opacity-40 cursor-not-allowed" : "hover:bg-muted/60"}`}
                                        data-testid={`option-cart-color-${idx}-${cv.name}`}
                                      >
                                        <span className="w-3.5 h-3.5 rounded-full border border-border shadow-sm flex-shrink-0" style={{ backgroundColor: cv.colorCode }} />
                                        <span className="whitespace-nowrap">{colourName(cv.name)}</span>
                                        <span className="ms-auto whitespace-nowrap ps-3 text-muted-foreground">
                                          {!isCurrent && others.length > 0 ? <>{ar ? "مقاس" : "Size"} <span className="ltr-num">{others.join(", ")}</span></> : <span className="ltr-num">{isCurrent ? item.quantity + avail : avail}</span>}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                          <p className="text-xs text-foreground mt-0.5 ltr-num">
                            ₪{item.unitPrice.toFixed(2)} × {item.quantity} ={" "}
                            <span className="font-bold text-foreground">
                              ₪{(item.unitPrice * item.quantity).toFixed(2)}
                            </span>
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 short:mt-1.5">
                            <button
                              onClick={() => updateQty(idx, -1)}
                              className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-border hover:bg-muted rounded-xl transition-colors active:scale-95 short:h-9 short:w-9"
                              aria-label={ar ? "أقل" : "Less"}
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="w-8 shrink-0 text-center text-sm font-bold">
                              {item.quantity}
                            </span>
                            <button
                              onClick={() => updateQty(idx, 1)}
                              disabled={availMore <= 0}
                              aria-label={ar ? "أكثر" : "More"}
                              className={`h-10 w-10 shrink-0 flex items-center justify-center border-2 rounded-xl transition-colors active:scale-95 short:h-9 short:w-9 ${availMore <= 0 ? "opacity-30 cursor-not-allowed border-border" : "border-border hover:bg-muted"}`}
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => updateQty(idx, 5)}
                              disabled={availMore <= 0}
                              className={`h-10 shrink-0 px-2.5 flex items-center border-2 rounded-xl text-xs font-semibold text-muted-foreground transition-colors active:scale-95 short:h-9 ${availMore <= 0 ? "opacity-30 cursor-not-allowed border-border" : "border-border hover:bg-muted"}`}
                            >
                              +5
                            </button>
                            {availMore === 0 && (
                              <span className="whitespace-nowrap text-[10px] font-semibold text-orange-500">
                                {ar ? "الحد الأقصى" : "Max"}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          onClick={() => removeItem(idx)}
                          aria-label={ar ? "حذف من الفاتورة" : "Remove"}
                          className="-me-1.5 -mt-1 w-10 h-10 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/5 rounded-xl transition-colors flex-shrink-0 border-2 border-transparent hover:border-destructive/20 active:scale-95"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                  <div ref={cartEndRef} />
                </div>
              )}
            </div>

            {/* Discount + Note + Totals + Checkout */}
            {cart.length > 0 && (
              <>
              {/* On a low screen this part scrolls; the pay buttons under it stay in sight. */}
              <div className="min-h-[5.5rem] shrink space-y-3 overflow-y-auto overscroll-contain border-t border-border bg-muted/5 p-3 md:px-4 short:space-y-2 short:py-2 [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:overflow-visible" data-testid="pos-invoice-details">
                {/* Note + Discount toggles row (on a low screen it makes way for the payment) */}
                <div className={`flex gap-2 ${paymentMethod ? "short:hidden" : ""}`}>
                  <button
                    onClick={() => setShowNote((v) => !v)}
                    className={`flex-1 flex items-center justify-center gap-2 text-sm font-semibold h-11 rounded-xl border-2 transition-colors active:scale-95 short:h-9 short:text-[13px] ${showNote ? "bg-foreground text-background border-foreground" : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"}`}
                  >
                    <span className="text-base leading-none">📝</span>
                    {ar ? "ملاحظة" : "Note"}
                    {note && <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />}
                  </button>
                  <button
                    onClick={() => {
                      setIsDelivery((v) => !v);
                      setPaymentMethod(null);
                      setCashReceived("");
                      setCardReceived("");
                    }}
                    aria-pressed={isDelivery}
                    title={ar ? "بيع عن طريق الصفحة مع توصيل" : "Sold through the page, sent by delivery"}
                    className={`flex-1 flex items-center justify-center gap-2 text-sm font-semibold h-11 rounded-xl border-2 transition-colors active:scale-95 short:h-9 short:text-[13px] ${isDelivery ? "bg-foreground text-background border-foreground" : "border-border text-muted-foreground hover:border-foreground/40"}`}
                    data-testid="button-sale-delivery"
                  >
                    <Truck className="w-4 h-4" />
                    {ar ? "توصيل" : "Delivery"}
                  </button>
                  {/* Manual discount is admin-only. Employees still get the
                      exchange credit applied automatically (shown in totals). */}
                  {!isEmployee && (
                  <button
                    onClick={() => setShowDiscount((v) => !v)}
                    className={`flex-1 flex items-center justify-center gap-2 text-sm font-semibold h-11 rounded-xl border-2 transition-colors active:scale-95 short:h-9 short:text-[13px] ${showDiscount ? "bg-foreground text-background border-foreground" : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"}`}
                    data-testid="button-discount-type"
                  >
                    <Tag className="w-4 h-4" />
                    {ar ? "خصم" : "Discount"}
                    {discountValue && <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />}
                  </button>
                  )}
                </div>

                {/* Note expanded */}
                {showNote && (
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={ar ? "مثال: هدية، استبدال..." : "e.g. gift, exchange..."}
                    className={`w-full text-sm border-2 border-border bg-background rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all short:py-2 ${paymentMethod ? "short:hidden" : ""}`}
                    data-testid="input-sale-note"
                    autoFocus
                  />
                )}

                {/* Discount expanded (never editable by employees) */}
                {showDiscount && !isEmployee && (
                  <div className={`flex gap-2 items-center ${paymentMethod ? "short:hidden" : ""}`}>
                    <Input
                      value={discountValue}
                      onChange={(e) => setDiscountValue(typedAmount(e.target.value))}
                      placeholder="0"
                      className="h-12 min-w-0 flex-1 rounded-xl border-2 text-base short:h-10"
                      type="text"
                      inputMode="decimal"
                      data-testid="input-discount"
                      autoFocus
                    />
                    <button
                      onClick={() =>
                        setDiscountType((t) =>
                          t === "percent" ? "fixed" : "percent",
                        )
                      }
                      className="flex items-center gap-1 px-4 h-12 border-2 border-border hover:bg-muted text-base font-bold transition-colors flex-shrink-0 min-w-[56px] justify-center rounded-xl active:scale-95"
                    >
                      {discountType === "percent" ? "%" : "₪"}
                    </button>
                    {discountValue && (
                      <button
                        onClick={() => setDiscountValue("")}
                        className="w-12 h-12 flex items-center justify-center text-muted-foreground hover:text-destructive flex-shrink-0 rounded-xl border-2 border-transparent hover:border-destructive/20 transition-colors active:scale-95"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Totals */}
                <div className="rounded-xl bg-muted/40 border border-border p-3 space-y-1.5 short:space-y-0.5 short:px-3 short:py-1.5">
                  <div className={`flex justify-between text-xs text-foreground ${discountAmount > 0 ? "" : "short:hidden"}`}>
                    <span>{ar ? "المجموع الفرعي" : "Subtotal"}</span>
                    <span className="ltr-num">₪{cartSubtotal.toFixed(2)}</span>
                  </div>
                  {discountAmount > 0 && (
                    <div className="flex justify-between text-xs text-red-500 font-medium">
                      <span>{ar ? "الخصم" : "Discount"}</span>
                      <span className="ltr-num">-₪{discountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className={`flex justify-between font-bold text-lg border-t border-border/60 pt-1.5 ${discountAmount > 0 ? "short:pt-0.5" : "short:border-0 short:pt-0"}`}>
                    <span>{ar ? "الإجمالي" : "Total"}</span>
                    <span className="text-primary ltr-num">
                      ₪{cartTotal.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Cash input */}
                {paymentMethod === "cash" && (
                  <div className="space-y-3 rounded-xl border-2 border-border p-3 bg-background short:space-y-2 short:border-0 short:p-0">
                    <label className="text-sm font-semibold text-muted-foreground uppercase tracking-wider short:hidden">
                      {ar ? "المبلغ المستلم" : "Cash Received"}
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {[20, 50, 100, 200].map((v) => (
                        <button
                          key={v}
                          onClick={() =>
                            setCashReceived((prev) => {
                              const current = parseFloat(prev) || 0;
                              return String(
                                Math.round((current + v) * 100) / 100,
                              );
                            })
                          }
                          className="h-12 text-sm font-bold border-2 rounded-xl transition-colors active:scale-95 border-border hover:bg-muted short:h-10"
                        >
                          <span className="ltr-num">₪{v}</span>
                        </button>
                      ))}
                    </div>
                    <Input
                      ref={cashRef}
                      value={cashReceived}
                      onChange={(e) =>
                        setCashReceived(typedAmount(e.target.value))
                      }
                      onFocus={(e) => e.target.select()}
                      type="text"
                      inputMode="decimal"
                      autoFocus
                      min="0"
                      onKeyDown={payOnEnter}
                      aria-invalid={cashAmt < cartTotal}
                      enterKeyHint="done"
                      placeholder={ar ? "أدخل المبلغ..." : "Enter amount..."}
                      aria-label={ar ? "المبلغ المستلم" : "Cash received"}
                      className="h-13 text-lg font-mono rounded-xl border-2"
                      data-testid="input-cash-received"
                    />
                  </div>
                )}

                {/* Split payment input */}
                {paymentMethod === "split" && (
                  <div className="space-y-2.5 rounded-xl border border-border p-3 bg-background">
                    <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {ar ? "تقسيم الدفع" : "Split Payment"}
                    </label>
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <label className="text-[10px] text-muted-foreground flex items-center gap-1 mb-1.5 font-medium">
                          <Banknote className="w-3 h-3" />
                          {ar ? "نقدي" : "Cash"}
                        </label>
                        <Input
                          ref={cashRef}
                          value={cashReceived}
                          onChange={(e) => {
                            const cash = typedAmount(e.target.value);
                            setCashReceived(cash);
                            setCardReceived((cartTotal - (parseFloat(cash) || 0)).toFixed(2));
                          }}
                          type="text"
                          inputMode="decimal"
                          placeholder="₪0"
                          className="h-9 text-sm rounded-lg"
                          onKeyDown={payOnEnter}
                          aria-invalid={Math.abs(splitTotal - cartTotal) > 0.01}
                          enterKeyHint="done"
                          data-testid="input-split-cash"
                        />
                      </div>
                      <div className="flex-1">
                        <label className="text-[10px] text-muted-foreground flex items-center gap-1 mb-1.5 font-medium">
                          <CreditCard className="w-3 h-3" />
                          {ar ? "بطاقة" : "Card"}
                        </label>
                        <Input
                          ref={cardRef}
                          value={cardReceived}
                          onChange={(e) => setCardReceived(typedAmount(e.target.value))}
                          type="text"
                          inputMode="decimal"
                          placeholder="₪0"
                          className="h-9 text-sm rounded-lg"
                          onKeyDown={payOnEnter}
                          aria-invalid={Math.abs(splitTotal - cartTotal) > 0.01}
                          enterKeyHint="done"
                          data-testid="input-split-card"
                        />
                      </div>
                    </div>
                    {Math.abs(splitTotal - cartTotal) < 0.01 &&
                    splitTotal > 0 ? (
                      <div className="text-xs text-green-600 font-semibold text-center bg-green-50 dark:bg-green-950/20 rounded-lg py-1.5">
                        ✓ {ar ? "مجموع الدفع صحيح" : "Amounts match"}
                      </div>
                    ) : splitTotal > 0 ? (
                      <div className="text-xs text-orange-500 font-semibold text-center bg-orange-50 dark:bg-orange-950/20 rounded-lg py-1.5">
                        {ar
                          ? `الفرق: ₪${Math.abs(splitTotal - cartTotal).toFixed(2)}`
                          : `Difference: ₪${Math.abs(splitTotal - cartTotal).toFixed(2)}`}
                      </div>
                    ) : null}
                  </div>
                )}

              </div>

              {/* Payment buttons: always in sight */}
              <div className="shrink-0 border-t border-border bg-card p-3 md:px-4 short:py-2.5" data-testid="pos-pay">
                {isDelivery ? (
                  <div className="space-y-2">
                    <button
                      onClick={() => void completeSale()}
                      disabled={completing}
                      className="w-full h-16 bg-foreground text-background hover:bg-foreground/90 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-lg flex items-center justify-center gap-2 rounded-xl transition-all active:scale-[0.99]"
                      data-testid="button-confirm-delivery"
                    >
                      {completing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Truck className="w-6 h-6" />}
                      {ar ? "تسجيل طلب التوصيل" : "Save delivery order"}
                    </button>
                    <p className="text-center text-xs text-muted-foreground">
                      {ar ? "بدون إدخال مبلغ وبدون طباعة فاتورة. المخزون يُخصم مباشرة." : "No amount to enter and no receipt printed. Stock is taken off right away."}
                    </p>
                  </div>
                ) : paymentMethod === null ? (
                  <div className="grid grid-cols-2 gap-2 short:grid-cols-3">
                      <button
                        onClick={() => {
                          setPaymentMethod("cash");
                          setTimeout(() => cashRef.current?.focus(), 100);
                        }}
                        className="flex items-center justify-center gap-2 h-[4.5rem] short:h-16 bg-foreground text-background hover:bg-foreground/90 transition-all font-bold text-lg rounded-2xl shadow-sm active:scale-95"
                        data-testid="button-pay-cash"
                      >
                        <Banknote className="w-6 h-6" />
                        {ar ? "نقدي" : "Cash"}
                      </button>
                      <button
                        onClick={() => setPaymentMethod("card")}
                        className="flex items-center justify-center gap-2 h-[4.5rem] short:h-16 border-2 border-foreground hover:bg-muted transition-all font-bold text-lg rounded-2xl active:scale-95"
                        data-testid="button-pay-card"
                      >
                        <CreditCard className="w-6 h-6" />
                        {ar ? "بطاقة" : "Card"}
                      </button>
                    <button
                      onClick={() => {
                        setPaymentMethod("split");
                        setCashReceived("");
                        setCardReceived("");
                        setTimeout(() => cashRef.current?.focus(), 100);
                      }}
                      className="col-span-2 flex items-center justify-center gap-2 h-14 border-2 border-border hover:bg-muted text-base font-semibold text-muted-foreground transition-colors rounded-2xl active:scale-95 short:col-span-1 short:h-16 short:px-1 short:text-lg"
                      data-testid="button-pay-split"
                    >
                      <Split className="w-5 h-5" />
                      <span className="short:hidden">{ar ? "دفع مختلط (نقدي + بطاقة)" : "Split (Cash + Card)"}</span>
                      <span className="hidden short:inline">{ar ? "مختلط" : "Split"}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {/* What is missing, or the change to give back: beside the button that ends the sale */}
                    {paymentMethod === "cash" && cashAmt > 0 && cashAmt < cartTotal && (
                      <div className="flex justify-between items-center bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 px-3 py-2.5 rounded-lg w-full short:py-1.5">
                        <span className="text-xs font-semibold text-red-700 dark:text-red-300">
                          {ar ? "المبلغ غير كافٍ" : "Insufficient"}
                        </span>
                        <span className="text-sm font-bold text-red-600 dark:text-red-400 ltr-num">
                          {ar
                            ? `ينقص ₪${(cartTotal - cashAmt).toFixed(2)}`
                            : `-₪${(cartTotal - cashAmt).toFixed(2)}`}
                        </span>
                      </div>
                    )}
                    {paymentMethod === "cash" && cashAmt >= cartTotal && cashAmt > 0 && (
                      <div className="flex justify-between items-center bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 px-3 py-2.5 rounded-lg w-full short:py-1.5">
                        <span className="text-xs font-semibold text-green-700 dark:text-green-300">
                          {ar ? "الباقي للزبون" : "Change"}
                        </span>
                        <span className="text-lg font-bold text-green-600 dark:text-green-400 ltr-num">
                          ₪{changeAmount.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <button
                      onClick={completeSale}
                      disabled={
                        completing ||
                        (paymentMethod === "cash" && cashAmt < cartTotal) ||
                        (paymentMethod === "split" &&
                          Math.abs(splitTotal - cartTotal) > 0.01)
                      }
                      className="w-full h-[4.5rem] short:h-16 short:w-auto short:flex-1 bg-foreground text-background hover:bg-foreground/90 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-lg flex items-center justify-center gap-3 transition-all rounded-2xl shadow-sm active:scale-95"
                      data-testid="button-confirm-sale"
                    >
                      {completing ? (
                        <RefreshCw className="w-5 h-5 animate-spin" />
                      ) : (
                        <Check className="w-6 h-6" />
                      )}
                      {ar ? "تأكيد البيع" : "Confirm Sale"}
                    </button>
                    <button
                      onClick={() => {
                        setPaymentMethod(null);
                        setCashReceived("");
                        setCardReceived("");
                      }}
                      className="w-full h-14 border-2 border-border hover:bg-muted text-base font-semibold text-muted-foreground transition-colors flex items-center justify-center gap-2 rounded-2xl active:scale-95 short:h-16 short:w-auto short:px-5"
                      data-testid="button-cancel-payment"
                    >
                      <X className="w-5 h-5" />
                      {ar ? "إلغاء" : "Cancel"}
                    </button>
                  </div>
                )}
              </div>
              </>
            )}
          </div>
        </div>
        </>
      )}

      {/* ── What to hand back ────────────────────────────────────────── */}
      {done && <MoneyDone key={done.id} done={done} ar={ar} onClose={() => setDone(null)} />}

      {/* ── Product Picker Modal ─────────────────────────────────────── */}
      {pickerProduct && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
          onClick={() => {
            setPickerProduct(null);
            barcodeRef.current?.focus();
          }}
        >
          <div
            className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-background shadow-2xl sm:max-w-lg sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
            data-testid="pos-product-picker"
          >
            {/* Header */}
            <div className="flex shrink-0 items-start gap-3 border-b border-border p-4 sm:gap-4 sm:p-5">
              <div className="h-24 w-20 flex-shrink-0 overflow-hidden rounded-2xl bg-muted shadow-sm sm:h-28 sm:w-24">
                <img
                  src={getProductImage(pickerProduct, pickerColor)}
                  alt={pName(pickerProduct)}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 min-w-0 pt-1">
                <h3 className="font-bold text-lg leading-tight">
                  {ar ? (pickerProduct as any).nameAr || pickerProduct.name : pName(pickerProduct)}
                </h3>
                <p className="text-base mt-1.5">
                  {pickerProduct.discountPrice ? (
                    <span className="flex items-baseline gap-2">
                      <span className="text-red-600 font-bold text-xl ltr-num">
                        ₪{parseFloat(pickerProduct.discountPrice as string).toFixed(2)}
                      </span>
                      <span className="line-through text-sm text-muted-foreground ltr-num">
                        ₪{parseFloat(pickerProduct.price as string).toFixed(2)}
                      </span>
                    </span>
                  ) : (
                    <span className="font-bold text-xl ltr-num">
                      ₪{parseFloat(pickerProduct.price as string).toFixed(2)}
                    </span>
                  )}
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <p className={`text-sm font-semibold ${pickerAvail <= 3 && pickerAvail > 0 ? "text-orange-500" : "text-muted-foreground"}`}>
                    {ar ? `مخزون: ${pickerProduct.stockQuantity}` : `Stock: ${pickerProduct.stockQuantity}`}
                  </p>
                  {/* The product's cost, behind the cost password. Admins only; never on the customer screen. */}
                  {isAdmin && (
                    <div className="flex items-center gap-1.5">
                      {/* Every invoice and sale of this product (admins only). */}
                      <PosProductSales
                        key={`sales-${pickerProduct.id}`}
                        product={pickerProduct}
                        initialColor={pickerColor}
                        ar={ar}
                        onOpenInvoice={openInvoiceFromSales}
                      />
                      <PosProductCost key={pickerProduct.id} productId={pickerProduct.id} ar={ar} />
                    </div>
                  )}
                </div>
              </div>
              <button
                onClick={() => {
                  setPickerProduct(null);
                  barcodeRef.current?.focus();
                }}
                className="w-11 h-11 flex items-center justify-center rounded-2xl border-2 border-border text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors flex-shrink-0 active:scale-95"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {/* Color */}
              {((pickerProduct.colorVariants as ColorVariant[] | undefined) || []).length > 1 && (
                <div>
                  <label className="text-sm font-bold uppercase tracking-wide text-muted-foreground mb-3 block">
                    {ar ? "اللون" : "Color"}
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {((pickerProduct.colorVariants as ColorVariant[]) || []).map((cv) => (
                      <button
                        key={cv.name}
                        onClick={() => {
                          const sizes = (pickerProduct.sizes as string[]) || [];
                          const inv = cv.sizeInventory as Record<string, number> | undefined;
                          const firstAvail = sizes.find((sz) => inv ? (inv[sz] ?? 0) > 0 : pickerProduct.stockQuantity > 0) ?? "";
                          setPickerColor(cv.name);
                          setPickerSize(firstAvail);
                          setPickerQty(1);
                          setPickerIsHintSize(false);
                        }}
                        className={`flex items-center gap-2 px-4 py-3 text-sm font-semibold border-2 rounded-2xl transition-colors active:scale-95 ${pickerColor === cv.name ? "bg-foreground text-background border-foreground shadow-md" : "border-border hover:bg-muted"}`}
                      >
                        <span
                          className="w-4 h-4 rounded-full border border-white/30 shadow-sm flex-shrink-0"
                          style={{ backgroundColor: cv.colorCode }}
                        />
                        {colourName(cv.name)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Size */}
              {pickerSizes.length > 0 && (
                <div>
                  <label className="text-sm font-bold uppercase tracking-wide text-muted-foreground mb-3 block">
                    {ar ? "المقاس" : "Size"}
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {pickerSizes.map((s) => {
                      const avail = getAvailableStock(pickerProduct, s, pickerColor || undefined);
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => {
                            if (avail > 0) {
                              setPickerSize(s);
                              setPickerIsHintSize(false);
                              setPickerQty((q) => Math.min(q, avail));
                            }
                          }}
                          disabled={avail <= 0}
                          className={`min-w-[64px] h-14 px-4 text-sm font-bold border-2 rounded-2xl transition-colors active:scale-95 ${
                            pickerSize === s && !pickerIsHintSize
                              ? "bg-foreground text-background border-foreground shadow-md"
                              : avail <= 0
                                ? "border-border opacity-30 cursor-not-allowed line-through"
                                : "border-border hover:bg-muted"
                          }`}
                        >
                          <span className="block">{s}</span>
                          {avail > 0 && (
                            <span className={`block text-[11px] font-normal mt-0.5 ${pickerSize === s && !pickerIsHintSize ? "text-background/70" : "text-muted-foreground"}`}>
                              ({avail})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {/* One unified "sell anyway" row for anything not
                      currently purchasable — sizes that are sold out
                      (already tracked, 0 left) and sizes that were never
                      added at all. Lighter pill style on purpose so it
                      reads as a secondary/optional action, not a second
                      set of primary size buttons. Selling one creates
                      (or keeps) the size on the product with its stock
                      netted to 0, so it shows out-of-stock on the site
                      right after — and stays reachable here to sell
                      again anytime, it's never removed from this row. */}
                  {(() => {
                    const depletedSizes = pickerSizes.filter(
                      (s) => getAvailableStock(pickerProduct, s, pickerColor || undefined) <= 0,
                    );
                    const overrideSizes = [
                      ...depletedSizes.map((s) => ({ size: s, isNew: false })),
                      ...pickerHintSizes.map((s) => ({ size: s, isNew: true })),
                    ];
                    if (overrideSizes.length === 0) return null;
                    return (
                      <div className="mt-3 pt-3 border-t border-border">
                        <p className="text-[11px] text-muted-foreground mb-2">
                          {ar ? "مقاسات أخرى:" : "Other sizes:"}
                        </p>
                        <div className="flex gap-1.5 flex-wrap">
                          {overrideSizes.map(({ size: s, isNew }) => {
                            const isSelected = pickerSize === s && pickerIsHintSize;
                            return (
                              <button
                                key={`override-${s}`}
                                type="button"
                                onClick={() => {
                                  setPickerSize(s);
                                  setPickerIsHintSize(true);
                                  setPickerQty(1);
                                }}
                                className={`h-9 px-3 text-xs font-semibold rounded-full transition-colors active:scale-95 flex items-center gap-1.5 ${
                                  isSelected
                                    ? "bg-violet-600 text-white"
                                    : "bg-violet-50 dark:bg-violet-950/30 text-violet-700 dark:text-violet-400 hover:bg-violet-100 dark:hover:bg-violet-950/50"
                                }`}
                                data-testid={`button-picker-override-size-${s}`}
                              >
                                {s}
                                <span className={isSelected ? "text-white/70" : "text-violet-500/70 dark:text-violet-400/60"}>
                                  {isNew ? (ar ? "غير مضاف" : "new") : (ar ? "نفد" : "sold out")}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Quantity */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="text-sm font-bold uppercase tracking-wide text-muted-foreground">
                    {ar ? "الكمية" : "Quantity"}
                  </label>
                  {pickerAvail > 0 && (
                    <span className={`text-sm font-bold ${pickerAvail <= 3 ? "text-orange-500" : "text-muted-foreground"}`}>
                      {ar ? `متاح: ${pickerAvail}` : `Avail: ${pickerAvail}`}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 sm:gap-3">
                  <button
                    onClick={() => setPickerQty((q) => Math.max(1, q - 1))}
                    className="w-14 h-14 flex items-center justify-center border-2 border-border hover:bg-muted rounded-2xl transition-colors active:scale-95 flex-shrink-0"
                    data-testid="picker-qty-minus"
                  >
                    <Minus className="w-5 h-5" />
                  </button>
                  <span className="flex-1 text-center font-bold text-3xl tabular-nums">
                    {pickerQty}
                  </span>
                  <button
                    onClick={() => setPickerQty((q) => pickerAvail > 0 ? Math.min(q + 1, pickerAvail) : q)}
                    disabled={pickerAvail > 0 && pickerQty >= pickerAvail}
                    className="w-14 h-14 flex items-center justify-center border-2 border-border hover:bg-muted rounded-2xl transition-colors active:scale-95 flex-shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
                    data-testid="picker-qty-plus"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                  <button
                    onClick={() => setPickerQty((q) => pickerAvail > 0 ? Math.min(q + 5, pickerAvail) : q)}
                    disabled={pickerAvail > 0 && pickerQty >= pickerAvail}
                    className="h-14 px-5 border-2 border-border hover:bg-muted text-sm font-bold text-muted-foreground rounded-2xl transition-colors active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed flex-shrink-0"
                  >
                    +5
                  </button>
                  {pickerAvail > 0 && pickerQty < pickerAvail && (
                    <button
                      onClick={() => setPickerQty(pickerAvail)}
                      className="h-14 px-4 border-2 border-border hover:bg-muted text-sm font-semibold text-muted-foreground rounded-2xl transition-colors active:scale-95 flex-shrink-0"
                    >
                      {ar ? "الكل" : "Max"}
                    </button>
                  )}
                </div>
              </div>

              {/* Heads-up when about to sell an untracked size */}
              {pickerIsHintSize && (
                <div className="px-3.5 py-3 rounded-2xl bg-violet-50 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800 text-violet-700 dark:text-violet-400 text-xs">
                  {ar
                    ? `سيتم إضافة المقاس "${pickerSize}" للمنتج، وسيظهر بعدها "نفد المخزون" في الموقع.`
                    : `Size "${pickerSize}" will be added to the product and show as out-of-stock on the site.`}
                </div>
              )}

            </div>

            {/* Confirm button */}
            <div className="shrink-0 border-t border-border p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-4">
              <button
                onClick={confirmPicker}
                disabled={pickerAvail <= 0 || (pickerSizes.length > 0 && !pickerSize)}
                className={`w-full h-14 sm:h-16 font-bold text-lg flex items-center justify-center gap-3 transition-colors disabled:opacity-40 disabled:cursor-not-allowed rounded-2xl shadow-sm active:scale-95 ${pickerIsHintSize ? "bg-violet-600 text-white hover:bg-violet-700" : "bg-foreground text-background hover:bg-foreground/90"}`}
                data-testid="button-picker-confirm"
              >
                <Plus className="w-6 h-6" />
                {pickerAvail <= 0
                  ? ar ? "نفد المخزون" : "Out of Stock"
                  : pickerIsHintSize
                    ? ar
                      ? `بيع مقاس غير مضاف (${pickerQty})`
                      : `Sell untracked size (${pickerQty})`
                    : ar
                      ? `إضافة ${pickerQty} للفاتورة`
                      : `Add ${pickerQty} to invoice`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Cart Image Lightbox ──────────────────────────────────────── */}
      {cartImageView && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setCartImageView(null)}
        >
          <div className="relative max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <img
              src={cartImageView.src}
              alt={cartImageView.name}
              className="w-full max-h-[80vh] object-contain rounded-2xl shadow-2xl"
            />
            <p className="text-center text-white text-sm font-semibold mt-3 drop-shadow">
              {cartImageView.name}
            </p>
            <button
              onClick={() => setCartImageView(null)}
              className="absolute -top-3 -right-3 w-10 h-10 bg-background rounded-full flex items-center justify-center shadow-lg hover:bg-muted transition-colors border border-border"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* ── Transaction Detail Modal ─────────────────────────────────── */}
      {expandedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2.5 sm:p-4"
          onClick={closeInvoice}
        >
          <div
            className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            data-testid="pos-order-detail-modal"
          >
            <div className="relative max-h-[46dvh] shrink-0 overflow-y-auto border-b border-border bg-muted/30 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="pe-9 sm:pe-10">
                <h3 className="font-bold text-base flex flex-wrap items-center gap-2">
                  <Receipt className="w-4 h-4" />
                  {ar
                    ? `فاتورة #${expandedOrder.id}`
                    : `Invoice #${expandedOrder.id}`}
                  {isExchangeOrder(expandedOrder.note) && (
                    <span
                      className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300"
                      data-testid="badge-exchange-detail"
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      {ar ? "فاتورة تبديل" : "Exchange invoice"}
                    </span>
                  )}
                  {isDeliverySale(expandedOrder) && (
                    <span className="flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300" data-testid="badge-delivery-detail">
                      <Truck className="w-3 h-3" />
                      {ar ? "توصيل" : "Delivery"}
                    </span>
                  )}
                  {invoiceEdits(expandedOrder).length > 0 && (
                    <span className="flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-700 dark:bg-violet-950 dark:text-violet-300" data-testid="badge-edited-detail">
                      <Pencil className="w-3 h-3" />
                      {ar ? "معدّلة" : "Edited"}
                    </span>
                  )}
                  {isPosCancelled(expandedOrder) && (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:bg-red-950 dark:text-red-300" data-testid="badge-cancelled-detail">
                      {isDeliverySale(expandedOrder) ? (ar ? "ملغي" : "Cancelled") : ar ? "مُعادة بالكامل" : "Returned"}
                    </span>
                  )}
                </h3>
                {getPosOrderSellerName(expandedOrder) && (
                  <p className="text-xs text-muted-foreground mt-1" data-testid="text-cashier-detail">
                    {ar ? "الكاشير: " : "Cashier: "}
                    <bdi className="font-semibold text-foreground">{getPosOrderSellerName(expandedOrder)}</bdi>
                  </p>
                )}
                <div className="text-xs text-muted-foreground mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-2">
                  <Clock className="w-3 h-3" />
                  <span className="ltr-num">{format(new Date(expandedOrder.created_at || expandedOrder.createdAt || Date.now()), "yyyy-MM-dd · hh:mm a")}</span>
                  {!isPosCancelled(expandedOrder) && <span className="mx-1 hidden sm:inline">·</span>}
                  {!isPosCancelled(expandedOrder) && (() => {
                    const method =
                      expandedOrder.payment_method || expandedOrder.paymentMethod || "cash";
                    const isUpdating =
                      updateOrderPaymentMethodMutation.isPending &&
                      (updateOrderPaymentMethodMutation.variables as any)?.id === expandedOrder.id;
                    const isEditingSplit = editingSplitFor === expandedOrder.id;
                    const invoiceTotal =
                      parseFloat(expandedOrder.total_amount ?? expandedOrder.totalAmount ?? 0) || 0;
                    const splitCashVal = parseFloat(splitCashInput) || 0;
                    const splitCardVal = parseFloat(splitCardInput) || 0;
                    const splitEditSum = splitCashVal + splitCardVal;
                    const splitEditDiff = Math.abs(splitEditSum - invoiceTotal);
                    const splitEditValid = splitEditDiff <= 0.01;
                    // Reports sometimes need the method corrected after the
                    // fact (wrong button tapped at checkout) — this lets the
                    // admin flip it here instead of deleting and re-ringing
                    // the whole invoice. Split invoices can be switched too —
                    // doing so moves the full total onto whichever method is
                    // picked (the split is discarded).
                    const doSwitch = (target: "cash" | "card") => {
                      if (method === target) return;
                      if (
                        method === "split" &&
                        !window.confirm(
                          ar
                            ? "هذه فاتورة مختلطة (نقدي + بطاقة). تحويلها سيجعل كامل المبلغ ضمن الطريقة الجديدة ويلغي التقسيم. متابعة؟"
                            : "This is a split (cash + card) invoice. Switching will move the full amount onto the new method and discard the split. Continue?",
                        )
                      ) {
                        return;
                      }
                      updateOrderPaymentMethodMutation.mutate({
                        id: expandedOrder.id,
                        paymentMethod: target,
                      });
                    };
                    // Switching TO مختلط needs a cash/card breakdown instead
                    // of a single click, so it opens an inline entry form —
                    // prefilled with the invoice's current split if it
                    // already has one, blank otherwise (same as checkout).
                    const openSplitEditor = () => {
                      const existingCash =
                        parseFloat(expandedOrder.cash_amount ?? expandedOrder.cashAmount ?? 0) || 0;
                      const existingCard =
                        parseFloat(expandedOrder.card_amount ?? expandedOrder.cardAmount ?? 0) || 0;
                      if (method === "split" && existingCash + existingCard > 0) {
                        setSplitCashInput(existingCash.toFixed(2));
                        setSplitCardInput(existingCard.toFixed(2));
                      } else {
                        setSplitCashInput("");
                        setSplitCardInput("");
                      }
                      setEditingSplitFor(expandedOrder.id);
                    };
                    const confirmSplit = () => {
                      if (!splitEditValid) return;
                      updateOrderPaymentMethodMutation.mutate({
                        id: expandedOrder.id,
                        paymentMethod: "split",
                        cashAmount: splitCashVal,
                        cardAmount: splitCardVal,
                      });
                    };
                    return (
                      <span className="flex items-center gap-1.5 flex-wrap">
                        {method === "split" && !isEditingSplit && (
                          <span className="flex items-center gap-1 text-[11px] font-semibold text-purple-600 dark:text-purple-400">
                            <Split className="w-3 h-3" />
                            {ar ? "مختلط" : "Split"}
                            {" · "}
                            <Banknote className="w-3 h-3" />
                            ₪{(parseFloat(expandedOrder.cash_amount ?? expandedOrder.cashAmount ?? 0) || 0).toFixed(2)}
                            {" · "}
                            <CreditCard className="w-3 h-3" />
                            ₪{(parseFloat(expandedOrder.card_amount ?? expandedOrder.cardAmount ?? 0) || 0).toFixed(2)}
                          </span>
                        )}
                        {!isEditingSplit && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-background p-0.5"
                            data-testid="invoice-payment-method-switcher"
                          >
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => doSwitch("cash")}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                                method === "cash"
                                  ? "bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-300"
                                  : "text-muted-foreground hover:bg-muted"
                              }`}
                              title={ar ? "تحويل إلى نقدي" : "Switch to cash"}
                              data-testid="button-invoice-set-cash"
                            >
                              <Banknote className="w-3 h-3" />
                              {ar ? "نقدي" : "Cash"}
                            </button>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => doSwitch("card")}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                                method === "card"
                                  ? "bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300"
                                  : "text-muted-foreground hover:bg-muted"
                              }`}
                              title={ar ? "تحويل إلى بطاقة" : "Switch to card"}
                              data-testid="button-invoice-set-card"
                            >
                              <CreditCard className="w-3 h-3" />
                              {ar ? "بطاقة" : "Card"}
                            </button>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={openSplitEditor}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                                method === "split"
                                  ? "bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300"
                                  : "text-muted-foreground hover:bg-muted"
                              }`}
                              title={ar ? "تحويل إلى مختلط" : "Switch to split"}
                              data-testid="button-invoice-set-split"
                            >
                              <Split className="w-3 h-3" />
                              {ar ? "مختلط" : "Split"}
                            </button>
                            {isUpdating && (
                              <Loader2 className="w-3 h-3 animate-spin text-muted-foreground me-1" />
                            )}
                          </span>
                        )}
                        {isEditingSplit && (
                          <span
                            className="flex items-center gap-2 flex-wrap rounded-xl border border-border bg-muted/40 px-2 py-1.5"
                            data-testid="invoice-split-editor"
                          >
                            <span className="flex items-center gap-1">
                              <Banknote className="w-3 h-3 text-muted-foreground shrink-0" />
                              <Input
                                autoFocus
                                disabled={isUpdating}
                                value={splitCashInput}
                                onChange={(e) => {
                                  const cash = typedAmount(e.target.value);
                                  setSplitCashInput(cash);
                                  setSplitCardInput((invoiceTotal - (parseFloat(cash) || 0)).toFixed(2));
                                }}
                                type="text"
                                inputMode="decimal"
                                placeholder="₪0"
                                className="h-6 w-16 text-[11px] px-1.5 rounded-md"
                                data-testid="input-invoice-split-cash"
                              />
                            </span>
                            <span className="flex items-center gap-1">
                              <CreditCard className="w-3 h-3 text-muted-foreground shrink-0" />
                              <Input
                                disabled={isUpdating}
                                value={splitCardInput}
                                onChange={(e) => setSplitCardInput(typedAmount(e.target.value))}
                                type="text"
                                inputMode="decimal"
                                placeholder="₪0"
                                className="h-6 w-16 text-[11px] px-1.5 rounded-md"
                                data-testid="input-invoice-split-card"
                              />
                            </span>
                            <button
                              type="button"
                              disabled={isUpdating || !splitEditValid}
                              onClick={confirmSplit}
                              className="flex items-center justify-center w-6 h-6 rounded-full bg-purple-600 hover:bg-purple-700 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              title={ar ? "تأكيد" : "Confirm"}
                              data-testid="button-invoice-split-confirm"
                            >
                              {isUpdating ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => setEditingSplitFor(null)}
                              className="flex items-center justify-center w-6 h-6 rounded-full text-muted-foreground hover:bg-muted transition-colors disabled:opacity-40"
                              title={ar ? "إلغاء" : "Cancel"}
                              data-testid="button-invoice-split-cancel"
                            >
                              <X className="w-3 h-3" />
                            </button>
                            {splitEditSum > 0 && (
                              <span
                                className={`text-[10px] font-semibold w-full ${
                                  splitEditValid ? "text-green-600" : "text-orange-500"
                                }`}
                              >
                                {splitEditValid
                                  ? ar
                                    ? "✓ مجموع الدفع صحيح"
                                    : "✓ Amounts match"
                                  : ar
                                    ? `الفرق: ₪${splitEditDiff.toFixed(2)}`
                                    : `Difference: ₪${splitEditDiff.toFixed(2)}`}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    );
                  })()}
                </div>
                {expandedOrder.note && (
                  isExchangeOrder(expandedOrder.note) && expandedOrderExchangeSummary ? (
                    <div className="mt-2 rounded-xl border border-blue-200 bg-blue-50/70 dark:bg-blue-950/20 p-2.5" data-testid="exchange-note-summary">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <ArrowLeftRight className="w-3.5 h-3.5 shrink-0 text-blue-700 dark:text-blue-300" />
                          <span className="text-[11px] font-bold text-blue-900 dark:text-blue-100">
                            {ar ? "تم التبديل من" : "Exchanged from"}
                          </span>
                          {expandedOrderExchangeSummary.originalInvoiceId && (
                            <button
                              type="button"
                              onClick={() => {
                                if (expandedExchangeOriginalOrder) setExpandedOrder(expandedExchangeOriginalOrder);
                              }}
                              disabled={!expandedExchangeOriginalOrder}
                              className="rounded-full border border-blue-200 bg-background px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-300 ltr-num transition-colors enabled:hover:bg-blue-100 disabled:cursor-default"
                              title={expandedExchangeOriginalOrder ? (ar ? "فتح الفاتورة الأصلية" : "Open original invoice") : undefined}
                              data-testid="button-open-original-exchange-invoice"
                            >
                              {ar ? `فاتورة #${expandedOrderExchangeSummary.originalInvoiceId}` : `Invoice #${expandedOrderExchangeSummary.originalInvoiceId}`}
                            </button>
                          )}
                        </div>
                        <span className="shrink-0 text-[9px] font-semibold text-blue-700 dark:text-blue-300">
                          {expandedExchangeReturnedItems.reduce((sum, item) => sum + item.quantity, 0)} {ar ? "قطعة مُعادة" : "returned"}
                        </span>
                      </div>

                      {expandedExchangeReturnedItems.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {expandedExchangeReturnedItems.map((noteItem, idx) => (
                            <div key={idx} className="flex min-w-0 flex-1 basis-[180px] items-center gap-2 rounded-lg border border-blue-100 bg-background p-1.5">
                              <div className="w-9 h-10 rounded-md overflow-hidden border border-border bg-muted shrink-0">
                                {noteItem.image ? (
                                  <img
                                    src={optimizeCloudinaryUrl(noteItem.image, 120) || noteItem.image}
                                    alt={itemName(noteItem.name, noteItem.productId)}
                                    className="w-full h-full object-cover"
                                    loading="lazy"
                                    onError={(event) => {
                                      event.currentTarget.src = "/placeholder-product.svg";
                                    }}
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-muted-foreground/40">
                                    <Package className="w-4 h-4" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[11px] font-bold leading-tight">
                                  {itemName(noteItem.name, noteItem.productId) || (ar ? `منتج #${noteItem.productId}` : `Product #${noteItem.productId}`)}
                                </p>
                                {(noteItem.size || noteItem.color) && (
                                  <p className="mt-0.5 truncate text-[9px] text-muted-foreground">
                                    {[noteItem.size, noteItem.color].filter(Boolean).join(" · ")}
                                  </p>
                                )}
                              </div>
                              <span className="shrink-0 rounded-full bg-blue-100 dark:bg-blue-900 px-1.5 py-0.5 text-[9px] font-black text-blue-800 dark:text-blue-100 ltr-num">
                                × {noteItem.quantity}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-xs text-amber-600 mt-1 whitespace-pre-line leading-relaxed">
                      📝 {expandedOrder.note}
                    </p>
                  )
                )}
              </div>
              <button
                onClick={closeInvoice}
                className="absolute end-2.5 top-2.5 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:end-4 sm:top-3"
                aria-label={ar ? "إغلاق تفاصيل الفاتورة" : "Close invoice details"}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <PieceReturnNote order={expandedOrder} products={products as unknown as Product[]} ar={ar} onDone={showChangedInvoice} />
              {Array.isArray(expandedOrder.exchangeHistory) && expandedOrder.exchangeHistory.length > 0 && (
                <div className="m-4 mb-2 rounded-xl border border-amber-200 bg-amber-50/60 dark:bg-amber-950/15 p-2.5" data-testid="invoice-exchange-history-detail">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5 text-amber-900 dark:text-amber-100">
                      <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                      <p className="text-[11px] font-bold">
                        {ar ? "تم التبديل منها" : "Exchanged from this invoice"}
                      </p>
                    </div>
                    {expandedOrder.exchangeHistory.length > 1 && (
                      <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[9px] font-bold text-amber-800 dark:text-amber-100">
                        {expandedOrder.exchangeHistory.length} {ar ? "عمليات" : "exchanges"}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {expandedOrder.exchangeHistory.map((event: any, eventIndex: number) => {
                      const linkedInvoice = getLinkedExchangeInvoiceForEvent(Number(expandedOrder.id), event);
                      const returnedProducts: ExchangeDisplayItem[] = (Array.isArray(event?.returnedItems) ? event.returnedItems : [])
                        .map((item: any) => getExchangeDisplayItem(item, expandedOrder));
                      const replacementSource =
                        Array.isArray(event?.replacementItems) && event.replacementItems.length > 0
                          ? event.replacementItems
                          : Array.isArray(linkedInvoice?.items)
                            ? linkedInvoice.items
                            : [];
                      const newProducts: ExchangeDisplayItem[] = replacementSource.map((item: any) =>
                        getExchangeDisplayItem(item, linkedInvoice),
                      );

                      return (
                        <div key={eventIndex} className="rounded-xl border border-amber-200 bg-background p-2">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              {event?.exchangedAt && (
                                <span className="text-[9px] text-muted-foreground ltr-num">
                                  {format(new Date(event.exchangedAt), "yyyy-MM-dd · HH:mm")}
                                </span>
                              )}
                              {event?.override && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-1.5 py-0.5 text-[8px] font-bold text-red-700 dark:text-red-300">
                                  <ShieldAlert className="w-2.5 h-2.5" />
                                  {ar ? "استثناء إداري" : "Admin override"}
                                </span>
                              )}
                            </div>
                            {linkedInvoice && (
                              <button
                                type="button"
                                onClick={() => setExpandedOrder(linkedInvoice)}
                                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-1 text-[9px] font-bold text-blue-700 transition-colors hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-200 ltr-num"
                                title={ar ? "فتح فاتورة التبديل" : "Open exchange invoice"}
                              >
                                <Receipt className="w-3 h-3" />
                                {ar ? `فاتورة #${linkedInvoice.id}` : `Invoice #${linkedInvoice.id}`}
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] gap-1.5 items-start">
                            <div className="min-w-0">
                              <p className="mb-1 text-[9px] font-bold text-amber-800 dark:text-amber-200">
                                {ar ? "المنتج المُعاد" : "Returned"}
                              </p>
                              <div className="space-y-1">
                                {returnedProducts.map((item, itemIndex) => (
                                  <ExchangeHistoryProductCard key={itemIndex} item={item} tone="returned" ar={ar} />
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center justify-center pt-6 text-blue-600 dark:text-blue-300">
                              <ArrowLeftRight className="w-4 h-4" />
                            </div>

                            <div className="min-w-0">
                              <p className="mb-1 text-[9px] font-bold text-blue-700 dark:text-blue-300">
                                {ar ? "المنتج الجديد" : "New product"}
                              </p>
                              <div className="space-y-1">
                                {newProducts.length > 0 ? (
                                  newProducts.map((item: ExchangeDisplayItem, itemIndex: number) => (
                                    <ExchangeHistoryProductCard key={itemIndex} item={item} tone="new" ar={ar} />
                                  ))
                                ) : (
                                  <div className="rounded-lg border border-dashed border-blue-200 px-2 py-3 text-center text-[8px] text-muted-foreground">
                                    {ar ? "تفاصيل المنتج غير متوفرة" : "Product details unavailable"}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {(expandedOrder.items || []).length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-10">
                  {ar ? "لا توجد تفاصيل" : "No details available"}
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {swappableLines(expandedOrder).length > 1 && (
                    <div className="px-4 py-2.5">
                      <SwapTickAll all={swappableLines(expandedOrder)} ticked={tickedOn(expandedOrder)} ar={ar} onChange={(lines) => setTicked(expandedOrder, lines)} />
                    </div>
                  )}
                  {(expandedOrder.items || []).map((item: any, i: number) => {
                    const swappable = swappableLines(expandedOrder), canTick = swappable.length > 1 && swappable.includes(i), ticked = tickedOn(expandedOrder).includes(i);
                    const isExchangeDetail = isExchangeOrder(expandedOrder.note);
                    const itemProductId = Number(item.productId ?? item.product_id ?? 0);
                    const matchedProduct = products.find(
                      (p: Product) =>
                        isExchangeDetail
                          ? Number(p.id) === itemProductId
                          : p.id === (item.productId || item.product_id),
                    );
                    const matchedVariants =
                      ((matchedProduct?.colorVariants as ColorVariant[] | undefined) || []);
                    const imgSrc = matchedProduct
                      ? item.color
                        ? matchedVariants.find((cv) => cv.name === item.color)?.mainImage ||
                          matchedProduct.mainImage ||
                          (isExchangeDetail ? matchedVariants[0]?.mainImage : "")
                        : matchedProduct.mainImage ||
                          (isExchangeDetail ? matchedVariants[0]?.mainImage : "")
                      : isExchangeDetail
                        ? item.mainImage || item.image || item.imageUrl || null
                        : null;
                    return (
                      <div
                        key={i}
                        className={`flex items-center gap-3 px-4 py-3 transition-colors ${ticked ? "bg-blue-50 dark:bg-blue-950/25" : "hover:bg-muted/20"} ${canTick ? "cursor-pointer" : ""}`}
                        onClick={canTick ? () => tickPiece(expandedOrder, i) : undefined}
                      >
                        {canTick && (
                          <SwapTick ticked={ticked} label={`${ar ? "تبديل مع غيرها:" : "Swap with others:"} ${itemName(item.name, item.productId)} ${item.size || ""}`} onChange={() => tickPiece(expandedOrder, i)} testId={`tick-swap-item-${i}`} />
                        )}
                        <div className="relative flex-shrink-0">
                          <div className="w-14 h-16 rounded-lg overflow-hidden bg-muted border border-border">
                            {imgSrc ? (
                              <img
                                src={isExchangeDetail ? optimizeCloudinaryUrl(imgSrc, 180) || imgSrc : imgSrc}
                                alt={itemName(item.name, item.productId)}
                                className="w-full h-full object-cover"
                                loading="lazy"
                                onError={(event) => {
                                  event.currentTarget.src = "/placeholder-product.svg";
                                }}
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Package className="w-5 h-5 opacity-20" />
                              </div>
                            )}
                          </div>
                          <div className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-foreground text-background text-[10px] font-bold flex items-center justify-center shadow">
                            {item.quantity || 1}
                          </div>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold leading-tight truncate">
                            {itemName(item.name, item.productId)}
                          </p>
                          {(item.size || item.color) && (
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              {item.size && (
                                <span className="text-[10px] font-medium bg-muted px-1.5 py-0.5 rounded">
                                  {item.size}
                                </span>
                              )}
                              {item.color && (
                                <span className="text-[10px] text-muted-foreground">
                                  {colourName(item.color)}
                                </span>
                              )}
                            </div>
                          )}
                          <p className="text-[11px] text-muted-foreground mt-1 ltr-num">
                            ₪{parseFloat(item.price || 0).toFixed(2)} ×{" "}
                            {item.quantity || 1}
                          </p>
                        </div>
                        <div className="flex-shrink-0 flex flex-col items-end">
                          <p className="text-base font-bold ltr-num">
                            ₪{(parseFloat(item.price || 0) * (item.quantity || 1)).toFixed(2)}
                          </p>
                          {swappable.includes(i) && tickedOn(expandedOrder).length === 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSwapTarget({ order: expandedOrder, itemIndexes: [i] });
                                }}
                                className="mt-1.5 inline-flex h-8 items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-950"
                                title={ar ? "تبديل هذه القطعة بمقاس أو لون أو موديل آخر" : "Swap this piece for another size, colour or model"}
                                data-testid={`button-swap-item-${i}`}
                              >
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                                {ar ? "تبديل" : "Swap"}
                              </button>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {renderSwapHistory(expandedOrder.swapHistory, "m-4 mt-3", "invoice-swap-history-detail")}
              <InvoiceEditsNote order={expandedOrder} products={products as unknown as Product[]} ar={ar} className="m-4 mt-3" />
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3 sm:px-5 sm:py-4">
              {tickedOn(expandedOrder).length > 0 && (
                <SwapTicked
                  count={tickedOn(expandedOrder).length}
                  ar={ar}
                  onSwap={() => setSwapTarget({ order: expandedOrder, itemIndexes: tickedOn(expandedOrder) })}
                  onClear={() => setTicked(expandedOrder, [])}
                />
              )}
              <div>
                {getPosOrderDiscount(expandedOrder) > 0 && !isPosCancelled(expandedOrder) && (
                  <div className="flex items-center gap-3 text-sm text-muted-foreground mb-1">
                    <span>
                      {ar ? "المجموع الفرعي" : "Subtotal"}:{" "}
                      <span className="font-semibold ltr-num">
                        ₪{getPosOrderStoredSubtotal(expandedOrder).toFixed(2)}
                      </span>
                    </span>
                    <span className="text-amber-700 dark:text-amber-300">
                      {ar ? "خصم" : "Discount"}:{" "}
                      <span className="font-semibold ltr-num">
                        - ₪{getPosOrderDiscount(expandedOrder).toFixed(2)}
                      </span>
                    </span>
                  </div>
                )}
                <span className="text-sm text-muted-foreground">
                  {isPosCancelled(expandedOrder) ? (ar ? "كان إجماليها" : "Its total was") : ar ? "إجمالي الفاتورة" : "Invoice Total"}
                </span>
                <div className={`mx-2 text-xl font-bold ltr-num ${isPosCancelled(expandedOrder) ? "text-muted-foreground line-through" : ""}`}>
                  ₪{(isPosCancelled(expandedOrder) ? getPosOrderTotal(expandedOrder) : getPosOrderTotal(expandedOrder) - saleOf(expandedOrder).lines.reduce((s, l) => s + l.returned * l.paid, 0)).toFixed(2)}
                </div>
              </div>
              <div className="flex w-full gap-2">
                {!isPosCancelled(expandedOrder) && (
                  <button
                    onClick={() => reprintOrder(expandedOrder)}
                    className="flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 text-[13px] font-semibold transition-colors border-border bg-background hover:bg-muted"
                    data-testid="button-reprint-order-detail"
                  >
                    <Printer className="h-4 w-4" />
                    {ar ? "طباعة" : "Print"}
                  </button>
                )}
                {isAdmin && typeof expandedOrder.id === "number" && canEditInvoice(expandedOrder) && (
                  <button
                    onClick={() => setEditTarget(expandedOrder)}
                    className="flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 text-[13px] font-semibold transition-colors border-border bg-background hover:bg-muted"
                    data-testid="button-edit-order-detail"
                  >
                    <Pencil className="h-4 w-4" />
                    {ar ? "تعديل" : "Edit"}
                  </button>
                )}
                {isAdmin && !isDeliverySale(expandedOrder) && !isPosCancelled(expandedOrder) && !hasExchangeInvoice(expandedOrder) && (
                  <button
                    onClick={() => setPieceReturn(expandedOrder)}
                    className="flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 text-[13px] font-semibold transition-colors border-orange-600 bg-orange-600 text-white hover:bg-orange-700"
                    data-testid="button-return-order-detail"
                  >
                    <Undo2 className="h-4 w-4" />
                    {ar ? "مرتجع" : "Return"}
                  </button>
                )}
                <button
                  onClick={() => setDeleteOrderConfirm(expandedOrder)}
                  className="flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 text-[13px] font-semibold transition-colors border-red-300 bg-background text-red-600 hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-950/30"
                  data-testid="button-delete-order-detail"
                >
                  <Trash2 className="h-4 w-4" />
                  {ar ? "حذف" : "Delete"}
                </button>
              </div>
              {/* Out of the way while pieces are ticked for a swap: the two big buttons would sit one under the other. */}
              {isAdmin && isDeliverySale(expandedOrder) && !isPosCancelled(expandedOrder) && !hasExchangeInvoice(expandedOrder) && tickedOn(expandedOrder).length === 0 && (
                <button
                  type="button"
                  onClick={() => setPieceReturn(expandedOrder)}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 text-[15px] font-bold text-white transition-colors hover:bg-orange-700"
                  data-testid="button-delivery-came-back"
                >
                  <Undo2 className="h-[18px] w-[18px]" />
                  {ar ? "أُعيد الطلب — إلغاء" : "It came back — cancel it"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Delivery invoice: swap a piece on the invoice itself ──────── */}
      {swapTarget && (
        <InvoiceSwapDialog
          key={`${swapTarget.order.id}-${swapTarget.itemIndexes.join("-")}`}
          order={swapTarget.order}
          itemIndexes={swapTarget.itemIndexes}
          products={products as unknown as Product[]}
          ar={ar}
          keyboardOpen={!!oskTarget}
          override={!!swapTarget.override}
          onClose={() => setSwapTarget(null)}
          onSwapped={(updated: any, money) => {
            setSwapTarget(null);
            // The exchange window shows the changed invoice too (it was swapped from there).
            const fromExchange = exchangeOrder?.id === updated.id;
            const changed = { ...swapTarget.order, ...updated, total_amount: updated.totalAmount, created_at: swapTarget.order.created_at ?? updated.createdAt };
            if (fromExchange) setExchangeOrder(changed);
            showChangedInvoice(updated);
            if (!money) return;
            setDone({
              id: Date.now(),
              title: ar ? "تم التبديل" : "Swapped",
              number: `#${updated.id}`,
              ...money,
              // The exchange window closes with it.
              after: fromExchange ? closeExchange : undefined,
            });
          }}
        />
      )}

      {/* ── Cash taken out of the drawer ─────────────────────────────── */}
      {cashOpen && currentUser && (
        <CashWithdrawals
          ar={ar}
          user={currentUser}
          userName={(currentUser?.fullName || "").trim()}
          lifted={!!oskTarget && !takesNumbers(oskTarget)}
          onClose={() => setCashOpen(false)}
          onTaken={(amount, reason, waiting) => {
            setCashOpen(false);
            setDone({
              id: Date.now(),
              title: ar ? "تم تسجيل السحب" : "Saved",
              number: `₪${amount.toFixed(2)}`,
              note: [reason, waiting ? (ar ? "لا يوجد اتصال: حُفظ على الجهاز وسيُرسل تلقائياً عند عودته." : "No connection: kept on this device, it is sent by itself when it is back.") : ""].filter(Boolean).join(" · ") || undefined,
            });
          }}
        />
      )}

      {/* ── An invoice put right after the sale ──────────────────────── */}
      {editTarget && (
        <InvoiceEditDialog
          key={editTarget.id}
          order={editTarget}
          products={products as unknown as Product[]}
          ar={ar}
          lifted={!!oskTarget && !takesNumbers(oskTarget)}
          onClose={() => setEditTarget(null)}
          onSaved={(updated: any) => {
            setEditTarget(null);
            showChangedInvoice(updated);
          }}
        />
      )}

      {/* ── Pieces that came back: a delivery, or a return at the shop ── */}
      {pieceReturn && (
        <PieceReturnDialog
          key={pieceReturn.id}
          order={pieceReturn}
          products={products as unknown as Product[]}
          ar={ar}
          onClose={() => setPieceReturn(null)}
          onDone={(updated: any, money) => {
            setPieceReturn(null);
            showChangedInvoice(updated);
            if (money) setDone({ id: Date.now(), title: ar ? "تم الإرجاع" : "Returned", number: `#${updated.id}`, ...money });
          }}
        />
      )}

      {/* ── Exchange modal ──────────────────────────────────────────── */}
      {exchangeMode && (
        <div
          className={`fixed inset-0 z-50 flex ${oskTarget ? "items-start pt-4" : "items-center"} justify-center bg-black/60 p-2 sm:p-4 transition-[padding-top] duration-200`}
          {...outsideExchange}
        >
          <div
            className={`bg-background border border-border w-full max-w-3xl shadow-2xl rounded-xl overflow-hidden ${oskTarget ? "max-h-[max(14rem,calc(100dvh-26rem))]" : "max-h-[94dvh]"} flex flex-col transition-[max-height] duration-200`}
            onClick={(e) => e.stopPropagation()}
            data-testid="pos-exchange-modal"
          >
            {/* Header */}
            <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between border-b border-border bg-blue-50 px-4 py-3.5 dark:bg-blue-950/20 sm:px-5 sm:py-4">
              <h3 className="font-bold flex items-center gap-2 text-blue-700 dark:text-blue-300">
                <ArrowLeftRight className="w-5 h-5" />
                {ar ? "تبديل المنتجات" : "Exchange Products"}
              </h3>
              <button
                onClick={closeExchange}
                className="-m-2.5 p-2.5 text-muted-foreground hover:text-foreground"
                aria-label={ar ? "إغلاق" : "Close"}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-3.5 sm:p-5">
              {/* Policy reminder */}
              <div className="flex items-start gap-2 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <div className="space-y-0.5">
                  <p className="font-semibold">{ar ? "سياسة التبديل" : "Exchange Policy"}</p>
                  <p>{ar ? "مدة التبديل: يومان (٤٨ ساعة) من تاريخ الشراء فقط" : "Exchange window: 2 days (48 h) from purchase date only"}</p>
                  <p>{ar ? "القطع الرسمية (فساتين) لا تبدل · لا يوجد إرجاع لجميع القطع" : "Formal dresses cannot be exchanged · No refunds on any items"}</p>
                </div>
              </div>

              {/* Search */}
              <div className="flex gap-2">
                <Input
                  ref={exchangeSearchRef}
                  value={exchangeSearch}
                  onChange={(e) => {
                    setExchangeSearch(e.target.value);
                    invoiceTyped(e.target.value, (code, quiet) => void searchExchange(code, quiet), 600);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void searchExchange();
                  }}
                  placeholder={ar ? "رقم الفاتورة..." : "Invoice number..."}
                  className="flex-1"
                  inputMode="numeric"
                  enterKeyHint="search"
                  autoComplete="off"
                  data-codes=""
                  data-testid="input-exchange-search"
                />
                {mobileOS && (
                  <ScanButton
                    ar={ar}
                    title={ar ? "جارٍ البحث عن باركود الفاتورة" : "Looking for the invoice's barcode"}
                    onCode={(code) => () => {
                      void searchExchange(code);
                    }}
                    className="flex w-12 shrink-0 items-center justify-center rounded-lg border border-border text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                    testId="button-scan-exchange"
                  />
                )}
                <button
                  onClick={() => void searchExchange()}
                  className="px-4 py-2 bg-foreground text-background hover:bg-foreground/90 font-medium text-sm transition-colors rounded"
                  data-testid="button-exchange-search"
                >
                  {ar ? "بحث" : "Search"}
                </button>
              </div>

              {exchangeOrder && (() => {
                const expired = isExchangeExpired(exchangeOrder);
                const exchangeInvoice = isExchangeOrder(exchangeOrder.note);
                const exchangeHistory = Array.isArray(exchangeOrder.exchangeHistory) ? exchangeOrder.exchangeHistory : [];
                const hasPreviousExchanges = exchangeHistory.length > 0;
                const exchangeBlocked = (expired || exchangeInvoice) && !exchangeOverride;
                const orderDate = new Date(exchangeOrder.created_at || exchangeOrder.createdAt || "");
                const daysPassed = Math.floor((Date.now() - orderDate.getTime()) / 86400000);
                const exchangedQtyForItem = (item: any) =>
                  exchangeHistory.reduce((eventSum: number, event: any) =>
                    eventSum + (Array.isArray(event?.returnedItems) ? event.returnedItems : []).reduce((sum: number, oldItem: any) => {
                      const sameVariant =
                        Number(oldItem.productId ?? oldItem.product_id) === Number(item.productId ?? item.product_id) &&
                        String(oldItem.size || "") === String(item.size || "") &&
                        String(oldItem.color || "") === String(item.color || "");
                      return sameVariant ? sum + Math.max(0, Number(oldItem.quantity) || 0) : sum;
                    }, 0), 0);
                // The pieces that can be swapped: still with the customer, and of a kind the shop exchanges.
                const tickable = (exchangeOrder.items || []).flatMap((item: any, i: number) => ((Number(item.quantity) || 0) > exchangedQtyForItem(item) && !(getItemCategoryId(item) === DRESSES_CATEGORY_ID && !exchangeOverride && !dressOverrideItems.has(i)) ? [i] : []));

                return (
                  <>
                    {/* Invoice meta */}
                    <div className="text-sm font-semibold text-muted-foreground border-b border-border pb-2 flex items-center justify-between">
                      <span>
                        {ar ? "فاتورة " : "Invoice "}<span className="ltr-num">#{exchangeOrder.id}</span>
                        {" · "}<span className="ltr-num">₪{parseFloat(exchangeOrder.total_amount || exchangeOrder.totalAmount || 0).toFixed(2)}</span>
                      </span>
                      <span className="text-xs font-normal">
                        {format(orderDate, "yyyy-MM-dd")}
                        {" · "}
                        <span className={expired ? "text-red-600 font-semibold" : "text-green-600"}>
                          {ar
                            ? expired
                              ? `منذ ${daysPassed} يوم — خارج مدة التبديل`
                              : `منذ ${daysPassed} يوم — ضمن المدة`
                            : expired
                              ? `${daysPassed}d ago — outside window`
                              : `${daysPassed}d ago — within window`}
                        </span>
                      </span>
                    </div>

                    {/* Exchange invoices are locked from another exchange by policy. */}
                    {exchangeInvoice && !exchangeOverride && (
                      <div className="rounded-xl border-2 border-red-500 bg-red-50 dark:bg-red-950/30 p-4 space-y-3" data-testid="exchange-invoice-locked-alert">
                        <div className="flex items-start gap-3">
                          <Ban className="w-7 h-7 text-red-600 shrink-0 mt-0.5" />
                          <div className="flex-1">
                            <p className="text-sm font-bold text-red-700 dark:text-red-300">
                              {ar ? "هذه فاتورة تبديل — منتجاتها لا تبدل مرة أخرى" : "This is an exchange invoice — its products cannot be exchanged again"}
                            </p>
                            <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                              {ar ? "يمكن للمدير فقط عمل استثناء ومتابعة التبديل." : "Only an admin can make an exception and continue."}
                            </p>
                          </div>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setExchangeOverride(true)}
                            className="w-full h-9 rounded-lg bg-red-600 text-white hover:bg-red-700 text-xs font-bold flex items-center justify-center gap-2"
                            data-testid="button-exchange-invoice-override"
                          >
                            <ShieldAlert className="w-4 h-4" />
                            {ar ? "استثناء إداري ومتابعة" : "Admin exception & continue"}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Any previous exchange is always visible, including the exact products/quantities. */}
                    {hasPreviousExchanges && (
                      <div className="rounded-xl border-2 border-amber-300 bg-amber-50 dark:bg-amber-950/20 p-4 space-y-3" data-testid="exchange-history-alert">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                          <div className="flex-1">
                            <p className="text-sm font-bold text-amber-800 dark:text-amber-200">
                              {ar ? `تنبيه: تم التبديل من هذه الفاتورة سابقاً (${exchangeHistory.length})` : `Alert: this invoice was exchanged before (${exchangeHistory.length})`}
                            </p>
                            <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                              {ar ? "لا يمكن اختيار الكميات التي تم تبديلها سابقاً لأنها أُعيدت إلى المتجر ولم تعد مع الزبون." : "Previously exchanged quantities cannot be selected again because they were returned to the store and are no longer with the customer."}
                            </p>
                          </div>
                        </div>
                        <div className="space-y-2 max-h-44 overflow-y-auto">
                          {exchangeHistory.map((event: any, eventIndex: number) => {
                            const linkedInvoice = getLinkedExchangeInvoiceForEvent(Number(exchangeOrder.id), event);
                            return (
                              <div key={eventIndex} className="rounded-xl border border-amber-200 dark:border-amber-800 bg-background/70 p-3 space-y-2.5">
                                <div className="flex items-start justify-between gap-2 flex-wrap">
                                  <div>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-[11px] font-bold">{ar ? `عملية تبديل ${eventIndex + 1}` : `Exchange ${eventIndex + 1}`}</span>
                                      {linkedInvoice && (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-300 ltr-num">
                                          {ar ? `فاتورة التبديل #${linkedInvoice.id}` : `Exchange invoice #${linkedInvoice.id}`}
                                        </span>
                                      )}
                                    </div>
                                    {event?.exchangedAt && <p className="text-[10px] text-muted-foreground ltr-num mt-1">{format(new Date(event.exchangedAt), "yyyy-MM-dd · HH:mm")}</p>}
                                  </div>
                                </div>
                                <div className="space-y-2">
                                  <div>
                                    <p className="text-[10px] font-bold text-amber-800 dark:text-amber-200 mb-1">{ar ? "القطع التي تم تبديلها" : "Returned / exchanged items"}</p>
                                    <div className="space-y-1.5">
                                      {(event.returnedItems || []).map((histItem: any, histIndex: number) => (
                                        <div key={histIndex} className="rounded-lg border border-amber-100 bg-amber-50/70 px-2.5 py-2 text-[11px]">
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                              <p className="font-semibold truncate">{itemName(histItem.name, histItem.productId) || (ar ? `منتج #${histItem.productId}` : `Product #${histItem.productId}`)}</p>
                                              <div className="flex flex-wrap items-center gap-1 mt-1 text-[10px] text-amber-800 dark:text-amber-200">
                                                {histItem.productId ? <span className="px-1.5 py-0.5 rounded bg-background border border-amber-200 ltr-num">ID #{histItem.productId}</span> : null}
                                                {histItem.size ? <span className="px-1.5 py-0.5 rounded bg-background border border-amber-200">{histItem.size}</span> : null}
                                                {histItem.color ? <span className="px-1.5 py-0.5 rounded bg-background border border-amber-200">{histItem.color}</span> : null}
                                              </div>
                                            </div>
                                            <span className="font-bold shrink-0 ltr-num">× {histItem.quantity}</span>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                  {Array.isArray(event.replacementItems) && event.replacementItems.length > 0 && (
                                    <div className="pt-1.5 border-t border-amber-200 dark:border-amber-800">
                                      <p className="text-[10px] font-bold text-blue-700 dark:text-blue-300 mb-1">{ar ? "القطع البديلة" : "Replacement items"}</p>
                                      <div className="space-y-1.5">
                                        {event.replacementItems.map((histItem: any, histIndex: number) => (
                                          <div key={histIndex} className="rounded-lg border border-blue-100 bg-blue-50/70 px-2.5 py-2 text-[11px]">
                                            <div className="flex items-start justify-between gap-2">
                                              <div className="min-w-0">
                                                <p className="font-semibold truncate">{itemName(histItem.name, histItem.productId) || (ar ? `منتج #${histItem.productId}` : `Product #${histItem.productId}`)}</p>
                                                <div className="flex flex-wrap items-center gap-1 mt-1 text-[10px] text-blue-800 dark:text-blue-200">
                                                  {histItem.productId ? <span className="px-1.5 py-0.5 rounded bg-background border border-blue-200 ltr-num">ID #{histItem.productId}</span> : null}
                                                  {histItem.size ? <span className="px-1.5 py-0.5 rounded bg-background border border-blue-200">{histItem.size}</span> : null}
                                                  {histItem.color ? <span className="px-1.5 py-0.5 rounded bg-background border border-blue-200">{histItem.color}</span> : null}
                                                </div>
                                              </div>
                                              <span className="font-bold shrink-0 ltr-num">× {histItem.quantity}</span>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Big expired warning */}
                    {expired && !exchangeOverride && !exchangeInvoice && (
                      <div className="rounded-xl border-2 border-red-400 bg-red-50 dark:bg-red-950/30 p-5 text-center space-y-3" data-testid="exchange-expired-alert">
                        <ShieldAlert className="w-12 h-12 text-red-500 mx-auto" />
                        <p className="text-red-700 dark:text-red-300 font-bold text-base leading-snug">
                          {ar
                            ? "⚠️ تجاوزت هذه الفاتورة مدة التبديل المسموح بها (٢ يوم)"
                            : "⚠️ This invoice has passed the 2-day exchange window"}
                        </p>
                        <p className="text-red-600 dark:text-red-400 text-sm">
                          {ar
                            ? `مضى ${daysPassed} يوم على الشراء. التبديل غير مسموح به عادةً.`
                            : `${daysPassed} days have passed since purchase. Exchange is normally not permitted.`}
                        </p>
                        <div className="flex gap-2 justify-center pt-1">
                          <button
                            onClick={closeExchange}
                            className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted font-medium"
                            data-testid="button-exchange-cancel"
                          >
                            {ar ? "إلغاء" : "Cancel"}
                          </button>
                          {isAdmin && (
                            <button
                              onClick={() => setExchangeOverride(true)}
                              className="px-5 py-2 text-sm bg-red-600 text-white hover:bg-red-700 rounded-lg font-bold flex items-center gap-2 shadow-md"
                              data-testid="button-exchange-override"
                            >
                              <ShieldAlert className="w-4 h-4" />
                              {ar ? "استثناء إداري ومتابعة" : "Admin exception & continue"}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Override confirmation banner */}
                    {exchangeOverride && (
                      <div className="flex items-center gap-2 bg-red-100 dark:bg-red-950/40 border border-red-300 dark:border-red-700 rounded-lg px-3 py-2 text-xs text-red-700 dark:text-red-300 font-semibold" data-testid="exchange-override-banner">
                        <ShieldAlert className="w-4 h-4 shrink-0 text-red-500" />
                        {ar
                          ? "⚠️ الاستثناء الإداري فعال لهذه العملية — يمكن تجاوز قيود المدة/فاتورة التبديل/التصنيف فقط"
                          : "⚠️ Admin exception is active for this exchange"}
                      </div>
                    )}

                    {/* Items list — only show when not blocked by expired warning */}
                    {!exchangeBlocked && (
                      <div className="space-y-2.5">
                        {tickable.length > 1 && <SwapTickAll all={tickable} ticked={tickedOn(exchangeOrder)} ar={ar} onChange={(lines) => setTicked(exchangeOrder, lines)} />}
                        {/* Global dress-override warning banner */}
                        {dressOverrideItems.size > 0 && (
                          <div className="flex items-start gap-2 bg-red-50 dark:bg-red-950/30 border-2 border-red-400 dark:border-red-600 rounded-xl p-4" data-testid="dress-override-banner">
                            <ShieldAlert className="w-6 h-6 text-red-500 shrink-0 mt-0.5" />
                            <div>
                              <p className="text-sm font-bold text-red-700 dark:text-red-300">
                                {ar ? "⚠️ تنبيه: أنت تحاول تبديل فساتين!" : "⚠️ Warning: You are exchanging dresses!"}
                              </p>
                              <p className="text-xs text-red-600 dark:text-red-400 mt-0.5 leading-relaxed">
                                {ar
                                  ? "الفساتين لا تبدل حسب سياسة المتجر. هذا التبديل استثنائي ويجب أن يتم بموافقة المدير."
                                  : "Dresses are non-exchangeable per store policy. This is an admin exception and requires manager approval."}
                              </p>
                            </div>
                          </div>
                        )}
                        {(exchangeOrder.items || []).map((item: any, i: number) => {
                          const catId = getItemCategoryId(item);
                          const isDress = catId === DRESSES_CATEGORY_ID;
                          const alreadyExchanged = exchangedQtyForItem(item);
                          // A quantity already returned in a previous exchange is physically back
                          // in the store, so it is no longer with the customer and can never be
                          // selected again. Admin exception only bypasses policy restrictions
                          // (date/category/exchange-invoice), never ownership/history quantity.
                          const maxEligibleQty = Math.max(
                            0,
                            (Number(item.quantity) || 0) - alreadyExchanged,
                          );
                          const productInfo = (products as Product[]).find(
                            (product) => product.id === Number(item.productId ?? item.product_id),
                          );
                          const dressUnlocked = exchangeOverride || (isDress && dressOverrideItems.has(i));
                          const dressBlocked = isDress && !dressUnlocked;
                          const previouslyFullyExchanged = alreadyExchanged > 0 && maxEligibleQty <= 0;
                          const canTick = tickable.length > 1 && tickable.includes(i), ticked = tickedOn(exchangeOrder).includes(i);
                          return (
                            <div
                              key={i}
                              className={`flex items-center gap-3 border p-3 rounded-xl ${
                                previouslyFullyExchanged
                                  ? "border-amber-300 bg-amber-50/60 dark:bg-amber-950/20"
                                  : isDress
                                    ? dressUnlocked
                                      ? "border-red-400 bg-red-50/80 dark:bg-red-950/30 ring-2 ring-red-400/40"
                                      : "border-red-200 bg-red-50 dark:bg-red-950/20"
                                    : ticked
                                      ? "border-blue-500 bg-blue-50 dark:border-blue-600 dark:bg-blue-950/25"
                                      : "border-border"
                              } ${canTick ? "cursor-pointer" : ""}`}
                              onClick={canTick ? () => tickPiece(exchangeOrder, i) : undefined}
                              data-testid={`exchange-item-${i}`}
                            >
                              {canTick && (
                                <SwapTick ticked={ticked} label={`${ar ? "تبديل مع غيرها:" : "Swap with others:"} ${itemName(item.name, item.productId)} ${item.size || ""}`} onChange={() => tickPiece(exchangeOrder, i)} testId={`tick-exchange-item-${i}`} />
                              )}
                              <img
                                src={productInfo ? getProductImage(productInfo, item.color) : "/placeholder-product.svg"}
                                alt={itemName(item.name || productInfo?.name || "", item.productId)}
                                className="w-14 h-14 rounded-lg object-cover border border-border bg-muted shrink-0"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).src = "/placeholder-product.svg";
                                }}
                              />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium leading-snug flex items-center gap-x-1.5 gap-y-1 flex-wrap">
                                  <span className="line-clamp-2 min-w-0">{itemName(item.name, item.productId)}</span>
                                  {isDress && (
                                    <span className="inline-flex items-center gap-1 text-[10px] bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 px-1.5 py-0.5 rounded font-semibold border border-red-200 dark:border-red-700">
                                      <Ban className="w-2.5 h-2.5" />
                                      {ar ? "لا يبدل" : "No Exchange"}
                                    </span>
                                  )}
                                  {alreadyExchanged > 0 && (
                                    <span className="inline-flex items-center gap-1 text-[10px] bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-semibold border border-amber-200 dark:border-amber-700">
                                      <ArrowLeftRight className="w-2.5 h-2.5" />
                                      {ar ? `تم تبديل ${alreadyExchanged}` : `${alreadyExchanged} already exchanged`}
                                    </span>
                                  )}
                                </p>
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                                  <span>{[item.size, colourName(item.color)].filter(Boolean).join(" · ")}</span>
                                  {(Number(item.quantity) || 1) > 1 && (
                                    <span className="whitespace-nowrap font-semibold text-foreground">
                                      {ar ? `في الفاتورة ${pieceCount(Number(item.quantity), true)}` : `${pieceCount(Number(item.quantity), false)} on the invoice`}
                                    </span>
                                  )}
                                </p>
                                {alreadyExchanged > 0 && !exchangeOverride && (
                                  <p className={`text-[11px] font-semibold mt-1 ${maxEligibleQty > 0 ? "text-amber-700 dark:text-amber-300" : "text-red-600 dark:text-red-400"}`}>
                                    {ar
                                      ? maxEligibleQty > 0
                                        ? `المتبقي المسموح للتبديل: ${maxEligibleQty}`
                                        : "لا توجد كمية متبقية للتبديل"
                                      : maxEligibleQty > 0
                                        ? `Remaining eligible quantity: ${maxEligibleQty}`
                                        : "No eligible quantity remains"}
                                  </p>
                                )}
                              </div>

                              {previouslyFullyExchanged ? (
                                <span
                                  className="text-[10px] font-bold text-red-600 dark:text-red-400 shrink-0 text-center leading-tight"
                                  title={ar ? "أُعيدت هذه القطعة إلى المتجر ولم تعد مع الزبون" : "This item was returned to the store and is no longer with the customer"}
                                  data-testid={`label-already-exchanged-${i}`}
                                >
                                  {ar ? "تم تبديله\nغير متاح" : "Already exchanged\nUnavailable"}
                                </span>
                              ) : dressBlocked ? (
                                isAdmin ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDressOverrideItems((prev) => new Set(prev).add(i));
                                      setExchangeOverride(true);
                                    }}
                                    className="text-xs px-2.5 py-1.5 border-2 border-red-400 text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white dark:hover:bg-red-700 rounded-lg font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                                    data-testid={`button-dress-override-${i}`}
                                  >
                                    <ShieldAlert className="w-3.5 h-3.5" />
                                    {ar ? "استثناء" : "Exception"}
                                  </button>
                                ) : (
                                  <span className="text-[10px] font-bold text-red-600 dark:text-red-400 shrink-0">
                                    {ar ? "غير قابل للتبديل" : "Not exchangeable"}
                                  </span>
                                )
                              ) : tickedOn(exchangeOrder).length > 0 ? null : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSwapTarget({ order: exchangeOrder, itemIndexes: [i], override: exchangeOverride });
                                  }}
                                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-4 text-sm font-bold text-blue-700 transition-colors hover:bg-blue-100 active:scale-95 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-950"
                                  title={ar ? "تبديل هذه القطعة بمقاس أو لون أو موديل آخر" : "Swap this piece for another size, colour or model"}
                                  data-testid={`button-exchange-swap-${i}`}
                                >
                                  <ArrowLeftRight className="w-4 h-4" />
                                  {ar ? "تبديل" : "Swap"}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Swaps made on this invoice (the exchange changes the invoice itself, like a delivery swap). */}
                    {renderSwapHistory(exchangeOrder.swapHistory ?? exchangeOrder.swap_history, "", "exchange-swap-history")}


                  </>
                );
              })()}
            </div>

            {/* Footer: once a piece was swapped, print the changed invoice and close. */}
            {exchangeOrder && !((isExchangeExpired(exchangeOrder) || isExchangeOrder(exchangeOrder.note)) && !exchangeOverride) && (
              <div className="shrink-0 border-t border-border bg-background/95 backdrop-blur px-5 py-3 shadow-[0_-8px_20px_rgba(0,0,0,0.06)] z-30" data-testid="exchange-sticky-footer">
                {tickedOn(exchangeOrder).length > 0 ? (
                  <SwapTicked
                    count={tickedOn(exchangeOrder).length}
                    ar={ar}
                    onSwap={() => setSwapTarget({ order: exchangeOrder, itemIndexes: tickedOn(exchangeOrder), override: exchangeOverride })}
                    onClear={() => setTicked(exchangeOrder, [])}
                  />
                ) : (exchangeOrder.swapHistory ?? exchangeOrder.swap_history ?? []).length > exchangeSwapBase ? (
                  <div className="flex gap-2">
                    <button
                      onClick={() => reprintOrder(exchangeOrder)}
                      className="flex-1 h-12 border-2 border-border hover:bg-muted font-semibold flex items-center justify-center gap-2 transition-colors rounded-lg"
                      data-testid="button-exchange-print"
                    >
                      <Printer className="w-4 h-4" />
                      {ar ? "طباعة الفاتورة" : "Print invoice"}
                    </button>
                    <button
                      onClick={closeExchange}
                      className="flex-1 h-12 bg-blue-600 text-white hover:bg-blue-700 font-semibold flex items-center justify-center gap-2 transition-colors rounded-lg"
                      data-testid="button-exchange-done"
                    >
                      <Check className="w-4 h-4" />
                      {ar ? "تم" : "Done"}
                    </button>
                  </div>
                ) : (
                  <p className="text-center text-sm text-muted-foreground py-2" data-testid="exchange-swap-hint">
                    {ar ? "اضغط «تبديل» بجانب القطعة المراد تبديلها" : "Tap “Swap” beside the piece the customer wants to change"}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {returnMode && (
        <div
          className={`fixed inset-0 z-50 flex ${oskTarget ? "items-start pt-4" : "items-center"} justify-center bg-black/50 p-2.5 sm:p-4 transition-[padding-top] duration-200`}
          {...outsideReturn}
        >
          <div
            className={`bg-background border border-border w-full max-w-md shadow-2xl rounded-xl overflow-y-auto overscroll-contain ${oskTarget ? "max-h-[max(14rem,calc(100dvh-26rem))]" : "max-h-[94dvh]"} transition-[max-height] duration-200`}
            onClick={(e) => e.stopPropagation()}
            data-testid="pos-return-modal"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-orange-50 px-4 py-3.5 dark:bg-orange-950 sm:px-5 sm:py-4">
              <h3 className="font-bold flex items-center gap-2 text-orange-700 dark:text-orange-300">
                <Undo2 className="w-5 h-5" />
                {ar ? "معالجة المرتجع" : "Process Return"}
              </h3>
              <button
                onClick={() => {
                  setReturnMode(false);
                  setReturnSearch("");
                }}
                className="-m-2.5 p-2.5 text-muted-foreground hover:text-foreground"
                aria-label={ar ? "إغلاق" : "Close"}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex gap-2">
                <Input
                  ref={returnSearchRef}
                  value={returnSearch}
                  onChange={(e) => {
                    setReturnSearch(e.target.value);
                    // It opens a window over this one, so it never starts in the middle of a number.
                    invoiceTyped(e.target.value, (code) => void searchReturn(code));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void searchReturn();
                  }}
                  placeholder={ar ? "رقم الفاتورة..." : "Invoice number..."}
                  className="flex-1"
                  inputMode="numeric"
                  enterKeyHint="search"
                  autoComplete="off"
                  data-codes=""
                  data-testid="input-return-search"
                />
                {mobileOS && (
                  <ScanButton
                    ar={ar}
                    title={ar ? "جارٍ البحث عن باركود الفاتورة" : "Looking for the invoice's barcode"}
                    onCode={(code) => () => {
                      void searchReturn(code);
                    }}
                    className="flex w-12 shrink-0 items-center justify-center rounded-lg border border-border text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                    testId="button-scan-return"
                  />
                )}
                <button
                  onClick={() => void searchReturn()}
                  className="px-4 py-2 bg-foreground text-background hover:bg-foreground/90 font-medium text-sm transition-colors rounded"
                >
                  {ar ? "بحث" : "Search"}
                </button>
              </div>
              {returnableDeliveries.length > 0 && (
                <DeliveryPickList
                  orders={returnableDeliveries}
                  products={products as unknown as Product[]}
                  ar={ar}
                  onPick={(order) => {
                    setReturnMode(false);
                    setReturnSearch("");
                    setPieceReturn(order);
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      <AlertDialog open={deleteAllOrdersConfirmOpen} onOpenChange={setDeleteAllOrdersConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar ? "حذف جميع الفواتير والمعاملات نهائياً؟" : "Permanently delete all invoices & transactions?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? `سيتم حذف ${allPosOrders.length} فاتورة/معاملة نهائياً من نقطة البيع ولا يمكن التراجع عن هذا الإجراء.`
                : `${allPosOrders.length} POS invoice(s)/transaction(s) will be permanently deleted. This cannot be undone.`}
              <span className="mt-2 block font-semibold text-foreground">
                {ar ? "لا يغيّر حذف السجل كاملاً كميات المخزون." : "Clearing the whole log doesn't change the stock."}
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-all-pos-orders">
              {ar ? "إلغاء" : "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteAllOrdersMutation.mutate()}
              disabled={deleteAllOrdersMutation.isPending}
              className="bg-red-600 text-white hover:bg-red-700"
              data-testid="button-confirm-delete-all-pos-orders"
            >
              {deleteAllOrdersMutation.isPending
                ? ar ? "جاري الحذف..." : "Deleting…"
                : ar ? "حذف نهائي" : "Delete permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteSelectedConfirmOpen} onOpenChange={setDeleteSelectedConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar ? "حذف الفواتير المحددة نهائياً؟" : "Permanently delete selected invoices?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? `سيتم حذف ${selectedOrderIds.size} فاتورة/معاملة نهائياً من نقطة البيع ولا يمكن التراجع عن هذا الإجراء.`
                : `${selectedOrderIds.size} POS invoice(s)/transaction(s) will be permanently deleted. This cannot be undone.`}
              {allPosOrders.some((o: any) => selectedOrderIds.has(o.id) && !isPosCancelled(o)) && deleteRestocks}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-selected-pos-orders">
              {ar ? "إلغاء" : "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteSelectedOrdersMutation.mutate(Array.from(selectedOrderIds))}
              disabled={deleteSelectedOrdersMutation.isPending || selectedOrderIds.size === 0}
              className="bg-red-600 text-white hover:bg-red-700"
              data-testid="button-confirm-delete-selected-pos-orders"
            >
              {deleteSelectedOrdersMutation.isPending
                ? ar ? "جاري الحذف..." : "Deleting…"
                : ar ? "حذف نهائي" : "Delete permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteOrderConfirm} onOpenChange={(open) => !open && setDeleteOrderConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar
                ? `حذف الفاتورة #${deleteOrderConfirm?.id} نهائياً؟`
                : `Permanently delete invoice #${deleteOrderConfirm?.id}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? "لا يمكن التراجع عن هذا الإجراء."
                : "This cannot be undone."}
              {deleteOrderConfirm && !isPosCancelled(deleteOrderConfirm) && deleteRestocks}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-order">
              {ar ? "إلغاء" : "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                deleteOrderConfirm && deleteSingleOrderMutation.mutate(deleteOrderConfirm.id)
              }
              disabled={deleteSingleOrderMutation.isPending}
              className="bg-red-600 text-white hover:bg-red-700"
              data-testid="button-confirm-delete-order"
            >
              {deleteSingleOrderMutation.isPending
                ? ar ? "جاري الحذف..." : "Deleting…"
                : ar ? "حذف نهائي" : "Delete permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Hidden, persistent iframe used to print invoices instantly on sale —
          keeping it always mounted (instead of window.open) avoids popup
          blockers so the receipt prints the moment the sale completes. */}
      <iframe
        ref={printFrameRef}
        title="pos-print-frame"
        style={{
          position: "fixed",
          top: "-10000px",
          left: "-10000px",
          width: "380px",
          height: "600px",
          border: "0",
        }}
      />

      {oskEnabled && oskTarget && (
        <OnScreenKeyboard
          targetEl={oskTarget}
          ar={ar}
          containerRef={oskContainerRef}
          onClose={() => {
            oskTarget.blur();
            setOskTarget(null);
          }}
        />
      )}
      {/* Choose which color labels to print for a multi-color product */}
      {barcodePick && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setBarcodePick(null)}
          data-testid="dialog-barcode-pick"
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-border bg-background shadow-2xl"
            dir={ar ? "rtl" : "ltr"}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{ar ? "طباعة الباركود" : "Print barcode"}</p>
                <p className="truncate text-xs text-muted-foreground">{pName(barcodePick.product)}</p>
              </div>
              <button
                type="button"
                onClick={() => setBarcodePick(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={ar ? "إغلاق" : "Close"}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-4 py-3">
              {(() => {
                const all = barcodePick.labels.every((l) => barcodePick.picked[l.key]);
                return (
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={all}
                      onChange={(e) =>
                        setBarcodePick({
                          ...barcodePick,
                          picked: Object.fromEntries(barcodePick.labels.map((l) => [l.key, e.target.checked])),
                        })
                      }
                      data-testid="barcode-pick-all"
                    />
                    {ar ? "تحديد الكل" : "Select all"}
                  </label>
                );
              })()}
              <div className="mt-2 max-h-[45vh] space-y-1.5 overflow-y-auto">
                {barcodePick.labels.map((l) => (
                  <label
                    key={l.key}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={!!barcodePick.picked[l.key]}
                      onChange={(e) =>
                        setBarcodePick({
                          ...barcodePick,
                          picked: { ...barcodePick.picked, [l.key]: e.target.checked },
                        })
                      }
                      data-testid={`barcode-pick-${l.key}`}
                    />
                    <span className="min-w-0 flex-1 truncate">{l.colorName}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground" dir="ltr">{l.barcode}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex gap-2 border-t border-border px-4 py-3">
              <button
                type="button"
                onClick={() => setBarcodePick(null)}
                className="h-10 flex-1 rounded-lg border border-border text-sm font-medium hover:bg-muted"
              >
                {ar ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={!barcodePick.labels.some((l) => barcodePick.picked[l.key])}
                onClick={() => {
                  const chosen = barcodePick.labels.filter((l) => barcodePick.picked[l.key]);
                  printBarcodeLabelsFor(barcodePick.product, chosen);
                  setBarcodePick(null);
                }}
                className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-foreground text-sm font-semibold text-background disabled:opacity-50"
                data-testid="button-barcode-pick-print"
              >
                <Printer className="h-4 w-4" />
                {ar
                  ? `طباعة (${barcodePick.labels.filter((l) => barcodePick.picked[l.key]).length})`
                  : `Print (${barcodePick.labels.filter((l) => barcodePick.picked[l.key]).length})`}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </AdminLayout>
  );
}
