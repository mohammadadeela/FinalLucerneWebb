import { useLanguage } from "@/i18n";
import { BrandButterfly } from "@/components/ui/BrandButterfly";
import { hideShield } from "@/lib/protectMedia";

/**
 * The cover shown over the shop while a screenshot is being taken or the shopper has
 * left the page (see lib/protectMedia.ts, which shows and hides it through a class on
 * <html>; the styles are in index.css under ".lb-shield").
 *
 * It is always in the page and normally hidden, so it can appear instantly.
 */
export function ScreenShield() {
  const { language } = useLanguage();
  const ar = language === "ar";

  return (
    <div
      id="lb-screen-shield"
      dir={ar ? "rtl" : "ltr"}
      role="dialog"
      aria-modal="true"
      aria-label={ar ? "الصور محمية" : "Photos are protected"}
      onClick={() => hideShield(true)}
      data-testid="screen-shield"
    >
      <div className="lb-shield-card">
        <BrandButterfly className="lb-shield-logo" />
        <p className="lb-shield-brand">LUCERNE BOUTIQUE</p>
        <h2 className="lb-shield-title">{ar ? "صورنا محمية" : "Our photos are protected"}</h2>
        <p className="lb-shield-text">
          {ar
            ? "تصوير الشاشة وحفظ الصور غير متاح في المتجر. لمشاركة قطعة أعجبتك انسخي رقم المنتج من صفحتها، أو أرسلي رابط الصفحة."
            : "Screenshots and saving photos are turned off in our shop. To share a piece you like, copy its product number from its page, or send the page link."}
        </p>
        <button type="button" className="lb-shield-button" data-testid="button-shield-continue">
          {ar ? "متابعة التسوق" : "Continue shopping"}
        </button>
      </div>
    </div>
  );
}
