import { BadgePercent, Gift } from "lucide-react";
import { useLanguage } from "@/i18n";
import { orderDiscounts, type DiscountItemInput, type DiscountOrderInput } from "@shared/orderDiscounts";

/** What an order came to, line by line, for its customer: the same figures the admin sees on the order. */
export function OrderSums({ order, items }: { order: DiscountOrderInput; items: DiscountItemInput[] }) {
  const { t, language } = useLanguage();
  const ar = language === "ar";
  const d = orderDiscounts(order, items);
  const parts = [
    { key: "offers", amount: d.saleSavings, ar: "العروض", en: "Offers" },
    { key: "code", amount: d.codeDiscount, ar: "كود الخصم", en: "Discount code" },
    { key: "bundle", amount: d.bundleDiscount, ar: "خصم الكمية", en: "Bundle" },
    { key: "delivery", amount: d.shippingDiscount, ar: "التوصيل", en: "Delivery" },
    { key: "points", amount: d.credit, ar: "النقاط", en: "Points" },
    { key: "other", amount: d.otherDiscount, ar: "خصم", en: "Discount" },
  ].filter((part) => part.amount > 0.004);
  const saved = parts.reduce((acc, part) => acc + part.amount, 0);
  return (
    <div className="border-t border-border pt-4 space-y-2 text-sm">
      <div className="flex justify-between text-muted-foreground"><span>{t.checkout.subtotal}</span><span data-testid="text-order-subtotal" className="ltr-num">₪{d.subtotal.toFixed(2)}</span></div>
      {d.codeDiscount > 0 && (
        <div className="flex justify-between text-rose-600 dark:text-rose-400">
          <span className="flex items-center gap-1.5">{ar ? "كود الخصم" : "Discount code"}{d.code && <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 font-semibold">{d.code}</span>}</span>
          <span className="font-medium ltr-num" data-testid="text-order-discount">−₪{d.codeDiscount.toFixed(2)}</span>
        </div>
      )}
      {d.bundleDiscount > 0 && (
        <div className="flex justify-between text-rose-600 dark:text-rose-400">
          <span>{ar ? "خصم الكمية" : "Bundle discount"}</span>
          <span className="font-medium ltr-num">−₪{d.bundleDiscount.toFixed(2)}</span>
        </div>
      )}
      {d.exchangeDiscount > 0 && (
        <div className="flex justify-between text-muted-foreground">
          <span>{ar ? "قيمة القطعة المبدّلة" : "Exchanged piece"}</span>
          <span className="font-medium ltr-num">−₪{d.exchangeDiscount.toFixed(2)}</span>
        </div>
      )}
      {d.otherDiscount > 0 && (
        <div className="flex justify-between text-rose-600 dark:text-rose-400">
          <span>{ar ? "خصم" : "Discount"}</span>
          <span className="font-medium ltr-num">−₪{d.otherDiscount.toFixed(2)}</span>
        </div>
      )}
      {d.credit > 0 && <div className="flex justify-between text-amber-700 dark:text-amber-400"><span>{ar ? "النقاط (رصيد مستخدم)" : "Points (credit applied)"}</span><span className="font-medium ltr-num" data-testid="text-order-credit-used">−₪{d.credit.toFixed(2)}</span></div>}
      <div className="flex justify-between text-muted-foreground">
        <span>{t.checkout.shipping}</span>
        <span className="ltr-num">
          {d.shippingDiscount > 0 && <s className="me-1.5 text-muted-foreground/70">₪{d.shippingFull.toFixed(2)}</s>}
          <span className={d.shippingDiscount > 0 ? "font-medium text-foreground" : ""}>{d.shipping > 0 ? `₪${d.shipping.toFixed(2)}` : (ar ? "مجاني" : "Free")}</span>
        </span>
      </div>
      {d.gift && (
        <div className="flex justify-between text-muted-foreground">
          <span className="flex items-center gap-1.5"><Gift className="w-3.5 h-3.5" />{ar ? d.gift : "Free gift"}</span>
          <span className="font-medium text-foreground">{ar ? "مجاناً" : "Free"}</span>
        </div>
      )}
      {saved > 0.004 && (
        <div data-testid="row-order-total-saved">
          <div className="flex justify-between text-rose-600 dark:text-rose-400">
            <span className="flex items-center gap-1.5"><BadgePercent className="w-3.5 h-3.5" />{ar ? "إجمالي ما وفّرتيه" : "You saved"}</span>
            <span className="font-medium ltr-num" data-testid="text-order-total-saved">₪{saved.toFixed(2)}</span>
          </div>
          {parts.length > 1 && (
            <p className="mt-0.5 ps-5 text-[11px] text-muted-foreground">
              {parts.map((part, i) => (
                <span key={part.key}>
                  {i > 0 && " · "}
                  {ar ? part.ar : part.en} <span className="ltr-num">₪{part.amount.toFixed(2)}</span>
                </span>
              ))}
            </p>
          )}
        </div>
      )}
      <div className="flex justify-between text-xl font-bold pt-3 border-t border-border"><span>{t.checkout.total}</span><span className="ltr-num">₪{Number(order.totalAmount).toFixed(2)}</span></div>
    </div>
  );
}
