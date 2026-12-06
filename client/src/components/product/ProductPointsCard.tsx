import { useState } from "react";
import { Link } from "wouter";
import { ChevronDown, PackageCheck, ShoppingBag, Wallet } from "lucide-react";
import { LucerneCoin } from "@/components/ui/lucerne-coin";
import { useLanguage } from "@/i18n";
import { useAuth } from "@/hooks/use-auth";
import { useSiteSettings } from "@/hooks/use-site-settings";
import { cn } from "@/lib/utils";

/**
 * The loyalty points this purchase earns, on the product page. The customer sees
 * the benefit and a short "how it works"; the shop's own rates and limits (how many
 * shekels make a point, the conversion rate, the minimum) are deliberately NOT shown
 * here. The number itself follows the cart's rule (1 point per ₪2 paid for products).
 * Hidden when the admin switches loyalty points off.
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
  const { data: user } = useAuth();
  const { data: siteSettings } = useSiteSettings();
  const [open, setOpen] = useState(false);

  const enabled = siteSettings?.loyalty_points_enabled !== "false";
  const points = pointsForAmount(unitPrice * Math.max(1, quantity));
  if (!enabled || points <= 0) return null;

  const steps = ar
    ? [
        { Icon: PackageCheck, text: "تُضاف النقاط إلى حسابك بعد استلام طلبك." },
        { Icon: Wallet, text: "حوّلي نقاطك إلى رصيد في أي وقت من حسابك." },
        { Icon: ShoppingBag, text: "استخدمي الرصيد كخصم على طلبك القادم." },
      ]
    : [
        { Icon: PackageCheck, text: "Points are added to your account once your order is delivered." },
        { Icon: Wallet, text: "Exchange your points for store credit anytime from your profile." },
        { Icon: ShoppingBag, text: "Use the credit as money off your next order." },
      ];

  return (
    <div className={cn("overflow-hidden rounded-2xl bg-blush/50 ring-1 ring-berry/10", className)} data-testid="card-product-points">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="product-points-more"
        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-start transition-colors hover:bg-blush/60"
        data-testid="button-product-points-toggle"
      >
        <LucerneCoin className="h-9 w-9 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold leading-snug text-foreground sm:text-sm" data-testid="text-product-points">
            {ar ? "ستحصلين على " : "Earn "}
            <span className="ltr-num text-berry-deep">{points.toLocaleString("en-US")}</span>
            {ar ? " نقطة مع هذا المنتج" : " points with this purchase"}
          </span>
          <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">
            {ar ? "حوّليها إلى خصم على طلبك القادم" : "Turn them into money off your next order"}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-berry-deep">
          {open ? (ar ? "أقل" : "Show less") : ar ? "المزيد" : "Show more"}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
        </span>
      </button>

      {open && (
        <div id="product-points-more" className="border-t border-berry/10 bg-white/50 px-3.5 py-3" data-testid="panel-product-points-more">
          <ul className="space-y-2.5">
            {steps.map(({ Icon, text }, i) => (
              <li key={i} className="flex items-center gap-2.5 text-[12.5px] leading-snug text-foreground/85">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blush text-berry-deep">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span>{text}</span>
              </li>
            ))}
          </ul>
          {!user && (
            <p className="mt-3 text-[12px] text-muted-foreground">
              <Link href="/auth" className="font-semibold text-berry-deep underline underline-offset-2" data-testid="link-points-sign-in">
                {ar ? "سجّلي الدخول" : "Sign in"}
              </Link>
              {ar ? " أو أنشئي حساباً لتجميع نقاطك." : " or create an account to collect your points."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
