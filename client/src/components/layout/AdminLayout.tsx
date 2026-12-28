import { Link, useLocation } from "wouter";
import {
  LayoutDashboard, Package, ShoppingCart, Users, LogOut, ArrowLeft, ArrowRight,
  ImageIcon, Receipt, TicketPercent, FolderTree, BarChart2, ExternalLink, Database,
  Menu, X, ArrowLeftRight, Globe,
  Radar,
} from "lucide-react";
import { useAuth, useLogout } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import { useState } from "react";
import { useSiteSettings } from "@/hooks/use-site-settings";
import { AdminUndoButton } from "@/components/admin/AdminUndoButton";
import { TillKeyboard } from "@/components/pos/OnScreenKeyboard";
import { useReadyFields } from "@/lib/readyFields";
import { R2UploadStatusPill } from "@/components/admin/R2UploadStatusPill";

export function AdminLayout({
  children,
  fullscreen = false,
  menuOpen = false,
  onMenuClose,
}: {
  children: React.ReactNode;
  /**
   * When true, hides the sidebar and top bar entirely so the page (used by
   * the POS screen) can take over the full browser viewport for a clean,
   * professional in-store checkout look. The page itself is responsible for
   * providing its own way to exit fullscreen (e.g. a small button), since
   * AdminLayout renders none of its own chrome in this mode.
   */
  fullscreen?: boolean;
  /** The till on a phone opens the admin's menu itself: it slides in over the till, which stays as it is behind it. */
  menuOpen?: boolean;
  onMenuClose?: () => void;
}) {
  const [location] = useLocation();
  const { data: user, isLoading } = useAuth();
  const { data: siteSettings } = useSiteSettings();
  const logout = useLogout();
  const { t, language, setLanguage } = useLanguage();
  const BackArrow = language === "ar" ? ArrowRight : ArrowLeft;
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMenu = () => {
    setMobileOpen(false);
    onMenuClose?.();
  };

  useReadyFields();

  const toggleLanguage = () => {
    setLanguage(language === "ar" ? "en" : "ar");
  };

  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-muted/30">
        <div className="w-8 h-8 rounded-full border-2 border-foreground/20 border-t-foreground animate-spin" />
      </div>
    );
  }

  const isEmployee = user?.role === "employee";
  const isAdmin = user?.role === "admin";

  if (!user || (!isAdmin && !isEmployee)) {
    window.location.href = "/auth";
    return null;
  }

  if (isEmployee && !location.startsWith("/admin/pos")) {
    window.location.href = "/admin/pos";
    return null;
  }

  const reportsPageEnabled = siteSettings?.reports_page_enabled !== "false";

  const adminNavItems = [
    { label: language === "ar" ? "سجل النشاط" : "Activity", href: "/admin", icon: LayoutDashboard },
    { label: t.admin.products, href: "/admin/products", icon: Package },
    ...(reportsPageEnabled
      ? [{ label: t.admin.orders, href: "/admin/orders", icon: ShoppingCart }]
      : []),
    { label: language === "ar" ? "الاستبدالات" : "Exchanges", href: "/admin/exchanges", icon: ArrowLeftRight },
    { label: t.admin.users, href: "/admin/users", icon: Users },
    { label: language === "ar" ? "محتوى الصفحات" : "Site Content", href: "/admin/site-content", icon: ImageIcon },
    { label: language === "ar" ? "نقطة البيع" : "POS", href: "/admin/pos", icon: Receipt },
    { label: language === "ar" ? "أكواد الخصم" : "Discount Codes", href: "/admin/discount-codes", icon: TicketPercent },
    { label: language === "ar" ? "الفئات" : "Categories", href: "/admin/categories", icon: FolderTree },
    ...(reportsPageEnabled
      ? [
          { label: language === "ar" ? "تقرير المبيعات" : "Sales Analytics", href: "/admin/analytics", icon: BarChart2 },
          { label: language === "ar" ? "الزوار" : "Visitors", href: "/admin/visitors", icon: Radar },
          { label: language === "ar" ? "قاعدة البيانات" : "Database", href: "/admin/database", icon: Database },
        ]
      : []),
  ];

  const employeeNavItems = [
    { label: language === "ar" ? "نقطة البيع" : "POS", href: "/admin/pos", icon: Receipt },
  ];

  const navItems = isEmployee ? employeeNavItems : adminNavItems;
  const currentNav = navItems.find(n => n.href === location) || navItems.find(n => location.startsWith(n.href) && n.href !== "/admin");
  const initials = (user.fullName || user.email || "A")
    .split(/\s+/)
    .map(s => s[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const SidebarContent = () => (
    <>
      <div className="h-20 flex items-center gap-3 px-6 border-b border-border/60">
        <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-primary to-primary/70 flex items-center justify-center shadow-sm">
          <span className="text-primary-foreground font-display font-bold text-base">L</span>
        </div>
        <div className="min-w-0">
          <h2 className="font-display text-base tracking-widest font-semibold uppercase truncate" data-testid="text-admin-title">{t.admin.admin}</h2>
          {isEmployee && (
            <span className="text-[9px] font-semibold tracking-widest uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
              {language === "ar" ? "موظف" : "Employee"}
            </span>
          )}
        </div>
      </div>
      <nav className="min-h-0 flex-1 py-3 px-3 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const isActive = location === item.href || (item.href !== "/admin" && location.startsWith(item.href));
          return (
            <Link key={item.href} href={item.href}>
              <div
                onClick={closeMenu}
                className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${
                  isActive
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                }`}
                data-testid={`link-admin-nav-${item.href.replace(/\//g, '-')}`}
              >
                {isActive && (
                  <span className="absolute start-0 top-1/2 -translate-y-1/2 w-1 h-6 rounded-full bg-primary" />
                )}
                <item.icon className={`w-[18px] h-[18px] shrink-0 transition-transform ${isActive ? "" : "group-hover:scale-110"}`} />
                <span className="text-sm">{item.label}</span>
              </div>
            </Link>
          );
        })}
      </nav>
      <div className="p-3 border-t border-border/60 space-y-2">
        <div className="flex items-center gap-3 px-3 py-2 rounded-lg bg-muted/40">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-primary/60 flex items-center justify-center text-primary-foreground text-xs font-bold shadow-sm">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold truncate" data-testid="text-admin-username">{user.fullName || user.email}</p>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{isEmployee ? (language === "ar" ? "موظف" : "Employee") : (language === "ar" ? "مدير" : "Admin")}</p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="w-full justify-start gap-2"
          onClick={toggleLanguage}
          data-testid="button-language-toggle-sidebar"
        >
          <Globe className="w-4 h-4" />
          {language === "ar" ? "English" : "العربية"}
        </Button>
        <Link href="/">
          <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground hover:text-foreground" data-testid="link-back-to-store">
            <BackArrow className="w-4 h-4 me-2" /> {t.admin.backToStore}
          </Button>
        </Link>
        <Button
          variant="ghost"
          size="sm"
          className="dark-red-zone w-full justify-start text-destructive hover:text-destructive hover:bg-destructive/10"
          onClick={() => logout.mutate()}
          data-testid="button-admin-logout"
        >
          <LogOut className="w-4 h-4 me-2" /> {t.admin.logout}
        </Button>
      </div>
    </>
  );

  /** The menu over the page, sliding in from its own side of the screen. */
  const drawer = (shown = "") => (
    <>
      <div className={`fixed inset-0 z-40 bg-black/50 animate-in fade-in duration-200 ${shown}`} onClick={closeMenu} data-testid="admin-menu-behind" />
      <aside className={`fixed inset-y-0 start-0 z-50 flex w-72 flex-col bg-card shadow-xl animate-in slide-in-from-left duration-200 rtl:slide-in-from-right ${shown}`} data-testid="admin-menu">
        {SidebarContent()}
      </aside>
    </>
  );

  // Fullscreen mode (used by POS): no sidebar, no top bar — the page owns
  // the entire viewport for a clean, professional in-store checkout look.
  // (dvh: on phones the browser's own bars come and go; the page fits what is really visible.)
  if (fullscreen) {
    return (
      <div className="h-[100dvh] w-full overflow-hidden bg-muted/30 flex flex-col">
        <div className="min-h-0 flex-1 overflow-auto px-3 py-2.5 sm:px-5 sm:py-3.5 xl:px-7">
          {children}
        </div>
        {menuOpen && drawer()}
      </div>
    );
  }

  return (
    // --admin-bar: the height of the bar on top (what sticks under it reads it too).
    <div className="flex min-h-screen flex-col bg-muted/30 [--admin-bar:3.5rem] lg:flex-row">
      {/* The menu stands beside the page on computers; on tablets and phones it slides in, so the page has the whole width. */}
      <aside className="sticky top-0 h-[100dvh] w-64 bg-card border-e border-border/60 hidden lg:flex flex-col shrink-0">
        <SidebarContent />
      </aside>

      {/* Mobile drawer */}
      {(mobileOpen || menuOpen) && drawer("lg:hidden")}

      <main className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <div className="sticky top-0 z-30 flex h-[var(--admin-bar)] shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-card/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden p-2.5 -ms-2.5 rounded-md hover:bg-muted text-muted-foreground"
              onClick={() => setMobileOpen(true)}
              data-testid="button-mobile-menu"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {currentNav && (
              <div className="flex items-center gap-2 min-w-0">
                <currentNav.icon className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="text-sm font-semibold truncate" data-testid="text-current-page">{currentNav.label}</span>
              </div>
            )}
          </div>
          {/* (Closer together on a phone, so they all fit beside the page's name.) */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2 max-sm:[&_button]:px-2.5 max-[379px]:[&_button]:px-2">
            {isAdmin && <AdminUndoButton />}
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={toggleLanguage}
              aria-label={language === "ar" ? "English" : "العربية"}
              title={language === "ar" ? "English" : "العربية"}
              data-testid="button-language-toggle"
            >
              <Globe className="w-4 h-4" />
              <span className="hidden xl:inline">{language === "ar" ? "English" : "العربية"}</span>
            </Button>
            <Link href="/">
              <Button variant="outline" size="sm" className="gap-2" aria-label={language === "ar" ? "الموقع" : "Website"} title={language === "ar" ? "الموقع" : "Website"} data-testid="link-goto-website">
                <ExternalLink className="w-4 h-4" />
                <span className="hidden xl:inline">{language === "ar" ? "الموقع" : "Website"}</span>
              </Button>
            </Link>
            <Button
              variant="ghost"
              size="sm"
              className="dark-red-zone gap-2 text-destructive hover:text-destructive hover:bg-destructive/10"
              onClick={() => logout.mutate()}
              aria-label={t.admin.logout}
              title={t.admin.logout}
              data-testid="button-admin-signout-top"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden xl:inline">{t.admin.logout}</span>
            </Button>
          </div>
        </div>

        {/* (Clipped, not a scroll box of its own: what a page keeps in sight while it scrolls needs that.) */}
        <div className="flex-1 overflow-x-clip p-4 sm:p-6 xl:p-8" data-room="">
          {children}
        </div>
      </main>
      {/* R2 uploads keep going on every admin page; this shows them and resumes any left from a closed page. */}
      {isAdmin && <R2UploadStatusPill />}
      {/* (The till's own page has its keyboard, with room for it in each of its windows.) */}
      {!location.startsWith("/admin/pos") && <TillKeyboard ar={language === "ar"} />}
    </div>
  );
}
