import { Check, Truck } from "lucide-react";
import { quoteCartOffers, readCartOfferSettings } from "@shared/cartOffers";
import { useLanguage } from "@/i18n";
import { useCart } from "@/store/use-cart";
import { useSiteSettings } from "@/hooks/use-site-settings";
import { cn } from "@/lib/utils";

const money = (n: number) => `₪${Number.isInteger(n) ? n : n.toFixed(2)}`;

/**
 * The cart's free-delivery progress, shown on the product page. It runs the SAME
 * offer function as the cart and the server, on what is already in the cart plus
 * this piece, so the customer sees how close this purchase gets her to free
 * delivery. The threshold and the Interior discount come from the admin's settings.
 */
export function ProductDeliveryOffer({
  unitPrice,
  quantity,
  className,
}: {
  /** What one piece costs the customer right now (the sale price when there is one). */
  unitPrice: number;
  quantity: number;
  className?: string;
}) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { items } = useCart();
  const { data: siteSettings } = useSiteSettings();

  const settings = readCartOfferSettings(siteSettings as any);
  if (!settings.deliveryOn) return null;

  const cartSpend = items.reduce((total, item) => {
    const price = parseFloat(String(item.product.discountPrice || item.product.price)) || 0;
    return total + price * item.quantity;
  }, 0);
  const cartCount = items.reduce((n, item) => n + item.quantity, 0);
  const qty = Math.max(1, quantity);

  const quote = quoteCartOffers(settings, {
    spend: cartSpend + unitPrice * qty,
    itemCount: cartCount + qty,
    shipping: 0,
  });
  const offer = quote.offers.find((o) => o.id === "delivery");
  if (!offer) return null;

  const interiorNote = ar
    ? `ولمنطقة الداخل خصم ${money(settings.interiorDiscount)} من سعر التوصيل`
    : `${money(settings.interiorDiscount)} off delivery for the ’48 territories`;
  const title = offer.unlocked
    ? ar ? "مبروك! توصيلك مجاني للقدس والضفة مع هذا الطلب" : "Free delivery to Jerusalem & the West Bank with this order"
    : ar ? `أضيفي ${money(offer.remaining)} للتوصيل المجاني للقدس والضفة` : `Add ${money(offer.remaining)} more for free delivery to Jerusalem & the West Bank`;

  return (
    <div className={cn("rounded-2xl bg-secondary px-3.5 py-3", className)} data-testid="card-product-delivery-offer">
      <p className="flex items-start gap-2 text-[13px] font-medium leading-snug text-foreground">
        {offer.unlocked ? (
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        ) : (
          <Truck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1">
          <span className={offer.unlocked ? "font-semibold" : ""} data-testid="text-product-delivery-offer">{title}</span>
          {interiorNote && <span className="mt-0.5 block text-[12px] font-normal text-foreground/65">{interiorNote}</span>}
        </span>
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(offer.progress * 100)}>
        <div
          className={cn(
            "h-full rounded-full transition-all duration-500",
            offer.unlocked ? "bg-primary" : "bg-gradient-to-r from-[#FFA8C8] to-[#FF5FA2] rtl:bg-gradient-to-l",
          )}
          style={{ width: `${Math.max(4, Math.min(100, offer.progress * 100))}%` }}
        />
      </div>
    </div>
  );
}
