import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { useGuestCart } from "@/store/use-cart";
import { useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/i18n";
import { getSetting, useSiteSettings } from "@/hooks/use-site-settings";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

/* Where the bank's page sends the customer back to. It confirms the payment with the server and moves on to the
   order confirmation page (the same one cash orders land on). Opening or reloading it again is safe: a payment is
   one order. When the bank has not answered yet, it asks again for a while; after that the shop goes on asking by
   itself, and her order is made without her (server/checkout.ts), so she is never told to pay twice. */
const TRIES = 10;

export default function CheckoutSuccess() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { t, language } = useLanguage();
  const ar = language === "ar";
  const { data: settings } = useSiteSettings();
  /** not paid: she can try again. unsure: the bank or the server gave no answer. */
  const [status, setStatus] = useState<"loading" | "unpaid" | "unsure">("loading");
  const reference = new URLSearchParams(window.location.search).get("reference");

  useEffect(() => {
    if (status !== "loading") return;
    if (!reference) { setStatus("unpaid"); return; }
    let left = false;
    let timer = 0;
    const startedAt = Date.now();
    const ask = async (n: number) => {
      const res = await fetch(`/api/lahza/verify?reference=${encodeURIComponent(reference)}`, { credentials: "include" }).catch(() => null);
      const data = await res?.json().catch(() => null);
      if (left) return;
      if (res?.status === 200 && data?.order?.id) {
        // What she bought has left her account's cart already (server/checkout.ts); a guest's is in this browser.
        useGuestCart.getState().clearCart();
        void queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
        const target = data.guestToken ? `/order-confirmation/${data.order.id}?t=${data.guestToken}` : `/order-confirmation/${data.order.id}`;
        // Let the "payment confirmed" moment register before moving on.
        timer = window.setTimeout(() => setLocation(target, { replace: true }), Math.max(0, 900 - (Date.now() - startedAt)));
      } else if (res?.status === 400 || res?.status === 404) setStatus("unpaid");
      else if (n >= TRIES) setStatus("unsure");
      else timer = window.setTimeout(() => ask(n + 1), 3000);
    };
    void ask(1);
    return () => { left = true; window.clearTimeout(timer); };
  }, [status]);

  const phone = (getSetting(settings, "contact_phone") || "").replace(/\D/g, "");
  const help = phone && `https://wa.me/${phone}?text=${encodeURIComponent(ar ? `مرحباً، دفعت بالبطاقة ولم يظهر طلبي. رقم العملية: ${reference}` : `Hi, I paid by card and my order didn't show up. Reference: ${reference}`)}`;

  return (
    <div className="min-h-screen flex flex-col pt-navbar">
      <Navbar />
      <main className="flex-1 flex items-center justify-center p-4 py-20">
        <div className="text-center max-w-md">
          {status === "loading" && (
            <div className="space-y-6" data-testid="payment-verifying">
              <div className="relative mx-auto w-24 h-24">
                <span className="absolute inset-0 rounded-full border-4 border-foreground/10" />
                <span className="absolute inset-0 rounded-full border-4 border-transparent border-t-foreground animate-spin" />
                <span className="absolute inset-0 flex items-center justify-center"><ShieldCheck className="w-9 h-9 text-emerald-600" /></span>
              </div>
              <h1 className="font-display text-2xl">{ar ? "نتحقق من دفعك بأمان…" : "Securely confirming your payment…"}</h1>
              <p className="text-sm text-muted-foreground">{ar ? "لحظات ونعرض لكِ تفاصيل طلبك. لا تغلقي الصفحة." : "One moment, then we'll show your order. Please keep this page open."}</p>
            </div>
          )}

          {status === "unpaid" && (
            <div className="space-y-6">
              <h1 className="font-display text-3xl" data-testid="text-checkout-error">{ar ? "لم تكتمل عملية الدفع" : "The payment wasn't completed"}</h1>
              <p className="text-muted-foreground">{ar ? "لم يتم تأكيد أي طلب، وقطعك ما زالت في السلة." : "No order was placed, and your pieces are still in your cart."}</p>
              <Button onClick={() => setLocation("/checkout")} className="h-12 rounded-full px-8 text-sm font-semibold" data-testid="button-retry-checkout">
                {t.checkout.tryAgain}
              </Button>
            </div>
          )}

          {status === "unsure" && (
            <div className="space-y-6">
              <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><ShieldCheck className="h-9 w-9" /></span>
              <h1 className="font-display text-3xl" data-testid="text-payment-unsure">{ar ? "تأخّر تأكيد الدفع" : "Your payment is still being confirmed"}</h1>
              <p className="text-muted-foreground">
                {ar ? "إذا أتممتِ الدفع فلا تدفعي مرة ثانية: ننتظر تأكيد البنك، وطلبك يُسجّل وحده خلال دقائق." : "If you completed the payment, please don't pay again: we're waiting for the bank, and your order will be placed by itself within minutes."}
              </p>
              <div className="flex flex-wrap justify-center gap-2.5">
                <Button onClick={() => setStatus("loading")} className="h-12 rounded-full px-8 text-sm font-semibold" data-testid="button-check-payment">{ar ? "تحقّقي الآن" : "Check now"}</Button>
                {help && <Button asChild variant="outline" className="h-12 rounded-full px-8 text-sm font-semibold"><a href={help} target="_blank" rel="noreferrer">{ar ? "تواصلي معنا" : "Contact us"}</a></Button>}
              </div>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
