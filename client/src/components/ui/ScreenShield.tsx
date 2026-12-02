import { useLanguage } from "@/i18n";
import { X } from "lucide-react";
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
      aria-label={ar ? "صورنا خاصة بمتجرنا" : "Our photos stay in the shop"}
      onClick={() => hideShield(true)}
      data-testid="screen-shield"
    >
      <div className="lb-shield-card">
        <button
          type="button"
          className="lb-shield-close"
          aria-label={ar ? "إغلاق" : "Close"}
          data-testid="button-shield-close"
        >
          <X aria-hidden="true" />
        </button>
        <BrandButterfly className="lb-shield-logo" />
        <h2 className="lb-shield-title">{ar ? "صورنا خاصة بمتجرنا" : "Our photos stay in the shop"}</h2>
        <p className="lb-shield-text">
          {ar
            ? "نعتذر منكِ، حفظ الصور وتصوير الشاشة غير متاحين هنا حفاظاً على صور قطعنا. إذا أعجبتك قطعة، انسخي رقم المنتج أو شاركي رابط الصفحة، ويسعدنا خدمتك دائماً."
            : "Sorry about that. Saving photos and screenshots aren't available here, so our pieces stay safe. Love something? Copy its product number or share the page link. We're always happy to help."}
        </p>
        <button type="button" className="lb-shield-button" data-testid="button-shield-continue">
          {ar ? "متابعة التسوق" : "Continue shopping"}
        </button>
      </div>
    </div>
  );
}
