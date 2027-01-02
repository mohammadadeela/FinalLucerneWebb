import { useLanguage } from "@/i18n";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { Switch, Route, useLocation } from "wouter";
import { useState, useEffect, useLayoutEffect, lazy, Suspense, Component, type ReactNode } from "react";
import { queryClient } from "./lib/queryClient";
import { useLanguage as languageStore } from "./i18n";

// Product names come from the server in the shop's language, so data fetched in one
// language (or for the shop) is never reused for the other (or for the admin area).
languageStore.subscribe((state, prev) => {
  if (state.area !== prev.area) {
    queryClient.resetQueries({ predicate: (q) => JSON.stringify(q.queryKey).toLowerCase().includes("product") });
    // Banners, categories and settings carry photo addresses too: the shop gets the
    // watermarked ones and the admin area the real ones, so they are loaded again as well.
    queryClient.invalidateQueries();
  } else if (state.language !== prev.language && state.area === "store") {
    queryClient.invalidateQueries();
  }
});
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { OrderBell } from "@/components/pos/OrderBell";
import { useAbandonedCartReminder } from "@/hooks/use-abandoned-cart-reminder";
import { useSessionWatcher } from "@/hooks/use-auth";
import { usePreloadProductImages } from "@/hooks/use-products";
import NotFound from "@/pages/not-found";
import { SiInstagram } from "react-icons/si";
import { WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isPageLoadError, pageLoadFailed, type PageLoad } from "@/lib/pageLoad";
import ChatBot from "@/components/ui/ChatBot";
import DismissTarget, { useFloatingWidgets, closeInstagramForSession } from "@/components/ui/DismissTarget";
import { useCartDrawer } from "@/store/use-cart-drawer";
import { useDraggableWidget } from "@/hooks/use-draggable-widget";
import { ButterflyIntro } from "@/components/intro/ButterflyIntro";
import { returnScrollY, restoreWindowScroll } from "@/lib/navigationMemory";
import { trackVisit } from "@/lib/visitTracking";
import { useFreshPages } from "@/lib/freshPages";

import Home from "@/pages/Home";
// Admin pages load only when opened, so the shop and the till start with a much smaller download.
// (The POS and the customer screen stay in the first download: the POS must still open with no internet.)
const AdminDashboard = lazy(() => import("@/pages/admin/Dashboard"));
const AdminProducts = lazy(() => import("@/pages/admin/Products"));
const AdminOrders = lazy(() => import("@/pages/admin/Orders"));
const AdminUsers = lazy(() => import("@/pages/admin/Users"));
const AdminSiteContent = lazy(() => import("@/pages/admin/SiteContent"));
import AdminPOS from "@/pages/admin/POS";
import { PhotoView } from "@/components/admin/PhotoView";
import POSCustomer from "@/pages/admin/POSCustomer";
const AdminDatabase = lazy(() => import("@/pages/admin/Database"));
const AdminDiscountCodes = lazy(() => import("@/pages/admin/DiscountCodes"));
const AdminCategories = lazy(() => import("@/pages/admin/Categories"));
const AdminAnalytics = lazy(() => import("@/pages/admin/Analytics"));
const AdminVisitors = lazy(() => import("@/pages/admin/Visitors"));
const AdminCategoryReports = lazy(() => import("@/pages/admin/CategoryReports"));
const AdminCategoryReportDetail = lazy(() => import("@/pages/admin/CategoryReportDetail"));
const AdminExchanges = lazy(() => import("@/pages/admin/Exchanges"));
const AdminBulkUpload = lazy(() => import("@/pages/admin/BulkUpload"));
import PrivacyPolicy from "@/pages/PrivacyPolicy";
import TermsOfService from "@/pages/TermsOfService";
import Cart from "@/pages/Cart";
import Checkout from "@/pages/Checkout";
import Wishlist from "@/pages/Wishlist";
import CheckoutSuccess from "@/pages/CheckoutSuccess";
import OrderConfirmation from "@/pages/OrderConfirmation";
import ProductDetails from "@/pages/ProductDetails";
import Shop from "@/pages/Shop";
import DressesPage from "@/pages/DressesPage";
import ShoesPage from "@/pages/ShoesPage";
import ClothesPage from "@/pages/ClothesPage";
import SalesPage from "@/pages/SalesPage";

