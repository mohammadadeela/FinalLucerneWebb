import { useEffect, useMemo } from "react";
import { Link } from "wouter";
import { PackageSearch } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { ProductCard } from "@/components/ui/ProductCard";
import { useProducts } from "@/hooks/use-products";
import { useLanguage } from "@/i18n";

/* An address with nothing at it (an old link, a mistyped one, a product that was removed): the shop's own
   page, with its menu and its newest pieces, so whoever lands on it goes on shopping. The server answers
   such an address with a real "not found" as well, so Google doesn't list it (shared/sitePaths.ts). */

const WORDS = {
  page: { ar: ["هذه الصفحة غير موجودة", "ربما تغيّر عنوانها. تابعي التسوق من هنا."], en: ["This page isn't here", "It may have moved. Carry on shopping from here."] },
  product: { ar: ["هذا المنتج لم يعد متوفراً", "اختاري من أحدث القطع، أو تصفّحي المتجر كاملاً."], en: ["This product is no longer available", "Pick from the newest pieces, or see the whole shop."] },
  category: { ar: ["هذا القسم غير موجود", "ربما تغيّر عنوانه. تابعي التسوق من هنا."], en: ["This section isn't here", "It may have moved. Carry on shopping from here."] },
} as const;

export function MissingPage({ what = "page" }: { what?: keyof typeof WORDS }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [title, text] = WORDS[what][ar ? "ar" : "en"];
  const { data: products } = useProducts();
  const newest = useMemo(
    () => [...(products ?? [])].filter((p) => (p.stockQuantity ?? 0) > 0).sort((a, b) => b.id - a.id).slice(0, 4),
    [products],
  );

  useEffect(() => {
    const before = document.title;
    document.title = `${title} | ${before.split(" | ").pop()}`;
    return () => { document.title = before; };
  }, [title]);

  return (
    <div className="flex min-h-screen flex-col bg-background pt-navbar">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-14 sm:px-6 sm:pt-20" data-testid={`missing-${what}`}>
        <div className="mx-auto max-w-md text-center">
          <span className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-blush">
            <PackageSearch className="h-9 w-9" strokeWidth={1.4} />
          </span>
          <h1 className="font-display text-3xl font-semibold leading-tight sm:text-4xl" data-testid="text-not-found">{title}</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{text}</p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/shop" className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-8 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-transform hover:scale-[1.02] active:scale-95" data-testid="link-missing-shop">
              {ar ? "تسوقي الآن" : "Shop now"}
            </Link>
            <Link href="/" className="inline-flex h-12 items-center justify-center rounded-full border border-foreground/20 px-7 text-sm font-semibold transition-colors hover:border-foreground/50" data-testid="link-missing-home">
              {ar ? "الصفحة الرئيسية" : "Home page"}
            </Link>
          </div>
        </div>
        {newest.length > 0 && (
          <section className="mt-16 sm:mt-20">
            <h2 className="mb-5 text-center font-display text-2xl font-semibold">{ar ? "وصل حديثاً" : "New in"}</h2>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {newest.map((product) => <ProductCard key={product.id} product={product} />)}
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
