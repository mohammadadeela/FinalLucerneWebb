import { useState } from "react";
import { BadgePercent, Check, Eye, Flame, Heart, Plus, Ruler, Shirt, Sparkles, Truck, Users, X, type LucideIcon } from "lucide-react";
import { useCart } from "@/store/use-cart";
import { optimizeCloudinaryUrl } from "@/lib/utils";
import { colourOptions, colourStock, sizeOptions } from "@/lib/cartSizes";
import { translateColorName } from "@/lib/colorFamilies";
import { shopProductName } from "@/lib/productNames";
import type { ReasonKey } from "@shared/cartSuggest";

/* Why this piece is here, in a few words. The server lists the reasons strongest first, and the
   card shows the first one: it tells her the list was chosen for her and not copied from a shelf. */
const REASON_TEXT: Record<ReasonKey, { ar: string; en: string; icon: LucideIcon }> = {
  wishlist: { ar: "من مفضلتك", en: "From your wishlist", icon: Heart },
  delivery: { ar: "تكمّل التوصيل المجاني", en: "Free delivery", icon: Truck },
  together: { ar: "تُشترى كثيراً مع قطعك", en: "Often bought together", icon: Users },
  completes: { ar: "تكمّل إطلالتك", en: "Completes your look", icon: Shirt },
  size: { ar: "متوفرة بمقاسك", en: "In your size", icon: Ruler },
  viewed: { ar: "شاهدتِها مؤخراً", en: "You viewed this", icon: Eye },
  popular: { ar: "الأكثر طلباً", en: "Popular now", icon: Flame },
  sale: { ar: "عليها خصم", en: "On sale", icon: BadgePercent },
  new: { ar: "وصلت حديثاً", en: "New arrival", icon: Sparkles },
};

/* A suggested piece inside the cart. The plus button adds it right there: if the piece has
   colours or sizes they are picked in the card itself, with no trip to the product page. */
export function QuickAddCard({
  product,
  isAr,
  onOpen,
  reasons,
  suggestedSize,
}: {
  product: any;
  isAr: boolean;
  onOpen: () => void;
  reasons?: ReasonKey[];
  /** The size she usually wears for this kind of piece; adds with one tap when nothing else needs choosing. */
  suggestedSize?: string;
}) {
  const { addToCart } = useCart();
  const colours = colourOptions(product).filter((c) => colourStock(product, c.name) > 0);
  const [open, setOpen] = useState(false);
  const [color, setColor] = useState<string | undefined>(colours[0]?.name);
  const [added, setAdded] = useState(false);
  const sizes = sizeOptions(product, color);
  const needsChoice = colours.length > 1 || sizes.length > 0;
  const oneTapSize = suggestedSize && colours.length <= 1 && sizes.some((s) => s.size === suggestedSize && s.stock > 0) ? suggestedSize : undefined;
  const reason = reasons?.[0] ? REASON_TEXT[reasons[0]] : undefined;
  const sale = product.discountPrice && Number(product.discountPrice) > 0 && Number(product.discountPrice) < Number(product.price);
  const image = colours.find((c) => c.name === color)?.mainImage || product.mainImage;

  const add = (size?: string) => {
    addToCart(product, 1, size, color);
    setAdded(true);
    setOpen(false);
  };

  return (
    <div className="rounded-2xl bg-background p-2 shadow-sm" data-testid={`card-cart-suggestion-${product.id}`}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-start">
          <img src={optimizeCloudinaryUrl(image, 200) || image} alt="" loading="lazy" className="h-14 w-12 shrink-0 rounded-xl object-cover" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-medium">{shopProductName(product)}</span>
            <span className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[13px] text-muted-foreground">
              <span className="ltr-num">₪{Number(sale ? product.discountPrice : product.price)}</span>
              {sale && <s className="ltr-num text-[11px]">₪{Number(product.price)}</s>}
              {oneTapSize && <span className="text-[12px]">· {isAr ? `مقاس ${oneTapSize}` : `Size ${oneTapSize}`}</span>}
            </span>
            {reason && (
              <span className="mt-1 flex items-center gap-1 text-[11.5px] font-medium leading-none text-primary" data-testid={`text-suggestion-reason-${product.id}`}>
                <reason.icon className="h-3 w-3 shrink-0" strokeWidth={2.2} aria-hidden />
                <span className="truncate">{isAr ? reason.ar : reason.en}</span>
              </span>
            )}
          </span>
        </button>
        <button
          type="button"
          onClick={() => (oneTapSize ? add(oneTapSize) : needsChoice ? setOpen((v) => !v) : add())}
          aria-expanded={needsChoice && !oneTapSize ? open : undefined}
          aria-label={oneTapSize ? (isAr ? `أضيفي مقاس ${oneTapSize} للسلة` : `Add size ${oneTapSize} to cart`) : isAr ? "أضيفي للسلة" : "Add to cart"}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-background transition-colors ${added ? "bg-primary" : "bg-foreground hover:bg-primary"}`}
          data-testid={`button-quick-add-${product.id}`}
        >
          {open ? <X className="h-[17px] w-[17px]" /> : added ? <Check className="h-[17px] w-[17px]" /> : <Plus className="h-[17px] w-[17px]" />}
        </button>
      </div>

      {open && (
        <div className="mt-2 space-y-2 border-t border-border/70 px-1 pb-1 pt-2.5" data-testid={`panel-quick-add-${product.id}`}>
          {colours.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              {colours.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => setColor(c.name)}
                  aria-pressed={color === c.name}
                  title={translateColorName(c.name, isAr ? "ar" : "en")}
                  className={`h-7 w-7 rounded-full border border-black/10 transition-shadow ${color === c.name ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`}
                  style={{ background: c.colorCode || "#ddd" }}
                  data-testid={`button-quick-colour-${product.id}-${c.name}`}
                />
              ))}
              <span className="text-[12px] text-muted-foreground">{color ? translateColorName(color, isAr ? "ar" : "en") : ""}</span>
            </div>
          )}
          {sizes.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="me-1 text-[12px] font-medium text-muted-foreground">{isAr ? "اختاري المقاس:" : "Pick a size:"}</span>
              {sizes.map((s) => (
                <button
                  key={s.size}
                  type="button"
                  disabled={s.stock <= 0}
                  onClick={() => add(s.size)}
                  className={`h-8 min-w-[42px] rounded-full border bg-card px-2.5 ${s.size === suggestedSize ? "border-primary text-primary" : "border-foreground/15"} text-[12.5px] font-semibold transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-35 disabled:line-through`}
                  data-testid={`button-quick-size-${product.id}-${s.size}`}
                >
                  {s.size}
                </button>
              ))}
            </div>
          ) : (
            <button type="button" onClick={() => add()} className="h-9 w-full rounded-full bg-primary text-[13px] font-semibold text-primary-foreground" data-testid={`button-quick-confirm-${product.id}`}>
              {isAr ? "أضيفي للسلة" : "Add to cart"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