function OfflinePage() {
  const ar = document.documentElement.lang !== "en";
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-background px-6 text-center" role="alert" data-testid="page-offline">
      <WifiOff className="h-10 w-10 text-muted-foreground" strokeWidth={1.4} aria-hidden="true" />
      <h1 className="text-xl font-semibold">{ar ? "لا يوجد اتصال بالإنترنت" : "No internet connection"}</h1>
      <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
        {ar ? "ستُفتح الصفحة تلقائياً فور عودة الاتصال، وسلتكِ محفوظة." : "The page opens by itself once you're back online, and your cart is saved."}
      </p>
      <Button variant="outline" className="mt-2" onClick={() => window.location.reload()} data-testid="button-page-retry">
        {ar ? "حاولي مرة أخرى" : "Try again"}
      </Button>
    </div>
  );
}

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null; page: PageLoad | null }
> {
  state: { error: Error | null; page: PageLoad | null } = { error: null, page: null };
  static getDerivedStateFromError(error: Error) {
    // A page's file is gone (a new version went up) or there is no connection: lib/pageLoad.ts.
    return { error, page: isPageLoadError(error) ? pageLoadFailed() : null };
  }
  // Going back from a page that couldn't open shows the page before it.
  back = () => {
    if (this.state.page === "offline") this.setState({ error: null, page: null });
  };
  componentDidMount() {
    window.addEventListener("popstate", this.back);
  }
  componentWillUnmount() {
    window.removeEventListener("popstate", this.back);
  }
  render() {
    if (this.state.page === "reloading") return <div className="min-h-screen bg-background" />;
    if (this.state.page === "offline") return <OfflinePage />;
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "2rem",
            fontFamily: "system-ui, sans-serif",
            textAlign: "center",
          }}
        >
          <div style={{ maxWidth: 420 }}>
            <div style={{ fontSize: "2.5rem", marginBottom: "0.5rem" }}>⚠️</div>
            <h2 style={{ fontSize: "1.25rem", fontWeight: 700, marginBottom: "0.5rem" }}>
              حدث خطأ غير متوقع
            </h2>
            <p style={{ color: "#666", marginBottom: "0.25rem" }}>Something went wrong</p>
            <p style={{ color: "#666", fontSize: "0.9rem", marginBottom: "1.25rem" }}>
              الرجاء إعادة تحميل الصفحة — سلتك محفوظة / Please reload the page — your cart is saved
            </p>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: "#111",
                color: "#fff",
                border: "none",
                padding: "0.75rem 2rem",
                fontSize: "1rem",
                cursor: "pointer",
                borderRadius: 6,
              }}
            >
              إعادة التحميل / Reload
            </button>
            <details style={{ marginTop: "1.5rem", textAlign: "left", direction: "ltr" }}>
              <summary style={{ cursor: "pointer", color: "#999", fontSize: "0.8rem" }}>
                Technical details
              </summary>
              <pre
                style={{
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  fontSize: "0.7rem",
                  color: "#999",
                  marginTop: "0.5rem",
                }}
              >
                {(this.state.error as Error).message}
                {"\n"}
                {(this.state.error as Error).stack}
              </pre>
            </details>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const Auth = lazy(() => import("@/pages/Auth"));
const CopyCode = lazy(() => import("@/pages/CopyCode"));
const Profile = lazy(() => import("@/pages/Profile"));
const OurLocation = lazy(() => import("@/pages/OurLocation"));
const FAQ = lazy(() => import("@/pages/FAQ"));
const ShippingReturns = lazy(() => import("@/pages/ShippingReturns"));
const Contact = lazy(() => import("@/pages/Contact"));
const DynamicCategoryPage = lazy(() => import("@/pages/DynamicCategoryPage"));

function PageSkeleton() {
  return <div className="min-h-screen bg-background" />;
}

