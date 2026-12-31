import { isPhoneWriting, localPhone, phoneMatchesSearch } from "@shared/phone";
import { itemName, productLabel } from "@/lib/productNames";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { RowsInSight, dayWord } from "@/components/InSight";
import { lostPieces, orderProblem, useOrders, useUpdateOrderStatus, useBulkUpdateOrderStatus, useOrder, useAddOrderItem, useUpdateOrderItem, useRemoveOrderItem } from "@/hooks/use-orders";
import { paymentText } from "@shared/orderMoney";
import { OrderItemEditor, type OrderItemSelection } from "@/components/admin/OrderItemEditor";
import { getOrderItemImage } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { Link, useSearch } from "wouter";
import {
  Eye,
  Search,
  X,
  Check,
  ListChecks,
  ChevronDown,
  CreditCard,
  ShoppingCart,
  Calendar,
  ExternalLink,
  ZoomIn,
  Printer,
  Loader2,
  Barcode,
  ChevronLeft,
  ChevronRight,
  FileText,
  Trash2,
  Repeat,
  PlusCircle,
  Lock,
  UserCircle,
  Truck,
  Tag,
  Gift,
} from "lucide-react";
import { orderDiscounts, type DiscountItemInput, type DiscountOrderInput } from "@shared/orderDiscounts";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage, tx } from "@/i18n";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { useSiteSettings, getShippingZones } from "@/hooks/use-site-settings";
import { escapeHtml } from "@/lib/escapeHtml";
import { apiRequest } from "@/lib/queryClient";
import { describePrintFailure } from "@/lib/print-errors";
import { printPage } from "@/lib/printPage";
import { useScanned, useScannedSearch } from "@/lib/scanner";
import { isTillApp } from "@/lib/till";
import { printedByHand } from "@/lib/tillOrders";

const STATUSES = [
  "All",
  "Pending",
  "ReadyForPickup",
  "OnTheWay",
  "Delivered",
  "Cancelled",
] as const;
type StatusFilter = (typeof STATUSES)[number];
const ACTION_STATUSES = ["Pending", "ReadyForPickup", "OnTheWay", "Delivered", "Cancelled"];

/** What the widths of the table's columns depend on. */
const ORDER_WORDS: ((o: any) => unknown)[] = [
  (o) => String(o.id).padStart(6, "0"),
  (o) => dayWord(o.createdAt),
  (o) => o.fullName,
  (o) => (o.deliveryMethod === "pickup" ? "" : o.city),
  (o) => o.status,
  (o) => parseFloat(o.totalAmount).toFixed(2),
  (o) => (o.deliveryMethod === "pickup" ? `pickup ${o.pickupCode ?? ""}` : "") + (o.userId == null ? " guest" : ""),
];

/** Status choices that make sense for one order: pickup orders are never "on the way", delivery orders are
 *  never "ready for pickup". The order's current status always stays selectable so the box never goes blank. */
function statusOptionsFor(order: { status?: string; deliveryMethod?: string } | undefined | null): string[] {
  const isPickup = order?.deliveryMethod === "pickup";
  return ACTION_STATUSES.filter(
    (s) => s === order?.status || (isPickup ? s !== "OnTheWay" : s !== "ReadyForPickup"),
  );
}

/** Small tags that tell staff at a glance how an order is being fulfilled and who placed it. */
function OrderTags({ order }: { order: { deliveryMethod?: string; pickupCode?: string | null; userId?: number | null } }) {
  useLanguage(); // re-render when the admin language changes
  const isPickup = order.deliveryMethod === "pickup";
  const isGuest = order.userId == null;
  if (!isPickup && !isGuest) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 mt-1">
      {isPickup && (
        <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 text-violet-800 px-2 py-0.5 text-[10px] font-semibold" data-testid="tag-pickup">
          {tx("🛍️ استلام من المتجر", "🛍️ Store pickup")}{order.pickupCode ? <span className="font-mono tracking-wider ltr-num">· {order.pickupCode}</span> : null}
        </span>
      )}
      {isGuest && (
        <span className="inline-flex items-center rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[10px] font-semibold" data-testid="tag-guest">
          {tx("بدون حساب", "Guest")}
        </span>
      )}
    </div>
  );
}

