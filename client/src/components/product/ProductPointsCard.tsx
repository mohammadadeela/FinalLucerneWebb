import { LucerneCoin } from "@/components/ui/lucerne-coin";
import { useLanguage } from "@/i18n";
import { useSiteSettings } from "@/hooks/use-site-settings";
import { cn } from "@/lib/utils";

/**
 * One line on the product page: how many loyalty points this purchase earns.
 * Same rule the cart, checkout and profile use: 1 point for every ₪2 paid for
 * products (added when the order is delivered). Hidden when the admin switches
 * loyalty points off.
 */
const SHEKELS_PER_POINT = 2;

export function pointsForAmount(amount: number): number {
  return Math.max(0, Math.floor(amount / SHEKELS_PER_POINT));
}

export function ProductPointsCard({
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
  const { data: siteSettings } = useSiteSettings();

  const enabled = siteSettings?.loyalty_points_enabled !== "false";
  const points = pointsForAmount(unitPrice * Math.max(1, quantity));
  if (!enabled || points <= 0) return null;

  return (
    <div
      className={cn("flex items-center gap-3 rounded-2xl bg-blush/50 px-3.5 py-2.5 ring-1 ring-berry/10", className)}
      data-testid="card-product-points"
    >
      <LucerneCoin className="h-8 w-8 shrink-0" />
      <p className="min-w-0 flex-1 text-[13.5px] font-semibold leading-snug text-foreground sm:text-sm" data-testid="text-product-points">
        {ar ? "ستحصلين على " : "Earn "}
        <span className="ltr-num text-berry-deep">{points.toLocaleString("en-US")}</span>
        {ar ? " نقطة مع هذا المنتج" : " points with this purchase"}
      </p>
    </div>
  );
}