function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => { window.history.scrollRestoration = previous; };
  }, []);

  useLayoutEffect(() => {
    // Back (or Forward) to a shop page: return to the spot she left, instead of the top.
    // Every other way of opening a page still starts from the top, as before.
    if (!location.startsWith("/admin")) {
      const y = returnScrollY();
      if (y !== undefined) return restoreWindowScroll(y);
    }
    const resetScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      // Mobile browsers can scroll the body independently of the viewport.
      document.documentElement.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.body.scrollTo({ top: 0, left: 0, behavior: "instant" });
    };
    resetScroll();
    // Repeat after the destination and any closing mobile menu have committed.
    const frame = window.requestAnimationFrame(resetScroll);
    return () => window.cancelAnimationFrame(frame);
  }, [location]);
  return null;
}

/* Counts real shop visits and where they came from (admin → Visitors). */
function VisitTracker() {
  const [location] = useLocation();
  useEffect(() => { trackVisit(location); }, [location]);
  return null;
}

function PageScaleController() {
  const [location] = useLocation();

  // Before the page is painted (and before ScrollToTop below), so the page already has
  // its final size when the scroll position is set.
  useLayoutEffect(() => {
    const shouldScale =
      location === "/" ||
      location.startsWith("/product/") ||
      location === "/dresses" ||
      location === "/clothes" ||
      location === "/shoes" ||
      location === "/sales" ||
      location === "/our-location";

    document.documentElement.classList.toggle("product-details-page", shouldScale);

    return () => {
      document.documentElement.classList.remove("product-details-page");
    };
  }, [location]);

  return null;
}

/* The storefront uses the cream / berry palette; the admin area, POS and
   reports keep their neutral monochrome one (see html.admin-theme in index.css). */
function ThemeController() {
  const [location] = useLocation();
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("admin-theme", location.startsWith("/admin"));
    // The admin area and the shop each keep their own language.
    useLanguage.getState().setArea(location.startsWith("/admin") ? "admin" : "store");
  }, [location]);
  return null;
}

