import { useState } from "react";
import { Link } from "wouter";
import { ChevronDown } from "lucide-react";
import { LucerneCoin } from "@/components/ui/lucerne-coin";
import { useLanguage } from "@/i18n";
import { useAuth } from "@/hooks/use-auth";
import { useSiteSettings } from "@/hooks/use-site-settings";
import { cn } from "@/lib/utils";

/**
 * Same loyalty rules the cart, checkout and profile already use:
 *  - 1 point for every ₪2 paid for products (added when the order is delivered)
 *  - 30 points = ₪1 store credit, converted from the profile, from 450 points (₪15)
 * Hidden when the admin switches loyalty points off, or when nothing can be bought.
 */
const SHEKELS_PER_POINT = 2;
const POINTS_PER_SHEKEL = 30;
const MIN_CONVERT_POINTS = 450;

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

  const worth = (points / POINTS_PER_SHEKEL).toFixed(2);
  const convertShekels = MIN_CONVERT_POINTS / POINTS_PER_SHEKEL;

  const steps = ar
    ? [
        `كل ₪${SHEKELS_PER_POINT} تدفعينها = نقطة، وتُضاف عند استلام طلبك.`,
        `عند ${MIN_CONVERT_POINTS} نقطة (₪${convertShekels}) حوّليها إلى رصيد من حسابك: كل ${POINTS_PER_SHEKEL} نقطة = ₪1.`,
        "استخدمي الرصيد للدفع في أي طلب.",
      ]
    : [
        `Every ₪${SHEKELS_PER_POINT} you spend earns 1 point, added once your order is delivered.`,
        `From ${MIN_CONVERT_POINTS} points (₪${convertShekels}) convert them to store credit in your profile: ${POINTS_PER_SHEKEL} points = ₪1.`,
        "Use your credit to pay for any order at checkout.",
      ];

  return (
    <div
      className={cn("overflow-hidden rounded-2xl bg-blush/50 ring-1 ring-berry/10", className)}
      data-testid="card-product-points"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="product-points-how"
        className="flex w-full items-center gap-3 px-3.5 py-3 text-start transition-colors hover:bg-blush/60"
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
            {ar ? "تساوي حوالي " : "Worth about "}
            <span className="ltr-num font-medium text-foreground/80">₪{worth}</span>
            {ar ? " رصيداً في المتجر" : " in store credit"}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-berry-deep">
          {ar ? "كيف تعمل؟" : "How it works"}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
        </span>
      </button>

      {open && (
        <div id="product-points-how" className="border-t border-berry/10 bg-white/50 px-3.5 py-3" data-testid="panel-product-points-how">
          <ol className="space-y-2">
            {steps.map((text, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[12.5px] leading-snug text-foreground/85">
                <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-berry-deep text-[11px] font-semibold tabular-nums text-white">
                  {i + 1}
                </span>
                <span>{text}</span>
              </li>
            ))}
          </ol>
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