const shekels = (n: number) => `₪${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** Tags that tell the admin at a glance what the customer saved on an order: the delivery
 *  offer, any other discount (code, quantity offer, points, sale prices) and the free gift. */
function OrderDiscountTags({
  order,
  items,
}: {
  order: DiscountOrderInput;
  items?: DiscountItemInput[] | null;
}) {
  useLanguage(); // re-render when the admin language changes
  const d = orderDiscounts(order, items || []);
  // An exchange order's credit is the returned piece, not a discount, so it gets no tag.
  const other = Math.round((d.codeDiscount + d.bundleDiscount + d.credit + d.otherDiscount + d.saleSavings) * 100) / 100;
  if (d.shippingDiscount <= 0 && other <= 0 && !d.gift) return null;
  const breakdown = [
    d.codeDiscount > 0 && `${d.code ? `${tx("كود", "Code")} ${d.code}` : tx("خصم", "Discount")} ${shekels(d.codeDiscount)}`,
    d.bundleDiscount > 0 && `${tx("خصم الكمية", "Bundle offer")} ${shekels(d.bundleDiscount)}`,
    d.credit > 0 && `${tx("رصيد نقاط", "Points credit")} ${shekels(d.credit)}`,
    d.otherDiscount > 0 && `${tx("خصم آخر", "Other discount")} ${shekels(d.otherDiscount)}`,
    d.saleSavings > 0 && `${tx("تخفيضات المنتجات", "Sale prices")} ${shekels(d.saleSavings)}`,
  ].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-wrap items-center gap-1 mt-1">
      {d.shippingDiscount > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap" data-testid="tag-delivery-discount">
          <Truck className="w-3 h-3 shrink-0" />
          {d.freeDelivery
            ? tx("توصيل مجاني", "Free delivery")
            : <>{tx("خصم توصيل", "Delivery off")} <span className="ltr-num">{shekels(d.shippingDiscount)}</span></>}
        </span>
      )}
      {other > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap" title={breakdown} data-testid="tag-discount">
          <Tag className="w-3 h-3 shrink-0" />
          {tx("خصم", "Discount")} <span className="ltr-num">{shekels(other)}</span>
        </span>
      )}
      {d.gift && (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap" data-testid="tag-gift">
          <Gift className="w-3 h-3 shrink-0" />
          {tx("هدية", "Gift")}
        </span>
      )}
    </div>
  );
}


function SelectBox({
  checked,
  onChange,
  indeterminate = false,
  testId,
}: {
  checked: boolean;
  onChange: (e: React.MouseEvent) => void;
  indeterminate?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? "mixed" : checked}
      onClick={(e) => {
        e.stopPropagation();
        onChange(e);
      }}
      data-testid={testId}
      className={`w-6 h-6 flex-shrink-0 flex items-center justify-center border-2 transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-primary ${
        checked || indeterminate
          ? "bg-primary border-primary text-primary-foreground"
          : "bg-background border-border hover:border-primary/60"
      }`}
    >
      {indeterminate ? (
        <span className="block w-3 h-0.5 bg-current" />
      ) : checked ? (
        <Check className="w-3.5 h-3.5 stroke-[3]" />
      ) : null}
    </button>
  );
}

// ── Lightbox component ───────────────────────────────────────────────────────
function Lightbox({
  images,
  startIndex,
  onClose,
  isAr,
}: {
  images: string[];
  startIndex: number;
  onClose: () => void;
  isAr: boolean;
}) {
  const [idx, setIdx] = useState(startIndex);
  const prev = () => setIdx((i) => (i - 1 + images.length) % images.length);
  const next = () => setIdx((i) => (i + 1) % images.length);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") prev();
      if (e.key === "ArrowRight") next();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <div className="fixed inset-0 z-[200]">
      {/* Backdrop — clicking it closes the lightbox only */}
      <div
        className="absolute inset-0 bg-black/75 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Close button — always top-right, above backdrop */}
      <button
        onClick={onClose}
        className="absolute top-4 right-4 z-20 w-10 h-10 rounded-full bg-white/20 hover:bg-white/40 active:bg-white/60 flex items-center justify-center text-white transition-colors"
        aria-label="Close"
      >
        <X className="w-5 h-5" />
      </button>

      {/* Centred image — stops clicks so backdrop doesn't fire */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <img
          src={images[idx]}
          alt=""
          className="pointer-events-auto max-h-[88vh] max-w-[90vw] object-contain rounded-xl shadow-2xl"
          style={{ background: "transparent" }}
        />
      </div>

      {/* Prev / Next arrows — only when multiple images */}
      {images.length > 1 && (
        <>
          <button
            onClick={prev}
            className="absolute left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/20 hover:bg-white/40 active:bg-white/60 flex items-center justify-center text-white transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={next}
            className="absolute right-14 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/20 hover:bg-white/40 active:bg-white/60 flex items-center justify-center text-white transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          {/* Dots */}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex gap-1.5">
            {images.map((_, i) => (
              <button
                key={i}
                onClick={() => setIdx(i)}
                className={`w-2 h-2 rounded-full transition-all ${i === idx ? "bg-white scale-125" : "bg-white/40 hover:bg-white/70"}`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The orders page; with `only`, just that order's window (OrderWindow below). */
function OrdersPage({ only, onClose }: { only?: number; onClose?: () => void }) {
  const { data: orders, isLoading } = useOrders(!only);
  const updateStatus = useUpdateOrderStatus();
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(only ?? null);
  const { data: orderDetails } = useOrder(selectedOrderId || 0);
  // Every discount the customer got on the open order (delivery offer, code, points, sale prices…).
  const detailDiscounts = orderDetails ? orderDiscounts(orderDetails.order, orderDetails.items) : null;
  const { toast } = useToast();
  const [showDetails, setShowDetails] = useState(!!only);
  const { t, language } = useLanguage();

  // ── Admin order item editing (add / replace / remove) ──────────────────
  const addOrderItem = useAddOrderItem();
  const updateOrderItem = useUpdateOrderItem();
  const removeOrderItem = useRemoveOrderItem();
  const [itemEditorOpen, setItemEditorOpen] = useState(false);
  const [itemEditorMode, setItemEditorMode] = useState<"add" | "replace">("add");
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [itemPendingDelete, setItemPendingDelete] = useState<{ id: number; name: string } | null>(null);
  const isAr = language === "ar";
  const { data: siteSettings } = useSiteSettings();
  const reportsPageEnabled = siteSettings?.reports_page_enabled !== "false";
  const zoneNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    getShippingZones(siteSettings).forEach(z => {
      map[z.id] = isAr ? (z.nameAr || z.nameEn) : z.nameEn;
    });
    return map;
  }, [siteSettings, isAr]);
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  // The number on an order's paper finds it with no press first.
  useScannedSearch(searchRef, setSearch);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  const [dateFilter, setDateFilter] = useState("");
  const queryClient = useQueryClient();

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkStatus, setBulkStatus] = useState("Delivered");
  // Lightbox: holds array of image URLs + current index
  const [lightbox, setLightbox] = useState<{
    images: string[];
    idx: number;
  } | null>(null);
  const [showPrintMenu, setShowPrintMenu] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const lastClickedIndexRef = useRef<number | null>(null);

  const handlePrint = async (scope: "today" | "filtered" | "all") => {
    setShowPrintMenu(false);
    setIsPrinting(true);
    try {
      const today = format(new Date(), "yyyy-MM-dd");
      let baseList = orders || [];
      if (scope === "today") {
        baseList = baseList.filter(
          (o) =>
            o.createdAt &&
            format(new Date(o.createdAt), "yyyy-MM-dd") === today,
        );
      } else if (scope === "filtered") {
        baseList = filteredOrders || [];
      }
      if (baseList.length === 0) {
        toast({ title: isAr ? "لا توجد طلبات للطباعة" : "No orders to print" });
        return;
      }
      const details = await Promise.all(
        baseList.map((o) =>
          fetch(`/api/orders/${o.id}`, { credentials: "include" })
            .then((r) => r.json())
            .catch(() => null),
        ),
      );

      const statusMap: Record<string, string> = {
        Pending: isAr ? "قيد الانتظار" : "Pending",
        OnTheWay: isAr ? "في الطريق" : "On The Way",
        Delivered: isAr ? "تم التسليم" : "Delivered",
        Cancelled: isAr ? "ملغي" : "Cancelled",
        ReadyForPickup: isAr ? "جاهز للاستلام" : "Ready for pickup",
        };
        const statusColors: Record<string, string> = {
        ReadyForPickup: "#7c3aed",
        Pending: "#d97706",
        OnTheWay: "#2563eb",
        Delivered: "#16a34a",
        Cancelled: "#dc2626",
      };

      const scopeLabel =
        scope === "today"
          ? isAr
            ? `طلبات اليوم — ${format(new Date(), "yyyy-MM-dd")}`
            : `Today's Orders — ${format(new Date(), "yyyy-MM-dd")}`
          : scope === "filtered"
            ? isAr
              ? "النتائج المعروضة"
              : "Filtered Orders"
            : isAr
              ? "جميع الطلبات"
              : "All Orders";

      const ordersHtml = details
        .filter(Boolean)
        .map((detail: any) => {
          const o = detail.order;
          const items = detail.items || [];

          const itemsHtml = items
            .map((item: any) => {
              const unitPrice = parseFloat(item.price);
              const lineTotal = unitPrice * item.quantity;
              const isExchange = o.paymentMethod === "Exchange";
              const itemImage = getOrderItemImage(item.product, item.color);
              // Sold at its sale price: show the regular price crossed out.
              const regularLine = Number(item.originalPrice) > unitPrice ? Number(item.originalPrice) * item.quantity : 0;
              return `
              <tr>
                <td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;vertical-align:top;">
                  <div style="display:flex;align-items:flex-start;gap:10px;">
                    ${
                      itemImage
                        ? `<img src="${escapeHtml(itemImage)}" style="width:52px;height:64px;object-fit:cover;border-radius:6px;border:1px solid #e5e7eb;flex-shrink:0;" />`
                        : `<div style="width:52px;height:64px;background:#f3f4f6;border-radius:6px;border:1px solid #e5e7eb;flex-shrink:0;"></div>`
                    }
                    <div>
                      <div style="font-weight:700;font-size:13px;color:#111;line-height:1.3;">${escapeHtml(productLabel(item.product) || "—")}</div>
                      ${item.product?.barcode ? `<div style="font-family:monospace;font-size:10px;color:#888;margin-top:3px;">⬛ <span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">${escapeHtml(item.product.barcode)}</span></div>` : ""}
                      <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;">
                        ${item.size ? `<span style="font-size:11px;background:#f3f4f6;border:1px solid #e5e7eb;border-radius:4px;padding:1px 6px;">${isAr ? "مقاس" : "Size"}: <strong>${escapeHtml(item.size)}</strong></span>` : ""}
                        ${item.color ? `<span style="font-size:11px;background:#f3f4f6;border:1px solid #e5e7eb;border-radius:4px;padding:1px 6px;">${isAr ? "لون" : "Color"}: <strong>${escapeHtml(item.color)}</strong></span>` : ""}
                      </div>
                    </div>
                  </div>
                </td>
                <td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;text-align:center;vertical-align:middle;">
                  <span style="font-weight:700;font-size:14px;direction:ltr;unicode-bidi:isolate;display:inline-block;">${item.quantity}</span>
                </td>
                <td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;text-align:right;vertical-align:middle;">
                  ${item.quantity > 1 ? `<div style="font-size:11px;color:#888;margin-bottom:2px;direction:ltr;unicode-bidi:isolate;">₪${unitPrice.toFixed(2)} × ${item.quantity}</div>` : ""}
                  ${
                    isExchange
                      ? `<div><span style="text-decoration:line-through;color:#aaa;font-size:12px;direction:ltr;unicode-bidi:isolate;">₪${lineTotal.toFixed(2)}</span> <strong style="color:#16a34a;direction:ltr;unicode-bidi:isolate;">₪0.00</strong></div>`
                      : regularLine > 0
                        ? `<div><span style="text-decoration:line-through;color:#aaa;font-size:12px;direction:ltr;unicode-bidi:isolate;">₪${regularLine.toFixed(2)}</span> <strong style="font-size:13px;direction:ltr;unicode-bidi:isolate;">₪${lineTotal.toFixed(2)}</strong></div><div style="font-size:10px;color:#e11d48;margin-top:2px;white-space:nowrap;">${isAr ? "تخفيض" : "Sale"} <span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">−₪${(regularLine - lineTotal).toFixed(2)}</span></div>`
                        : `<strong style="font-size:13px;direction:ltr;unicode-bidi:isolate;">₪${lineTotal.toFixed(2)}</strong>`
                  }
                </td>
              </tr>`;
            })
            .join("");

          const total = parseFloat(o.totalAmount);
          // Every discount on the order, so the printed lines add up to the total.
          const d = orderDiscounts(o, items);
          const savedOnOrder = d.codeDiscount + d.exchangeDiscount + d.bundleDiscount + d.otherDiscount + d.credit + d.shippingDiscount;
          const money = (n: number) => `<span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">${n < 0 ? "−" : ""}₪${Math.abs(n).toFixed(2)}</span>`;
          const totalRow = (label: string, amount: number, color = "#666") =>
            `<div style="display:flex;justify-content:space-between;color:${color};margin-bottom:4px;"><span>${label}</span>${money(amount)}</div>`;
          const totalsHtml = [
            savedOnOrder > 0 || Math.abs(d.subtotal + d.shipping - total) > 0.009 ? totalRow(isAr ? "المجموع الفرعي" : "Subtotal", d.subtotal) : "",
            d.codeDiscount > 0 ? totalRow(`${isAr ? "خصم" : "Discount"}${d.code ? ` (${escapeHtml(d.code)})` : ""}`, -d.codeDiscount, "#16a34a") : "",
            d.exchangeDiscount > 0 ? totalRow(isAr ? "خصم الاستبدال" : "Exchange discount", -d.exchangeDiscount, "#16a34a") : "",
            d.bundleDiscount > 0 ? totalRow(isAr ? "خصم الكمية (عرض السلة)" : "Bundle discount (cart offer)", -d.bundleDiscount, "#16a34a") : "",
            d.otherDiscount > 0 ? totalRow(isAr ? "خصم آخر" : "Other discount", -d.otherDiscount, "#16a34a") : "",
            d.credit > 0 ? totalRow(isAr ? "رصيد نقاط مستخدم" : "Points credit used", -d.credit, "#16a34a") : "",
            d.shippingFull > 0 ? totalRow(isAr ? "الشحن" : "Shipping", d.shippingFull) : "",
            d.shippingDiscount > 0
              ? totalRow(
                  d.freeDelivery
                    ? isAr ? "توصيل مجاني (عرض السلة)" : "Free delivery (cart offer)"
                    : isAr ? "خصم التوصيل (عرض السلة)" : "Delivery discount (cart offer)",
                  -d.shippingDiscount,
                  "#16a34a",
                )
              : "",
            d.gift
              ? `<div style="display:flex;justify-content:space-between;color:#111;margin-bottom:4px;"><span>🎁 ${isAr ? `${escapeHtml(d.gift)} (عرض السلة)` : "Free gift (cart offer)"}</span><span>${isAr ? "مجاناً" : "Free"}</span></div>`
              : "",
          ].join("");

          const statusColor = statusColors[o.status] || "#374151";
          const statusLabel = statusMap[o.status] || o.status;

          return `
          <div style="page-break-inside:avoid;border:1px solid #e5e7eb;border-radius:12px;margin-bottom:24px;overflow:hidden;font-family:Arial,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,0.06);">

            <!-- Order header bar -->
            <div style="background:#111;color:#fff;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;gap:12px;">
              <div>
                <div style="font-size:17px;font-weight:800;font-family:monospace;">
                  ${isAr ? "طلب" : "Order"} <span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">#${String(o.id).padStart(6, "0")}</span>
                </div>
                <div style="font-size:11px;color:#aaa;margin-top:3px;">
                  <span style="direction:ltr;unicode-bidi:isolate;display:inline-block;">${o.createdAt ? format(new Date(o.createdAt), "yyyy-MM-dd hh:mm a") : ""}</span>
                </div>
              </div>
              <div style="text-align:${isAr ? "left" : "right"};">
                <div style="display:inline-block;background:${statusColor};color:#fff;font-size:11px;font-weight:700;padding:3px 10px;border-radius:20px;letter-spacing:0.5px;">
                  ${escapeHtml(statusLabel)}
                </div>
                ${o.paymentMethod ? `<div style="font-size:11px;color:#ccc;margin-top:4px;">${o.paymentMethod === "Exchange" ? (isAr ? "🔄 استبدال" : "🔄 Exchange") : escapeHtml(paymentText(o.paymentMethod, isAr ? "ar" : "en"))}</div>` : ""}
              </div>
            </div>

            <!-- Customer info -->
            <div style="padding:14px 18px;background:#fafafa;border-bottom:1px solid #f0f0f0;display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
              <div><span style="color:#888;display:block;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">${isAr ? "الاسم" : "Name"}</span><strong>${escapeHtml(o.fullName)}</strong></div>
              <div><span style="color:#888;display:block;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">${isAr ? "الهاتف" : "Phone"}</span><strong style="direction:ltr;unicode-bidi:isolate;display:inline-block;">${escapeHtml([o.phone, o.phone2].filter(Boolean).map((phone: string) => (phone.startsWith("+") ? phone : "+" + phone)).join(" / "))}</strong></div>
              <div style="grid-column:1/-1;"><span style="color:#888;display:block;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">${isAr ? "العنوان" : "Address"}</span><strong>${escapeHtml([o.address, o.city].filter(Boolean).join(isAr ? "، " : ", "))}</strong></div>
              ${d.notes ? `<div style="grid-column:1/-1;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:6px 10px;"><span style="color:#92400e;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;display:block;margin-bottom:2px;">${isAr ? "ملاحظات" : "Notes"}</span><span style="font-size:12px;color:#78350f;">${escapeHtml(d.notes)}</span></div>` : ""}
            </div>

            <!-- Items table -->
            <table style="width:100%;border-collapse:collapse;">
              <thead>
                <tr style="background:#f3f4f6;border-bottom:2px solid #e5e7eb;">
                  <th style="padding:8px 12px;text-align:${isAr ? "right" : "left"};font-size:11px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:0.5px;">${isAr ? "المنتج" : "Product"}</th>
                  <th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:0.5px;width:60px;">${isAr ? "الكمية" : "Qty"}</th>
                  <th style="padding:8px 12px;text-align:right;font-size:11px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:0.5px;width:100px;">${isAr ? "المبلغ" : "Total"}</th>
                </tr>
              </thead>
              <tbody>${itemsHtml}</tbody>
            </table>

            <!-- Totals -->
            <div style="padding:12px 18px;border-top:2px solid #e5e7eb;background:#fafafa;">
              <div style="max-width:300px;margin-inline-start:auto;font-size:13px;">
                ${totalsHtml}
                <div style="display:flex;justify-content:space-between;font-weight:800;font-size:15px;padding-top:8px;border-top:2px solid #111;margin-top:4px;">
                  <span>${isAr ? "الإجمالي" : "Total"}</span>
                  <span style="color:${o.paymentMethod === "Exchange" ? "#16a34a" : "#111"};direction:ltr;unicode-bidi:isolate;display:inline-block;">₪${total.toFixed(2)}</span>
                </div>
              </div>
            </div>
          </div>`;
        })
        .join("");

      const win = window.open("", "_blank");
      if (!win) {
        toast({
          title: isAr
            ? "تم حجب النافذة الجديدة من المتصفح"
            : "Popup blocked by browser",
          variant: "destructive",
        });
        return;
      }
      win.document.write(`<!DOCTYPE html>
<html dir="${isAr ? "rtl" : "ltr"}" lang="${isAr ? "ar" : "en"}">
<head>
  <meta charset="utf-8"/>
  <title>${scopeLabel} — Lucerne Boutique</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; color: #111; padding: 24px; background: #fff; }
    .top-bar { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 28px; padding-bottom: 18px; border-bottom: 2px solid #111; }
    .brand { font-size: 24px; font-weight: 900; letter-spacing: -0.5px; }
    .brand-sub { font-size: 12px; color: #666; margin-top: 4px; }
    .stats { display: flex; gap: 16px; text-align: center; }
    .stat-box { background: #f3f4f6; border-radius: 8px; padding: 10px 16px; }
    .stat-num { font-size: 20px; font-weight: 800; }
    .stat-label { font-size: 10px; color: #888; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 2px; }
    .print-btn { background: #111; color: #fff; border: none; padding: 10px 28px; border-radius: 8px; font-size: 14px; font-weight: 700; cursor: pointer; margin-top: 4px; }
    @media print {
      .no-print { display: none !important; }
      body { padding: 10px; }
    }
  </style>
</head>
<body>
  <div class="top-bar">
    <div>
      <div class="brand">Lucerne Boutique</div>
      <div class="brand-sub">${scopeLabel}</div>
    </div>
    <div class="stats no-print">
      <div class="stat-box">
        <div class="stat-num">${baseList.length}</div>
        <div class="stat-label">${isAr ? "طلب" : "Orders"}</div>
      </div>
      <div class="stat-box">
        <div class="stat-num">₪${details
          .filter(Boolean)
          .reduce((s: number, d: any) => s + parseFloat(d.order.totalAmount), 0)
          .toFixed(0)}</div>
        <div class="stat-label">${isAr ? "الإجمالي" : "Total"}</div>
      </div>
    </div>
    <button class="print-btn no-print" onclick="window.print()">🖨️ ${isAr ? "طباعة" : "Print"}</button>
  </div>
  ${ordersHtml}
</body>
</html>`);
      win.document.close();
    } catch (e: any) {
      toast({
        title: isAr ? "فشل في إنشاء الطباعة" : "Print failed",
        description: e.message,
        variant: "destructive",
      });
    } finally {
      setIsPrinting(false);
    }
  };

  /** One order's paper: the one the till prints by itself when the order comes. */
  const [printingId, setPrintingId] = useState<number | null>(null);
  const printOrder = async (id: number) => {
    setPrintingId(id);
    try {
      const { paper } = await (await apiRequest("GET", `/api/orders/${id}/paper`)).json();
      const failed = await printPage(paper);
      if (failed) toast({ ...describePrintFailure(failed, isAr, { invoiceSaved: false }), variant: "destructive" });
      else if (isTillApp()) {
        printedByHand(id);
        toast({ title: isAr ? `جارٍ طباعة الطلب #${id}` : `Printing order #${id}` });
      }
    } catch {
      toast({ title: isAr ? "تعذّرت طباعة الطلب. يرجى المحاولة مرة أخرى." : "The order could not be printed. Try again.", variant: "destructive" });
    } finally {
      setPrintingId(null);
    }
  };

  const handleViewDetails = (orderId: number) => {
    setSelectedOrderId(orderId);
    setShowDetails(true);
  };

  // A link from elsewhere in the admin opens one order: /admin/orders?open=123
  const address = useSearch();
  useEffect(() => {
    const id = Number(new URLSearchParams(address).get("open"));
    if (!only && Number.isInteger(id) && id > 0) handleViewDetails(id);
  }, [address, only]);

  const handleStatusChange = async (id: number, status: string) => {
    try {
      const { lost } = await updateStatus.mutateAsync({ id, status });
      toast({
        title: `${t.profile.orderNumber} #${id} ${t.admin.orderMarkedAs} ${(t.orderStatus as any)[status] ?? status}`,
      });
      if (lost?.length) toast(lostPieces(lost, isAr));
    } catch (err: any) {
      toast({ title: t.admin.failedToUpdate, description: orderProblem(err, isAr), variant: "destructive" });
    }
  };

  const bulkUpdate = useBulkUpdateOrderStatus();
  const handleBulkUpdate = () => {
    if (selectedIds.size === 0) return;
    bulkUpdate.mutate({ ids: Array.from(selectedIds), status: bulkStatus }, {
      onSuccess: ({ updated, failed, lost }) => {
        if (updated > 0) toast({ title: isAr ? `تم تحديث ${updated} طلب بنجاح` : `${updated} order(s) updated successfully` });
        if (lost?.length) toast(lostPieces(lost, isAr));
        // What could not be moved stays chosen, with the reason.
        setSelectedIds(new Set(failed.map((f) => f.id)));
        if (failed.length === 0) return;
        toast({
          title: isAr ? "طلبات لم تُحدَّث" : "Orders not updated",
          description: failed.slice(0, 6).map((f) => `#${f.id}${f.piece ? ` · ${isAr ? "المخزون غير كافٍ:" : "not in stock:"} ${f.piece}` : ""}`).join("\n"),
          variant: "destructive",
        });
      },
      onError: (err: any) => toast({ title: t.admin.failedToUpdate, description: orderProblem(err, isAr), variant: "destructive" }),
    });
  };

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmCount, setDeleteConfirmCount] = useState("");

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      const res = await fetch("/api/orders/bulk", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: ({ deleted, lost }) => {
      // Their pieces are in the stock again.
      for (const key of [api.orders.list.path, api.products.list.path, api.products.get.path, "/api/stats"]) queryClient.invalidateQueries({ queryKey: [key] });
      toast({
        title: isAr
          ? `تم حذف ${deleted} طلب بنجاح`
          : `${deleted} order(s) deleted successfully`,
      });
      if (lost?.length) toast(lostPieces(lost, isAr));
      setSelectedIds(new Set());
      setDeleteConfirmOpen(false);
      setDeleteConfirmCount("");
    },
    onError: (err: any) => {
      toast({
        title: isAr ? "فشل الحذف" : "Failed to delete",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    bulkDeleteMutation.mutate(Array.from(selectedIds));
  };

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { All: orders?.length || 0 };
    ACTION_STATUSES.forEach((s) => {
      counts[s] = orders?.filter((o) => o.status === s).length || 0;
    });
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders?.filter((o) => {
      if (statusFilter !== "All" && o.status !== statusFilter) return false;
      if (dateFilter) {
        const orderDate = o.createdAt
          ? format(new Date(o.createdAt), "yyyy-MM-dd")
          : "";
        if (!orderDate.includes(dateFilter)) return false;
      }
      const q = search.toLowerCase().replace(/^#/, "").trim();
      if (!q) return true;
      // Her phone, however it was typed or copied ("59-493-3472", "+972 59 493 3472").
      if (isPhoneWriting(search) && localPhone(search).length >= 5 && phoneMatchesSearch(search, o.phone)) return true;
      const isNumericQuery = /^\d+$/.test(q);
      const orderNumPadded = o.id.toString().padStart(6, "0");
      const orderIdRaw = o.id.toString();
      if (isNumericQuery) {
        return (
          orderNumPadded === q.padStart(6, "0") ||
          orderIdRaw === q
        );
      }
      return (
      (o.fullName || "").toLowerCase().includes(q) ||
      (o.city || "").toLowerCase().includes(q) ||
      // Staff type the pickup code a customer shows at the counter.
      (o.pickupCode || "").toLowerCase() === q
      );
      });
      }, [orders, search, statusFilter, dateFilter]);

  const filteredIds = filteredOrders?.map((o) => o.id) || [];
  const allFilteredSelected =
    filteredIds.length > 0 && filteredIds.every((id) => selectedIds.has(id));
  const someSelected = filteredIds.some((id) => selectedIds.has(id));

  const selectedTotal = useMemo(() => {
    if (!orders || selectedIds.size === 0) return 0;
    return orders
      .filter((o) => selectedIds.has(o.id))
      .reduce((sum, o) => sum + parseFloat(o.totalAmount), 0);
  }, [orders, selectedIds]);

  function toggleSelectAll() {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredIds.forEach((id) => next.add(id));
        return next;
      });
    }
    lastClickedIndexRef.current = null;
  }

  const toggleSelect = useCallback(
    (id: number, index: number, shiftKey: boolean) => {
      if (shiftKey && lastClickedIndexRef.current !== null && filteredOrders) {
        const from = Math.min(lastClickedIndexRef.current, index);
        const to = Math.max(lastClickedIndexRef.current, index);
        const rangeIds = filteredOrders.slice(from, to + 1).map((o) => o.id);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          rangeIds.forEach((rid) => next.add(rid));
          return next;
        });
      } else {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
        lastClickedIndexRef.current = index;
      }
    },
    [filteredOrders],
  );

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedIds.size > 0) setSelectedIds(new Set());
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [selectedIds]);

  const getStatusBadge = (status: string) => {
    const cls =
      status === "Delivered"
        ? "bg-green-100 text-green-800"
        : status === "Cancelled"
 ? "bg-red-100 text-red-800"
 : status === "OnTheWay"
 ? "bg-blue-100 text-blue-800"
 : status === "ReadyForPickup"
 ? "bg-violet-100 text-violet-800"
 : "bg-amber-100 text-amber-800";
    return (
      <span
        className={`inline-block whitespace-nowrap px-2 py-1 rounded-full text-xs font-semibold ${cls}`}
      >
        {(t.orderStatus as any)?.[status] || status}
      </span>
    );
  };

  const statusTabColor = (s: StatusFilter) => {
    if (s === "Delivered")
      return statusFilter === s
        ? "bg-green-600 text-white border-green-600"
        : "border-border text-muted-foreground hover:border-green-400 hover:text-green-700";
    if (s === "Cancelled")
      return statusFilter === s
        ? "bg-red-600 text-white border-red-600"
        : "border-border text-muted-foreground hover:border-red-400 hover:text-red-700";
    if (s === "ReadyForPickup")
    return statusFilter === s
    ? "bg-violet-600 text-white border-violet-600"
    : "border-border text-muted-foreground hover:border-violet-400 hover:text-violet-700";
    if (s === "OnTheWay")
    return statusFilter === s
    ? "bg-blue-600 text-white border-blue-600"
        : "border-border text-muted-foreground hover:border-blue-400 hover:text-blue-700";
    if (s === "Pending")
      return statusFilter === s
        ? "bg-amber-500 text-white border-amber-500"
        : "border-border text-muted-foreground hover:border-amber-400 hover:text-amber-600";
    return statusFilter === s
      ? "bg-foreground text-background border-foreground"
      : "border-border text-muted-foreground hover:border-foreground";
  };

  const statusLabelAr: Record<string, string> = {
    Pending: "قيد الانتظار",
    OnTheWay: "في الطريق",
    ReadyForPickup: "جاهز للاستلام",
    Delivered: "تم التسليم",
    Cancelled: "ملغي",
    };
    // Collect all product images in current order for lightbox navigation —
  // the color-specific image for each item, not the generic main image.
  const orderImages = useMemo(() => {
    if (!orderDetails) return [];
    return orderDetails.items
      .map((item) => getOrderItemImage(item.product, item.color))
      .filter((url): url is string => Boolean(url));
  }, [orderDetails]);

  // ── Admin order item editing handlers ───────────────────────────────────
  const openAddItem = () => {
    setItemEditorMode("add");
    setEditingItemId(null);
    setItemEditorOpen(true);
  };

  const openReplaceItem = (itemId: number) => {
    setItemEditorMode("replace");
    setEditingItemId(itemId);
    setItemEditorOpen(true);
  };

  const editingItem = orderDetails?.items.find((i) => i.id === editingItemId) || null;

  const handleConfirmItemEdit = async (selection: OrderItemSelection) => {
    if (!selectedOrderId) return;
    try {
      if (itemEditorMode === "add") {
        await addOrderItem.mutateAsync({ orderId: selectedOrderId, ...selection });
        toast({ title: isAr ? "تمت إضافة المنتج" : "Product added" });
      } else if (editingItemId) {
        const { lost } = await updateOrderItem.mutateAsync({ orderId: selectedOrderId, itemId: editingItemId, ...selection });
        toast(lost?.length ? lostPieces(lost, isAr) : { title: isAr ? "تم استبدال المنتج" : "Product replaced" });
      }
      setItemEditorOpen(false);
    } catch (err: any) {
      toast({
        title: isAr ? "خطأ" : "Error",
        description: orderProblem(err, isAr),
        variant: "destructive",
      });
    }
  };

  const handleDeleteItem = async () => {
    if (!selectedOrderId || !itemPendingDelete) return;
    try {
      const { lost } = await removeOrderItem.mutateAsync({ orderId: selectedOrderId, itemId: itemPendingDelete.id });
      toast(lost?.length ? lostPieces(lost, isAr) : { title: isAr ? "تم حذف المنتج من الطلب" : "Product removed from order" });
      setItemPendingDelete(null);
    } catch (err: any) {
      toast({ title: isAr ? "خطأ" : "Error", description: orderProblem(err, isAr), variant: "destructive" });
      setItemPendingDelete(null);
    }
  };

  const windows = (
    <>
      {/* Order detail dialog */}
      <Dialog open={showDetails} onOpenChange={(open) => { setShowDetails(open); if (!open) { setLightbox(null); onClose?.(); } }}>
        <DialogContent className="w-[calc(100%-1rem)] sm:max-w-2xl rounded-none max-h-[85svh] sm:max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-xl sm:text-2xl font-mono">
              {t.profile.orderNumber} <span className="ltr-num">#{selectedOrderId?.toString().padStart(6, "0")}</span>
            </DialogTitle>
          </DialogHeader>
          {orderDetails && (
            <div className="space-y-6 mt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-muted-foreground">
                    {t.admin.customerName}
                  </p>
                  <p className="font-medium">{orderDetails.order.fullName}</p>
                  <OrderTags order={orderDetails.order as any} />
                  {orderDetails.order.userId == null && (orderDetails.order as any).guestEmail && (
                  <p className="mt-1 text-xs text-muted-foreground ltr-num">{(orderDetails.order as any).guestEmail}</p>
                  )}
                  {orderDetails.linkedUserId && orderDetails.customerEmail && (
                      <Link
                        href={`/admin/users?user=${orderDetails.linkedUserId}`}
                      >
                        <button
                          type="button"
                          className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-md border border-primary/30 bg-primary/5 text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
                          data-testid="button-order-customer-profile"
                        >
                          <UserCircle className="w-3.5 h-3.5 shrink-0" />
                          <span className="ltr-num truncate max-w-[220px]">
                            {orderDetails.customerEmail}
                          </span>
                        </button>
                      </Link>
                    )}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {t.admin.phoneLabel}
                  </p>
                  <p className="font-medium"><span className="ltr-num">{orderDetails.order.phone?.startsWith("+") ? orderDetails.order.phone : `+${orderDetails.order.phone}`}</span></p>
                  {orderDetails.order.phone2 && (
                    <p className="font-medium text-muted-foreground"><span className="ltr-num">{orderDetails.order.phone2.startsWith("+") ? orderDetails.order.phone2 : `+${orderDetails.order.phone2}`}</span></p>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">
                    {t.admin.deliveryAddress}
                  </p>
                  <p className="font-medium">
                  {(orderDetails.order as any).deliveryMethod === "pickup"
                  ? tx(`🛍️ استلام من المتجر${(orderDetails.order as any).pickupCode ? ` — رمز الاستلام: ${(orderDetails.order as any).pickupCode}` : ""}`, `🛍️ Store pickup${(orderDetails.order as any).pickupCode ? ` — pickup code: ${(orderDetails.order as any).pickupCode}` : ""}`)
                  : `${orderDetails.order.address}, ${orderDetails.order.city}`}
                  </p>
                </div>
                {orderDetails.order.shippingRegion && (
                  <div className="sm:col-span-2">
                    <p className="text-xs text-muted-foreground">
                      {isAr ? "منطقة التوصيل" : "Delivery zone"}
                    </p>
                    <p className="font-medium">
                      {zoneNameMap[orderDetails.order.shippingRegion] || orderDetails.order.shippingRegion}
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    <CreditCard className="w-3 h-3" />{" "}
                    {isAr ? "طريقة الدفع" : "Payment"}
                  </p>
                  <p className="font-medium">
                    {orderDetails.order.paymentMethod === "Exchange" ? (
                      <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 text-xs font-semibold px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-700">
                        🔄 {isAr ? "استبدال" : "Exchange"}
                      </span>
                    ) : (
                      paymentText(orderDetails.order.paymentMethod, isAr ? "ar" : "en")
                    )}
                  </p>
                  <OrderDiscountTags order={orderDetails.order} items={orderDetails.items} />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {isAr ? "تاريخ الطلب" : "Order date"}
                  </p>
                  <p className="font-medium">
                    <span className="ltr-num">{orderDetails.order.createdAt
                      ? format(
                          new Date(orderDetails.order.createdAt),
                          "yyyy-MM-dd · h:mm aa",
                        )
                      : "—"}</span>
                  </p>
                </div>
                {detailDiscounts?.notes && (
                  <div className="sm:col-span-2">
                    <p className="text-xs text-muted-foreground">
                      {t.admin.notesLabel}
                    </p>
                    <p className="font-medium">{detailDiscounts.notes}</p>
                  </div>
                )}
              </div>

              <div className="border-t pt-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold">{t.admin.items}</h3>
                  <button
                    type="button"
                    onClick={openAddItem}
                    className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                    data-testid="button-add-order-item"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    {isAr ? "إضافة منتج" : "Add product"}
                  </button>
                </div>
                <div className="space-y-3">
                  {orderDetails.items.map((item, itemIdx) => {
                    const itemImage = getOrderItemImage(item.product, item.color);
                    // Regular price when the piece was sold at its sale price (0 when it was not).
                    const regularPrice = Number(item.originalPrice) > parseFloat(item.price) ? Number(item.originalPrice) : 0;
                    return (
                    <div
                      key={item.id}
                      className="flex gap-3 border border-border rounded-lg p-3 bg-muted/20"
                    >
                      {/* Clickable product image — clean lightbox, no dark overlay on thumbnail */}
                      <div className="flex-shrink-0">
                        {itemImage ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                images: orderImages,
                                idx: orderImages.indexOf(itemImage),
                              })
                            }
                            className="block w-20 h-24 overflow-hidden rounded-md border border-border focus:outline-none focus:ring-2 focus:ring-primary group relative"
                            title={isAr ? "عرض الصورة" : "View photo"}
                          >
                            <img
                              src={itemImage}
                              alt=""
                              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                            />
                            {/* Subtle zoom icon — light overlay only, no full black */}
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors duration-200 rounded-md flex items-end justify-end p-1.5">
                              <div className="bg-white/90 rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                                <ZoomIn className="w-3 h-3 text-gray-800" />
                              </div>
                            </div>
                          </button>
                        ) : (
                          <div className="w-20 h-24 rounded-md border border-border bg-muted flex items-center justify-center">
                            <ShoppingCart className="w-6 h-6 text-muted-foreground" />
                          </div>
                        )}
                      </div>

                      {/* Product details */}
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-sm leading-snug">
                                {productLabel(item.product) || "—"}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 mt-1">
                                {item.product?.id && (
                                  <span className="font-mono text-[10px] text-muted-foreground">
                                    <span className="ltr-num">#{String(item.product.id).padStart(4, "0")}</span>
                                  </span>
                                )}
                                {(item.product as any)?.barcode && (
                                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded">
                                    <Barcode className="w-2.5 h-2.5 shrink-0" />
                                    <span className="ltr-num">{(item.product as any).barcode}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                            {item.product?.id && (
                              <a
                                href={`/product/${item.product.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex-shrink-0 p-1.5 rounded-md hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                                title={
                                  isAr ? "فتح صفحة المنتج" : "Open product page"
                                }
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1.5 mt-2">
                            <span className="inline-flex items-center text-xs bg-secondary rounded px-2 py-0.5 font-medium">
                              {t.admin.qty}: <span className="ltr-num">{item.quantity}</span>
                            </span>
                            {item.size && (
                              <span className="inline-flex items-center text-xs bg-secondary rounded px-2 py-0.5 font-medium">
                                {t.product.size}: {item.size}
                              </span>
                            )}
                            {item.color && (
                              <span className="inline-flex items-center text-xs bg-secondary rounded px-2 py-0.5 font-medium">
                                {t.product.color}: {item.color}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-2 text-sm">
                          {item.quantity > 1 && (
                            <p className="text-xs text-muted-foreground">
                              {isAr ? "سعر الوحدة" : "Unit price"}:{" "}
                              {regularPrice > 0 && (
                                <><span className="ltr-num line-through">₪{regularPrice.toFixed(2)}</span>{" "}</>
                              )}
                              <span className="ltr-num">₪{parseFloat(item.price).toFixed(2)}</span>
                            </p>
                          )}
                          {regularPrice > 0 && orderDetails.order.paymentMethod !== "Exchange" ? (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              {/* line-through on the number itself: it does not reach into an inline-block child */}
                              <span className="ltr-num text-xs line-through text-muted-foreground">₪{(regularPrice * item.quantity).toFixed(2)}</span>
                              <span className="font-semibold">
                                <span className="ltr-num">₪{(parseFloat(item.price) * item.quantity).toFixed(2)}</span>
                              </span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60" data-testid={`tag-sale-${item.id}`}>
                                {isAr ? "تخفيض" : "Sale"} <span className="ltr-num">−₪{((regularPrice - parseFloat(item.price)) * item.quantity).toFixed(2)}</span>
                              </span>
                            </div>
                          ) : orderDetails.order.paymentMethod === "Exchange" ? (
                            <div className="flex items-center gap-2">
                              <span className="ltr-num text-xs line-through text-muted-foreground">₪{(parseFloat(item.price) * item.quantity).toFixed(2)}</span>
                              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                <span className="ltr-num">₪0.00</span>
                              </span>
                            </div>
                          ) : (
                            <p className="font-semibold">
                              <span className="ltr-num">₪{(parseFloat(item.price) * item.quantity).toFixed(2)}</span>
                            </p>
                          )}
                        </div>

                        {/* Admin-only: replace this item's product/color/size/qty, or remove it entirely */}
                        <div className="flex items-center gap-3 mt-2 pt-2 border-t border-border/50">
                          <button
                            type="button"
                            onClick={() => openReplaceItem(item.id)}
                            className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                            data-testid={`button-replace-item-${item.id}`}
                          >
                            <Repeat className="w-3 h-3" />
                            {isAr ? "استبدال" : "Replace"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setItemPendingDelete({ id: item.id, name: productLabel(item.product) })}
                            className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-destructive transition-colors"
                            data-testid={`button-delete-item-${item.id}`}
                          >
                            <Trash2 className="w-3 h-3" />
                            {isAr ? "حذف" : "Delete"}
                          </button>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>

              {detailDiscounts && (() => {
                const d = detailDiscounts;
                const total = parseFloat(orderDetails.order.totalAmount);
                return (
                  <div className="border-t pt-4 space-y-1.5 text-sm">
                    <div className="flex justify-between text-muted-foreground">
                      <span>{isAr ? "المجموع الفرعي" : "Subtotal"}</span>
                      <span className="ltr-num">₪{d.subtotal.toFixed(2)}</span>
                    </div>
                    {d.codeDiscount > 0 && (
                      <div className="flex justify-between text-rose-600 dark:text-rose-400">
                        <span className="flex items-center gap-1.5">
                          {isAr ? "خصم" : "Discount"}
                          {d.code && (
                            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 font-semibold">
                              {d.code}
                            </span>
                          )}
                        </span>
                        <span className="ltr-num">−₪{d.codeDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {d.exchangeDiscount > 0 && (
                      <div className="flex justify-between text-rose-600 dark:text-rose-400">
                        <span>{isAr ? "خصم الاستبدال" : "Exchange discount"}</span>
                        <span className="ltr-num">−₪{d.exchangeDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {d.bundleDiscount > 0 && (
                      <div className="flex justify-between text-rose-600 dark:text-rose-400" data-testid="row-bundle-discount">
                        <span>{isAr ? "خصم الكمية (عرض السلة)" : "Bundle discount (cart offer)"}</span>
                        <span className="ltr-num">−₪{d.bundleDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {d.otherDiscount > 0 && (
                      <div className="flex justify-between text-rose-600 dark:text-rose-400">
                        <span>{isAr ? "خصم آخر" : "Other discount"}</span>
                        <span className="ltr-num">−₪{d.otherDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {d.credit > 0 && (
                      <div className="flex justify-between text-amber-700 dark:text-amber-400">
                        <span>{isAr ? "رصيد نقاط مستخدم" : "Points credit used"}</span>
                        <span className="ltr-num">−₪{d.credit.toFixed(2)}</span>
                      </div>
                    )}
                    {/* Delivery at its normal price, then what the delivery offer took off it. */}
                    {d.shippingFull > 0 && (
                      <div className="flex justify-between text-muted-foreground">
                        <span>{isAr ? "الشحن" : "Shipping"}</span>
                        <span className="ltr-num">₪{d.shippingFull.toFixed(2)}</span>
                      </div>
                    )}
                    {d.shippingDiscount > 0 && (
                      <div className="flex justify-between text-rose-600 dark:text-rose-400" data-testid="row-delivery-discount">
                        <span className="flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                          {d.freeDelivery
                            ? isAr ? "توصيل مجاني (عرض السلة)" : "Free delivery (cart offer)"
                            : isAr ? "خصم التوصيل (عرض السلة)" : "Delivery discount (cart offer)"}
                        </span>
                        <span className="ltr-num">−₪{d.shippingDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {d.gift && (
                      <div className="flex justify-between" data-testid="row-offer-gift">
                        <span className="flex items-center gap-1.5">
                          <Gift className="w-3.5 h-3.5 shrink-0" />
                          {isAr ? `${d.gift} (عرض السلة)` : "Free gift (cart offer)"}
                        </span>
                        <span>{isAr ? "مجاناً" : "Free"}</span>
                      </div>
                    )}
                    {d.totalSaved > 0 && (
                      <div className="text-emerald-700 dark:text-emerald-400 text-xs pt-1">
                        <div className="flex justify-between">
                          <span className="font-semibold">
                            {isAr ? "إجمالي ما وفّره الزبون" : "Total customer saved"}
                          </span>
                          <span className="font-bold ltr-num">
                            ₪{d.totalSaved.toFixed(2)}
                          </span>
                        </div>
                        {d.saleSavings > 0 && (
                          <p className="text-[11px] mt-0.5 opacity-80">
                            {isAr
                              ? <>يشمل <span className="ltr-num">₪{d.saleSavings.toFixed(2)}</span> من تخفيضات أسعار المنتجات</>
                              : <>Includes <span className="ltr-num">₪{d.saleSavings.toFixed(2)}</span> from sale prices</>}
                          </p>
                        )}
                      </div>
                    )}
                    {/* Admin-only: what the customer saved. This view is only
                        reachable from the admin panel, so it's never
                        shown to the customer. */}
                    {(d.totalSaved - d.exchangeDiscount > 0 || d.gift) && (
                      <p className="text-[10px] text-muted-foreground flex items-center gap-1 pt-0.5">
                        <Lock className="w-2.5 h-2.5" />
                        {isAr ? "مرئي للمشرف فقط" : "Visible to admin only"}
                      </p>
                    )}
                    <div className="flex justify-between items-center font-bold text-base pt-2 border-t">
                      <span>{t.admin.totalLabel}</span>
                      <span
                        className={
                          orderDetails.order.paymentMethod === "Exchange"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : ""
                        }
                      >
                        <span className="ltr-num">₪{total.toFixed(2)}</span>
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="border-t pt-4">
                <label className="text-sm font-medium">
                  {t.admin.changeStatus}
                </label>
                <Select
                  value={orderDetails.order.status}
                  onValueChange={(v) =>
                    handleStatusChange(orderDetails.order.id, v)
                  }
                >
                  <SelectTrigger
                    className="w-full mt-2"
                    data-testid="select-order-status-detail"
                    >
                    <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                    {statusOptionsFor(orderDetails?.order).map((s) => (
                      <SelectItem key={s} value={s}>
                        {(t.orderStatus as any)?.[s] || s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {/* Lightbox lives inside DialogContent so Radix doesn't block its events */}
          {lightbox && (
            <Lightbox
              images={lightbox.images}
              startIndex={Math.max(0, lightbox.idx)}
              onClose={() => setLightbox(null)}
              isAr={isAr}
            />
          )}
        </DialogContent>
      </Dialog>

      <OrderItemEditor
        open={itemEditorOpen}
        onOpenChange={setItemEditorOpen}
        mode={itemEditorMode}
        language={language as "ar" | "en"}
        initial={
          itemEditorMode === "replace" && editingItem
            ? {
                productId: editingItem.productId,
                color: editingItem.color,
                size: editingItem.size,
                quantity: editingItem.quantity,
              }
            : undefined
        }
        isSubmitting={addOrderItem.isPending || updateOrderItem.isPending}
        onConfirm={handleConfirmItemEdit}
      />

      <AlertDialog open={!!itemPendingDelete} onOpenChange={(open) => !open && setItemPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{isAr ? "حذف المنتج من الطلب؟" : "Remove this product from the order?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {isAr
                ? `سيتم حذف "${itemPendingDelete?.name || ""}" من الطلب وإعادة الكمية إلى المخزون.`
                : `"${itemPendingDelete?.name || ""}" will be removed from the order and its quantity returned to stock.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{isAr ? "إلغاء" : "Cancel"}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteItem} className="bg-destructive hover:bg-destructive/90">
              {isAr ? "حذف" : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
  if (only) return windows;

  if (!reportsPageEnabled) {
    return (
      <AdminLayout>
        <div className="flex flex-col items-center justify-center py-24 text-center gap-3">
          <ShoppingCart className="w-10 h-10 text-muted-foreground/40" />
          <p className="text-muted-foreground font-medium">
            {isAr ? "صفحة الطلبات معطّلة حالياً" : "The orders page is currently disabled"}
          </p>
          <p className="text-xs text-muted-foreground/70">
            {isAr
              ? "يمكن تفعيلها من صفحة محتوى الموقع"
              : "It can be re-enabled from the Site Content page"}
          </p>
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <AdminPageHeader
        title={t.admin.orders}
        description={t.admin.manageOrders}
        icon={ShoppingCart}
        iconGradient="from-blue-500 to-indigo-600"
        testId="text-orders-title"
      />

      {/* Status tabs */}
      <div className="flex overflow-x-auto scrollbar-hide gap-2 mb-5 pb-1 -mx-1 px-1">
        {STATUSES.map((s) => {
          const dotColor =
            s === "Pending"
            ? "bg-amber-400"
            : s === "ReadyForPickup"
            ? "bg-violet-500"
            : s === "OnTheWay"
                ? "bg-blue-500"
                : s === "Delivered"
                  ? "bg-emerald-500"
                  : s === "Cancelled"
                    ? "bg-rose-400"
                    : "";
          const isActive = statusFilter === s;
          return (
            <button
              key={s}
              onClick={() => {
                setStatusFilter(s);
                setSelectedIds(new Set());
                lastClickedIndexRef.current = null;
              }}
              className={`inline-flex flex-shrink-0 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border transition-all rounded-full whitespace-nowrap ${statusTabColor(s)}`}
              data-testid={`filter-status-${s}`}
            >
              {dotColor && (
                <span
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isActive ? "bg-current opacity-60" : dotColor}`}
                />
              )}
              {s === "All"
                ? t.admin.allOrders || tx("الكل", "All")
                : (t.orderStatus as any)?.[s] || s}
              <span
                className={`text-[10px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center ${isActive ? "bg-white/20" : "bg-secondary"}`}
              >
                {statusCounts[s] || 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + Date filters + Print */}
      <div className="flex flex-wrap gap-3 mb-5">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.admin.searchOrders}
            className="border border-border bg-background ps-9 pe-8 py-2.5 text-sm rounded-lg outline-none focus:border-primary transition-colors w-full"
            data-testid="input-admin-search-orders"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="relative">
          <Calendar className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            onClick={(e) => {
              const el = e.currentTarget as HTMLInputElement & {
                showPicker?: () => void;
              };
              try {
                el.showPicker?.();
              } catch {}
            }}
            className="h-10 cursor-pointer border border-input bg-background ps-9 pe-8 text-sm rounded-md shadow-sm outline-none transition-colors hover:border-foreground/40 focus:border-foreground/60 focus:ring-2 focus:ring-foreground/10 [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:end-0 [&::-webkit-calendar-picker-indicator]:top-0 [&::-webkit-calendar-picker-indicator]:bottom-0 [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:cursor-pointer"
            data-testid="input-admin-date-filter"
          />
          {dateFilter && (
            <button
              onClick={() => setDateFilter("")}
              className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground z-10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Print dropdown */}
        <div className="relative">
          {showPrintMenu && (
            <div className="fixed inset-0 z-40" onClick={() => setShowPrintMenu(false)} />
          )}
          <button
            onClick={() => setShowPrintMenu((v) => !v)}
            disabled={isPrinting}
            className={`inline-flex items-center gap-2 h-10 px-4 border rounded-lg text-sm font-semibold transition-all disabled:opacity-60 shadow-sm ${
              showPrintMenu
                ? "bg-foreground text-background border-foreground"
                : "bg-background border-input hover:border-foreground/40 hover:bg-muted/40"
            }`}
            data-testid="button-print-orders"
          >
            {isPrinting
              ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
              : <Printer className="w-4 h-4" />
            }
            <span className="text-xs sm:text-sm">{isAr ? "طباعة" : "Print"}</span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showPrintMenu ? "rotate-180" : ""}`} />
          </button>

          {showPrintMenu && (
            <div className="absolute end-0 top-full mt-2 z-50 bg-popover border border-border rounded-xl shadow-2xl overflow-hidden w-[min(16rem,calc(100vw-2rem))] animate-in fade-in-0 zoom-in-95 duration-150">
              {/* Header */}
              <div className="px-4 pt-3 pb-2 border-b border-border">
                <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                  {isAr ? "خيارات الطباعة" : "Print Options"}
                </p>
              </div>

              {/* Today */}
              <button
                onClick={() => handlePrint("today")}
                className="group flex items-center gap-3 w-full px-4 py-3 text-start hover:bg-muted/60 transition-colors"
                data-testid="print-today"
              >
                <span className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-100 dark:border-blue-900 flex items-center justify-center shrink-0 group-hover:bg-blue-100 dark:group-hover:bg-blue-900/60 transition-colors">
                  <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold leading-tight">{isAr ? "طلبات اليوم" : "Today's Orders"}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 font-mono">{format(new Date(), "yyyy-MM-dd")}</p>
                </div>
                <span className="text-[10px] font-bold text-blue-600 bg-blue-50 dark:bg-blue-950 px-1.5 py-0.5 rounded-full border border-blue-100 dark:border-blue-900 shrink-0">
                  {(orders || []).filter(o => o.createdAt && format(new Date(o.createdAt), "yyyy-MM-dd") === format(new Date(), "yyyy-MM-dd")).length}
                </span>
              </button>

              {/* Filtered / current view */}
              <button
                onClick={() => handlePrint("filtered")}
                className="group flex items-center gap-3 w-full px-4 py-3 text-start hover:bg-muted/60 transition-colors border-t border-border/50"
                data-testid="print-filtered"
              >
                <span className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-100 dark:border-amber-900 flex items-center justify-center shrink-0 group-hover:bg-amber-100 dark:group-hover:bg-amber-900/60 transition-colors">
                  <Search className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold leading-tight">{isAr ? "النتائج المعروضة" : "Current View"}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{isAr ? "حسب الفلتر الحالي" : "Based on active filters"}</p>
                </div>
                <span className="text-[10px] font-bold text-amber-700 bg-amber-50 dark:bg-amber-950 px-1.5 py-0.5 rounded-full border border-amber-100 dark:border-amber-900 shrink-0">
                  {filteredOrders?.length ?? 0}
                </span>
              </button>

              {/* All orders */}
              <button
                onClick={() => handlePrint("all")}
                className="group flex items-center gap-3 w-full px-4 py-3 text-start hover:bg-muted/60 transition-colors border-t border-border/50"
                data-testid="print-all"
              >
                <span className="w-9 h-9 rounded-lg bg-secondary border border-border flex items-center justify-center shrink-0 group-hover:bg-muted transition-colors">
                  <FileText className="w-4 h-4 text-foreground/70" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold leading-tight">{isAr ? "جميع الطلبات" : "All Orders"}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{isAr ? "كل السجلات" : "Complete record"}</p>
                </div>
                <span className="text-[10px] font-bold text-foreground/60 bg-secondary px-1.5 py-0.5 rounded-full border border-border shrink-0">
                  {orders?.length ?? 0}
                </span>
              </button>

              {/* Footer hint */}
              <div className="px-4 py-2.5 bg-muted/30 border-t border-border">
                <p className="text-[10px] text-muted-foreground text-center">
                  {isAr ? "يفتح نافذة طباعة منفصلة" : "Opens a separate print window"}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div
          className="mb-4 flex flex-wrap items-center gap-3 bg-foreground text-background px-4 py-3 animate-in slide-in-from-top-2 duration-200"
          data-testid="bulk-action-bar"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 font-bold text-sm">
              <ListChecks className="w-4 h-4 shrink-0" />
              <span>
                {isAr
                  ? `${selectedIds.size} طلب محدد`
                  : `${selectedIds.size} selected`}
              </span>
            </div>
            <span className="h-4 w-px bg-background/20 shrink-0" />
            <span className="text-sm font-semibold text-background/80">
              <span className="ltr-num">₪{selectedTotal.toFixed(2)}</span>
            </span>
          </div>

          <div className="flex-1" />

          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-xs text-background/60 whitespace-nowrap hidden sm:block">
              {isAr ? "تغيير إلى:" : "Set to:"}
            </label>
            <div className="relative">
              <select
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value)}
                className="appearance-none bg-background/15 border border-background/25 text-background text-xs px-3 py-1.5 rounded focus:outline-none focus:border-background/60 pe-6 cursor-pointer"
                data-testid="select-bulk-status"
              >
                {ACTION_STATUSES.map((s) => (
                  <option
                    key={s}
                    value={s}
                    className="text-foreground bg-background"
                  >
                    {isAr ? statusLabelAr[s] : (t.orderStatus as any)?.[s] || s}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3 h-3 absolute end-1.5 top-1/2 -translate-y-1/2 text-background/50 pointer-events-none" />
            </div>
            <Button
              size="sm"
              onClick={handleBulkUpdate}
              disabled={bulkUpdate.isPending}
              className="bg-background text-foreground hover:bg-background/90 text-xs h-7 px-4 font-bold"
              data-testid="button-bulk-update"
            >
              {bulkUpdate.isPending
                ? isAr
                  ? "جاري..."
                  : "Updating…"
                : isAr
                  ? "تطبيق"
                  : "Apply"}
            </Button>
            <button
              onClick={() => {
                setDeleteConfirmCount("");
                setDeleteConfirmOpen(true);
              }}
              className="flex items-center gap-1 text-xs text-red-300 hover:text-red-200 transition-colors border border-red-400/30 hover:border-red-400/60 px-2.5 py-1.5 rounded"
              data-testid="button-bulk-delete"
            >
              <Trash2 className="w-3 h-3" />
              {isAr ? "حذف نهائي" : "Delete"}
            </button>
            <button
              onClick={() => {
                setSelectedIds(new Set());
                lastClickedIndexRef.current = null;
              }}
              className="flex items-center gap-1 text-xs text-background/60 hover:text-background transition-colors border border-background/20 hover:border-background/50 px-2.5 py-1.5 rounded"
              data-testid="button-clear-selection"
            >
              <X className="w-3 h-3" />
              {isAr ? "إلغاء" : "Clear"}
            </button>
          </div>
        </div>
      )}

      <AlertDialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          setDeleteConfirmOpen(open);
          if (!open) setDeleteConfirmCount("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isAr ? "حذف الطلبات نهائياً؟" : "Permanently delete orders?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isAr
                ? "سيتم حذف الطلبات المحددة نهائياً مع طلبات الاستبدال المرتبطة بها، ولا يمكن التراجع عن هذا الإجراء."
                : "The selected orders and their exchange requests will be permanently deleted. This cannot be undone."}
              {/* A cancelled order gave its pieces back when it was cancelled. */}
              {orders?.some((o) => selectedIds.has(o.id) && o.status !== "Cancelled") && (
                <span className="mt-2 block font-semibold text-foreground" data-testid="text-delete-restock">
                  {isAr ? "ستُعاد القطع إلى المخزون." : "The pieces go back into stock."}
                </span>
              )}
            </AlertDialogDescription>
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50/60 p-3 dark:border-red-900 dark:bg-red-950/20">
              <p className="text-sm font-semibold text-foreground mb-2">
                {isAr
                  ? <>للتأكيد، اكتب عدد الطلبات المحددة: <span className="text-red-600 ltr-num">{selectedIds.size}</span></>
                  : <>To confirm, enter the number of selected orders: <span className="text-red-600 ltr-num">{selectedIds.size}</span></>}
              </p>
              <Input
                type="text"
                inputMode="numeric"
                value={deleteConfirmCount}
                onChange={(e) => setDeleteConfirmCount(e.target.value.replace(/\D/g, ""))}
                placeholder={String(selectedIds.size)}
                className="h-11 bg-background text-center text-lg font-bold ltr-num"
                dir="ltr"
                data-testid="input-confirm-delete-count"
                autoFocus
              />
            </div>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">
              {isAr ? "إلغاء" : "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              disabled={bulkDeleteMutation.isPending || Number(deleteConfirmCount) !== selectedIds.size}
              className="bg-red-600 text-white hover:bg-red-700"
              data-testid="button-confirm-delete"
            >
              {bulkDeleteMutation.isPending
                ? isAr ? "جاري الحذف..." : "Deleting…"
                : isAr ? "حذف نهائي" : "Delete permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {selectedIds.size > 0 && (
        <p className="text-[11px] text-muted-foreground mb-3 -mt-2">
          {isAr
            ? "اضغط Shift + نقرة لتحديد نطاق · Esc للإلغاء"
            : "Shift+click to select a range · Esc to clear"}
        </p>
      )}

      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block max-xl:[&_td]:px-2.5 max-xl:[&_th]:px-2.5 max-lg:[&_td]:px-1.5 max-lg:[&_th]:px-1.5">
        <Table>
          <TableHeader className="bg-secondary/50">
            <TableRow>
              <TableHead className="w-12 ps-4">
                <SelectBox
                  checked={allFilteredSelected}
                  indeterminate={someSelected && !allFilteredSelected}
                  onChange={toggleSelectAll}
                  testId="button-select-all"
                />
              </TableHead>
              <TableHead>{t.admin.orderId}</TableHead>
              <TableHead>{t.admin.date}</TableHead>
              <TableHead>{t.admin.customer}</TableHead>
              <TableHead>{t.admin.amount}</TableHead>
              <TableHead>{t.admin.status}</TableHead>
              <TableHead>{t.admin.action}</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8">
                  <div className="flex justify-center">
                    <div className="w-7 h-7 rounded-full border-2 border-foreground/20 border-t-foreground animate-spin" />
                  </div>
                </TableCell>
              </TableRow>
            ) : filteredOrders?.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="text-center py-12 text-muted-foreground"
                >
                  {t.admin.noOrders || tx("لا توجد طلبات", "No orders")}
                </TableCell>
              </TableRow>
            ) : (
              <RowsInSight rows={filteredOrders ?? []} keyOf={(o) => o.id} guess={73} columns={8} words={ORDER_WORDS}>
                {(o, index) => {
                const isSelected = selectedIds.has(o.id);
                return (
                  <TableRow
                    key={o.id}
                    data-testid={`row-order-${o.id}`}
                    onClick={(e) => {
                      const target = e.target as HTMLElement;
                      if (
                        target.closest("select") ||
                        target.closest("button[data-detail]")
                      )
                        return;
                      toggleSelect(o.id, index, e.shiftKey);
                    }}
                    className={`cursor-pointer select-none transition-colors ${
                      isSelected
                        ? "bg-primary/8 border-s-[3px] border-s-primary"
                        : "hover:bg-muted/40 border-s-[3px] border-s-transparent"
                    }`}
                  >
                    <TableCell className="ps-4">
                      <SelectBox
                        checked={isSelected}
                        onChange={(e) => toggleSelect(o.id, index, e.shiftKey)}
                        testId={`checkbox-order-${o.id}`}
                      />
                    </TableCell>
                    <TableCell className="font-mono font-medium text-sm">
                      <span className="ltr-num">#{o.id.toString().padStart(6, "0")}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="block text-sm">
                        <span className="ltr-num">{o.createdAt
                          ? format(new Date(o.createdAt), "yyyy-MM-dd")
                          : "—"}</span>
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        <span className="ltr-num">{o.createdAt
                          ? format(new Date(o.createdAt), "h:mm aa")
                          : ""}</span>
                      </span>
                    </TableCell>
                    <TableCell>
                      <p className="text-sm font-medium">{o.fullName}</p>
                      <p className="text-xs text-muted-foreground">{o.deliveryMethod === "pickup" ? tx("استلام من المتجر", "Store pickup") : o.city}</p>
                      <OrderTags order={o} />
                      </TableCell>
                    <TableCell className="font-semibold">
                      <span className="ltr-num">₪{parseFloat(o.totalAmount).toFixed(2)}</span>
                    </TableCell>
                    <TableCell>{getStatusBadge(o.status)}</TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={o.status}
                        onValueChange={(v) => handleStatusChange(o.id, v)}
                        disabled={updateStatus.isPending}
                      >
                        <SelectTrigger
                          className="h-8 w-[140px] text-xs"
                          data-testid={`select-order-status-${o.id}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                        {statusOptionsFor(o).map((s) => (
                        <SelectItem key={s} value={s} className="text-xs">
                        {(t.orderStatus as any)?.[s] || s}
                        </SelectItem>
                        ))}
                        </SelectContent>
                        </Select>
                        </TableCell>
                    <TableCell className="whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleViewDetails(o.id)}
                        data-detail="true"
                        data-testid={`button-view-order-${o.id}`}
                      >
                        <Eye className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => printOrder(o.id)}
                        disabled={printingId !== null}
                        title={isAr ? "طباعة الطلب" : "Print the order"}
                        aria-label={isAr ? "طباعة الطلب" : "Print the order"}
                        data-detail="true"
                        data-testid={`button-print-order-${o.id}`}
                      >
                        {printingId === o.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
                }}
              </RowsInSight>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Mobile select-all bar */}
      {filteredOrders && filteredOrders.length > 0 && (
        <div className="md:hidden flex items-center gap-3 bg-secondary/50 border border-border px-3 py-2.5 mb-2">
          <SelectBox
            checked={allFilteredSelected}
            indeterminate={someSelected && !allFilteredSelected}
            onChange={toggleSelectAll}
            testId="button-select-all-mobile"
          />
          <span className="text-sm text-muted-foreground">
            {isAr ? "تحديد الكل" : "Select All"}
          </span>
          {someSelected && (
            <span className="ms-auto text-xs font-semibold text-primary">
              {selectedIds.size} {isAr ? "محدد" : "selected"}
            </span>
          )}
        </div>
      )}

      {/* Mobile cards */}
      <div className="md:hidden space-y-2">
        {isLoading ? (
          <div className="py-8 flex justify-center">
            <div className="w-7 h-7 rounded-full border-2 border-foreground/20 border-t-foreground animate-spin" />
          </div>
        ) : filteredOrders?.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            {t.admin.noOrders || tx("لا توجد طلبات", "No orders")}
          </div>
        ) : (
          <RowsInSight rows={filteredOrders ?? []} keyOf={(o) => o.id} guess={176}>
            {(o, index) => {
            const isSelected = selectedIds.has(o.id);
            return (
              <div
                key={o.id}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (
                    target.closest("select") ||
                    target.closest("button[data-detail]")
                  )
                    return;
                  toggleSelect(o.id, index, e.shiftKey);
                }}
                className={`cursor-pointer select-none space-y-3 rounded-xl border bg-card p-4 transition-colors ${
                  isSelected
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border hover:bg-muted/30"
                }`}
                data-testid={`card-order-${o.id}`}
              >
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-2">
                    <SelectBox
                      checked={isSelected}
                      onChange={(e) => toggleSelect(o.id, index, e.shiftKey)}
                      testId={`checkbox-order-mobile-${o.id}`}
                    />
                    <div>
                      <p className="font-mono font-semibold text-sm">
                        <span className="ltr-num">#{o.id.toString().padStart(6, "0")}</span>
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        <span className="ltr-num">{o.createdAt
                          ? `${format(new Date(o.createdAt), "yyyy-MM-dd")} · ${format(new Date(o.createdAt), "h:mm aa")}`
                          : "—"}</span>
                      </p>
                    </div>
                  </div>
                  {getStatusBadge(o.status)}
                </div>
                <div className="flex justify-between items-center">
                  <div>
                    <p className="text-sm font-medium">{o.fullName}</p>
                    <p className="text-xs text-muted-foreground">{o.deliveryMethod === "pickup" ? tx("استلام من المتجر", "Store pickup") : o.city}</p>
                    <OrderTags order={o} />
                    </div>
                    <p className="font-bold text-base">
                    <span className="ltr-num">₪{parseFloat(o.totalAmount).toFixed(2)}</span>
                  </p>
                </div>
                <div
                  className="flex items-center gap-2 pt-2 border-t border-border"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Select
                    value={o.status}
                    onValueChange={(v) => handleStatusChange(o.id, v)}
                    disabled={updateStatus.isPending}
                  >
                    <SelectTrigger
                      className="h-9 flex-1 text-xs"
                      data-testid={`select-order-status-mobile-${o.id}`}
                      >
                      <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                      {statusOptionsFor(o).map((s) => (
                        <SelectItem key={s} value={s} className="text-xs">
                          {(t.orderStatus as any)?.[s] || s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleViewDetails(o.id)}
                    data-detail="true"
                    className="h-9 px-4 text-xs gap-1.5 rounded-lg font-medium"
                    data-testid={`button-view-order-mobile-${o.id}`}
                  >
                    <Eye className="w-3.5 h-3.5" /> {t.admin.action}
                  </Button>
                </div>
              </div>
            );
            }}
          </RowsInSight>
        )}
      </div>

      {windows}
    </AdminLayout>
  );
}

export default function Orders() {
  return <OrdersPage />;
}

/** One order's window over the page that is open (the till: components/pos/OrderWindow.tsx). */
export function OrderWindow({ id, onClose }: { id: number; onClose: () => void }) {
  // Above the till's own windows, with everything it opens itself (index.css).
  useEffect(() => {
    document.body.classList.add("order-over");
    return () => document.body.classList.remove("order-over");
  }, []);
  // A piece scanned while the order is open does not go on the sale behind it.
  useScanned(() => {});
  return <OrdersPage only={id} onClose={onClose} />;
}