/** Things that belong to the shop only (the chat assistant): never shown in the admin area or POS. */
function StorefrontOnly({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  if (location.startsWith("/admin")) return null;
  return <>{children}</>;
}

function InstagramButton() {
  const [location] = useLocation();
  const dismissed = useFloatingWidgets((s) => s.hidden.instagram);
  // Out of the way while the cart panel is open, so it doesn't sit half under the panel.
  const cartOpen = useCartDrawer((s) => s.open);
  const [labelOpen, setLabelOpen] = useState(false);
  // Drag it anywhere; on a touch screen drop it on the X at the bottom to hide it.
  const drag = useDraggableWidget("instagram", 56);

  useEffect(() => {
    if (localStorage.getItem("ig_label_shown") === "1") return;
    if (window.innerWidth >= 1024) return;
    const t = setTimeout(() => {
      setLabelOpen(true);
      localStorage.setItem("ig_label_shown", "1");
      setTimeout(() => setLabelOpen(false), 4500);
    }, 20000);
    return () => clearTimeout(t);
  }, []);

  if (location.startsWith("/admin") || dismissed) return null;

  const href = "https://ig.me/m/lucerne.boutique";

  return (
    <div
      ref={drag.setRef}
      data-floating="instagram"
      {...drag.handlers}
      className={`fixed z-50 group select-none transition-opacity duration-200 ${cartOpen ? "opacity-0 pointer-events-none" : ""}`}
      aria-hidden={cartOpen || undefined}
      style={{ left: 24, bottom: 24, touchAction: "none", cursor: "grab" }}
      data-testid="instagram-widget"
    >
      {/* the small X that shows on hover: the original way to close the button */}
      <button
        data-close="true"
        data-no-drag="true"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          closeInstagramForSession();
        }}
        aria-label="Close"
        className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 hover:bg-black z-10 cursor-pointer"
        data-testid="button-instagram-close"
      >
        <X className="w-3 h-3" />
      </button>

      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        aria-label="تواصلي معنا على انستغرام"
        data-testid="button-instagram"
        className="flex items-center justify-center w-14 h-14 rounded-full bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] shadow-lg hover:scale-110 active:scale-95 transition-transform duration-200 [-webkit-touch-callout:none] [-webkit-user-drag:none]"
        style={{ cursor: "inherit" }}
      >
        <SiInstagram className="w-7 h-7 text-white" />
      </a>

      <span
        className={`absolute left-full ml-3 top-1/2 -translate-y-1/2 whitespace-nowrap bg-gradient-to-r from-[#DD2A7B] to-[#8134AF] text-white text-xs font-medium px-3 py-1.5 rounded-full pointer-events-none shadow-md transition-opacity duration-200 ${
          labelOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        راسلينا على انستغرام
      </span>
    </div>
  );
}

/** In the admin area and at the till a press on a picture opens it large (lib/opens.ts). */
function AdminPhotos() {
  const [location] = useLocation();
  return location.startsWith("/admin") ? <PhotoView /> : null;
}

function Router() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/shop" component={Shop} />
        <Route path="/dresses" component={DressesPage} />
        <Route path="/shoes" component={ShoesPage} />
        <Route path="/clothes" component={ClothesPage} />
        <Route path="/sales" component={SalesPage} />
        <Route path="/product/:id" component={ProductDetails} />
        <Route path="/cart" component={Cart} />
        <Route path="/checkout" component={Checkout} />
        <Route path="/checkout/success" component={CheckoutSuccess} />
        <Route path="/order-confirmation/:id" component={OrderConfirmation} />
        <Route path="/auth" component={Auth} />
        <Route path="/copy-code" component={CopyCode} />
        <Route path="/profile" component={Profile} />
        <Route path="/wishlist" component={Wishlist} />
        <Route path="/our-location" component={OurLocation} />
        <Route path="/faq" component={FAQ} />
        <Route path="/shipping-returns" component={ShippingReturns} />
        <Route path="/contact" component={Contact} />

        <Route path="/admin" component={AdminDashboard} />
        <Route path="/privacy-policy" component={PrivacyPolicy} />
        <Route path="/terms-of-service" component={TermsOfService} />
        <Route path="/admin/products" component={AdminProducts} />
        <Route path="/admin/orders" component={AdminOrders} />
        <Route path="/admin/users" component={AdminUsers} />
        <Route path="/admin/site-content" component={AdminSiteContent} />
        <Route path="/admin/pos" component={AdminPOS} />
        <Route path="/admin/pos-customer" component={POSCustomer} />
        <Route path="/admin/database" component={AdminDatabase} />
        <Route path="/admin/discount-codes" component={AdminDiscountCodes} />
        <Route path="/admin/categories" component={AdminCategories} />
        <Route path="/admin/analytics" component={AdminAnalytics} />
        <Route path="/admin/visitors" component={AdminVisitors} />
        <Route path="/admin/reports/categories/:id" component={AdminCategoryReportDetail} />
        <Route path="/admin/reports/categories" component={AdminCategoryReports} />
        <Route path="/admin/exchanges" component={AdminExchanges} />
        <Route path="/admin/bulk-upload" component={AdminBulkUpload} />
        <Route path="/category/:slug" component={DynamicCategoryPage} />

        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function AbandonedCartReminder() {
  useAbandonedCartReminder();
  return null;
}

function ProductImagePreloader() {
  const [location] = useLocation();
  // Only the POS admin grid benefits from preloading every product image.
  // Doing it on the public storefront saturates mobile bandwidth and delays
  // the hero/first paint. Restrict to admin POS routes.
  const isPOS = location.startsWith("/admin/pos");
  if (!isPOS) return null;
  return <ProductImagePreloaderInner />;
}

function ProductImagePreloaderInner() {
  usePreloadProductImages();
  return null;
}

/** What is on the screen follows what changes in the shop. */
function FreshPages() {
  useFreshPages();
  return null;
}

function SessionWatcher() {
  useSessionWatcher();
  return null;
}

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <PageScaleController />
          <ScrollToTop />
          <ThemeController />
          <VisitTracker />
          <SessionWatcher />
          <FreshPages />
          <AbandonedCartReminder />
          <ProductImagePreloader />
          <AdminPhotos />
          <Router />

          <StorefrontOnly>
            <ChatBot />
          </StorefrontOnly>
          <InstagramButton />
          <DismissTarget />
          <CartDrawer />
          <Toaster />
          <OrderBell />
          <ButterflyIntro />
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
