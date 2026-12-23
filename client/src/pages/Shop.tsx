import { SwipeRow } from "@/components/ui/RowBar";
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { SlidersHorizontal, ShoppingBag } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { ProductCard } from "@/components/ui/ProductCard";
import { useProducts } from "@/hooks/use-products";
import { useCategories } from "@/hooks/use-categories";
import { useLanguage } from "@/i18n";
import { useSearch, useLocation } from "wouter";
import { FilterPanel, type FilterState, type ColorOption } from "@/components/FilterPanel";
import { ListToolbar } from "@/components/ListToolbar";
import type { ColorVariant } from "@shared/schema";
import { COLOR_FAMILIES, groupColorsByFamily, productMatchesColorFamily, getColorFamily, normalizeArabic, type GroupedColor } from "@/lib/colorFamilies";
import { useQuery } from "@tanstack/react-query";
import { useReturnState } from "@/lib/navigationMemory";
import { createProductFilter } from "@/lib/smartSearch";

const PAGE_SIZE = 24;

export default function Shop() {
  const { data: products, isLoading } = useProducts();
  const { data: categories } = useCategories();
  const { t, language } = useLanguage();
  const searchParams = useSearch();
  const [, setLocation] = useLocation();

  const urlColor = new URLSearchParams(searchParams).get("color") || "";
  const urlSize  = new URLSearchParams(searchParams).get("size")  || "";

  const normalizedUrlColor = useMemo(() => {
    if (!urlColor) return "";
    const family = getColorFamily(urlColor);
    return family ? family.key : urlColor;
  }, [urlColor]);

  // Category, search, filters and how many products were showing come back as she left them
  // when she returns with Back (navigationMemory).
  const [selectedCategory, setSelectedCategory] = useReturnState<number | null>("list:category", null);
  const [search, setSearch] = useReturnState("list:search", "");
  const [filterOpen, setFilterOpen] = useState(false);
  const [filters, setFilters, filtersRestored] = useReturnState<FilterState>("list:filters", () => ({
    sort: null,
    sizes: urlSize ? [urlSize] : [],
    colors: normalizedUrlColor ? [normalizedUrlColor] : [],
    brands: [],
    priceRange: [0, 99999],
    inStockOnly: false,
    newArrivals: false,
    onSale: false,
  }));

  const [visibleCount, setVisibleCount, countRestored] = useReturnState("list:count", PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const keep = useRef({ color: filtersRestored, size: filtersRestored, price: filtersRestored, count: countRestored });

  useEffect(() => {
    if (keep.current.color) { keep.current.color = false; return; }
    if (urlColor) setFilters((prev) => ({ ...prev, colors: [urlColor] }));
  }, [urlColor]);

  useEffect(() => {
    if (keep.current.size) { keep.current.size = false; return; }
    if (urlSize) setFilters((prev) => ({ ...prev, sizes: [urlSize] }));
  }, [urlSize]);

  const allColors = useMemo((): ColorOption[] => {
    if (!products) return [];
    const seen = new Map<string, { name: string; colorCode: string }>();
    products.forEach((p) => {
      const cv = (p as any).colorVariants as ColorVariant[] | undefined;
      if (cv && cv.length > 0) {
        cv.forEach((v) => {
          const key = normalizeArabic(v.name.trim().toLowerCase());
          if (!seen.has(key)) seen.set(key, { name: v.name.trim(), colorCode: v.colorCode || "#d1d5db" });
          (v.colorTags || []).forEach((tag) => {
            const family = COLOR_FAMILIES.find((f) => f.key === tag);
            if (family && !seen.has(family.key)) seen.set(family.key, { name: family.nameEn, colorCode: family.hex });
          });
        });
      } else {
        (p.colors || []).forEach((c) => {
          const key = normalizeArabic(c.trim().toLowerCase());
          if (!seen.has(key)) seen.set(key, { name: c.trim(), colorCode: "#d1d5db" });
        });
      }
    });
    return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [products]);

  const colorGroups = useMemo(() => groupColorsByFamily(allColors), [allColors]);

  const allSizes = useMemo(() => {
    if (!products) return [];
    const set = new Set<string>();
    products.forEach((p) => {
      const cv = (p as any).colorVariants as ColorVariant[] | undefined;
      if (cv && cv.length > 0) cv.forEach((v) => (v.sizes || []).forEach((s: string) => set.add(s)));
      else (p.sizes || []).forEach((s) => set.add(s));
    });
    return Array.from(set);
  }, [products]);

  const allBrands = useMemo(() => {
    if (!products) return [];
    const set = new Set<string>();
    products.forEach((p) => { if (p.brand) set.add(p.brand); });
    return Array.from(set).sort();
  }, [products]);

  const { minPrice, maxPrice } = useMemo(() => {
    if (!products || products.length === 0) return { minPrice: 0, maxPrice: 9999 };
    const prices = products.map((p) => parseFloat((p.discountPrice ?? p.price).toString()));
    return { minPrice: Math.floor(Math.min(...prices)), maxPrice: Math.ceil(Math.max(...prices)) };
  }, [products]);

  useEffect(() => {
    if (keep.current.price) {
      // Back from a product: her price range stays (once the products are here).
      if (products) keep.current.price = false;
      return;
    }
    setFilters((prev) => ({ ...prev, priceRange: [minPrice, maxPrice] }));
  }, [minPrice, maxPrice]);

  // The search box uses the shop's smart search (name, description, colour, size, price…);
  // a product whose name contains the text is always kept, as before.
  const { data: allSubcategories } = useQuery<any[]>({ queryKey: ["/api/subcategories"] });
  const taxonomy = useMemo(() => ({ categories, subcategories: allSubcategories }), [categories, allSubcategories]);
  const searchFilter = useMemo(() => createProductFilter(search, products, taxonomy), [search, products, taxonomy]);

  const filteredProducts = useMemo(() => {
    if (!products) return [];
    let result = products.filter((p) => {
      if (selectedCategory && p.categoryId !== selectedCategory) return false;
      if (searchFilter && !searchFilter(p)) return false;
      if (filters.colors.length > 0) {
        const cv = (p as any).colorVariants as ColorVariant[] | undefined;
        const cols = cv && cv.length > 0 ? cv.map((v) => v.name) : (p.colors || []);
        const allTags = cv && cv.length > 0 ? cv.flatMap((v) => v.colorTags || []) : [];
        if (!productMatchesColorFamily(cols, filters.colors, colorGroups, allTags)) return false;
      }
      if (filters.sizes.length > 0) {
        const cv = (p as any).colorVariants as ColorVariant[] | undefined;
        const szs: string[] = cv && cv.length > 0 ? cv.flatMap((v) => v.sizes || []) : (p.sizes || []);
        if (!szs.some((s) => filters.sizes.includes(s))) return false;
      }
      if (filters.brands.length > 0 && !filters.brands.includes(p.brand || "")) return false;
      const price = parseFloat((p.discountPrice ?? p.price).toString());
      if (price < filters.priceRange[0] || price > filters.priceRange[1]) return false;
      if (filters.inStockOnly && (p.stockQuantity ?? 0) <= 0) return false;
      if (filters.newArrivals && !p.isNewArrival) return false;
      if (filters.onSale && !p.discountPrice) return false;
      return true;
    });
    if (filters.sort === "rising") result = [...result].sort((a, b) => parseFloat(a.price.toString()) - parseFloat(b.price.toString()));
    else if (filters.sort === "decreasing") result = [...result].sort((a, b) => parseFloat(b.price.toString()) - parseFloat(a.price.toString()));
    return result;
  }, [products, selectedCategory, searchFilter, filters]);

  useEffect(() => {
    if (keep.current.count) {
      // Back from a product: as many products as she had scrolled through stay shown.
      if (products) keep.current.count = false;
      return;
    }
    setVisibleCount(PAGE_SIZE);
  }, [filteredProducts]);

  const loadMore = useCallback(() => {
    setVisibleCount((prev) => Math.min(prev + PAGE_SIZE, filteredProducts.length));
  }, [filteredProducts.length]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore();
      },
      { rootMargin: "300px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMore]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount]
  );
  const hasMore = visibleCount < filteredProducts.length;

  const activeCount =
    (filters.sort ? 1 : 0) +
    filters.sizes.length + filters.colors.length + filters.brands.length +
    (filters.inStockOnly ? 1 : 0) + (filters.newArrivals ? 1 : 0) + (filters.onSale ? 1 : 0) +
    (filters.priceRange[0] > minPrice || filters.priceRange[1] < maxPrice ? 1 : 0);

  const brandCounts: Record<string, number> = {};
  (products || []).forEach((p: any) => { if (p.brand) brandCounts[p.brand] = (brandCounts[p.brand] || 0) + 1; });
  const filterProps = {
    open: filterOpen,
    onClose: () => setFilterOpen(false),
    availableColors: allColors,
    groupedColors: colorGroups,
    availableSizes: allSizes,
    availableBrands: allBrands,
    minPrice,
    maxPrice,
    filters,
    onChange: setFilters,
    brandCounts,
    resultCount: filteredProducts.length,
  };

  return (
    <div className="min-h-screen flex flex-col pt-navbar">
      <Navbar />
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-10 py-5 sm:py-8">
        <div className="max-w-[1560px] mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4 sm:mb-5">
          <h1 className="font-display text-[2.4rem] font-semibold leading-none sm:text-[3.4rem]" data-testid="text-collection-title">
            {t.shop.collection}
          </h1>
          <div className="mt-1 md:mt-0 w-full md:w-auto flex flex-row gap-2 items-center">
            <input
              type="text"
              placeholder={t.shop.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 sm:h-12 flex-1 sm:flex-none sm:w-64 rounded-2xl border border-border bg-background/80 px-4 text-sm shadow-sm transition-colors placeholder:text-muted-foreground/70 focus:outline-none focus:border-primary"
              data-testid="input-search"
            />
            
          </div>
        </div>

        {/* Category tabs — one scrollable row on every screen size */}
        <div className="mb-4 sm:mb-6 -mx-4 px-4 sm:mx-0 sm:px-0">
          <SwipeRow bar="!mt-1 lg:hidden"
            className="flex gap-2 overflow-x-auto pb-2 snap-x snap-proximity"
            style={{ scrollbarWidth: "none", msOverflowStyle: "none", WebkitOverflowScrolling: "touch" }}
          >
            <button
              onClick={() => setSelectedCategory(null)}
              className={`snap-start flex-shrink-0 inline-flex items-center gap-2 rounded-full ps-1.5 pe-4 h-11 text-sm border transition-colors whitespace-nowrap ${selectedCategory === null ? "border-foreground bg-foreground text-background font-semibold" : "border-border bg-background text-foreground hover:border-foreground"}`}
              data-testid="button-all-products-mobile"
            >
              <span className="w-2" />
              {t.shop.allProducts}
            </button>
            {categories?.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`snap-start flex-shrink-0 inline-flex items-center gap-2 rounded-full ps-1.5 pe-4 h-11 text-sm border transition-colors whitespace-nowrap ${selectedCategory === cat.id ? "border-foreground bg-foreground text-background font-semibold" : "border-border bg-background text-foreground hover:border-foreground"}`}
                data-testid={`button-category-mobile-${cat.id}`}
              >
                {cat.image ? (
                  <img src={cat.image} alt="" loading="lazy" className="h-8 w-8 rounded-full object-cover bg-muted" />
                ) : (
                  <span className="w-2" />
                )}
                {language === "ar" ? (cat.nameAr || cat.name) : cat.name}
              </button>
            ))}
          </SwipeRow>
        </div>

        <div className="flex flex-col lg:flex-row lg:gap-8">
          {/* Desktop sidebar */}
          <aside className="hidden w-[280px] shrink-0 lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-6.5rem)] overflow-y-auto pb-4 pe-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <FilterPanel variant="sidebar" {...filterProps} />
            </div>
          </aside>

          <div className="min-w-0 flex-1">
            <ListToolbar filters={filters} onChange={setFilters} onOpenFilters={() => setFilterOpen(true)} activeCount={activeCount} count={filteredProducts.length} />
            <div className="flex items-center justify-between mb-3 sm:mb-4">
              <p className="text-sm flex items-center gap-1.5 lg:hidden">
                  <>
                    <ShoppingBag size={14} className="text-muted-foreground" />
                    <span className="font-semibold text-foreground tabular-nums">{filteredProducts.length}</span>
                    <span className="text-muted-foreground">{t.shop.itemsCount}</span>
                  </>
              </p>
              {activeCount > 0 && (
                <button
                  onClick={() => {
                    setSearch("");
                    setSelectedCategory(null);
                    setFilters({ sort: null, sizes: [], colors: [], brands: [], priceRange: [minPrice, maxPrice], inStockOnly: false, newArrivals: false, onSale: false });
                    setLocation("/shop", { replace: true });
                  }}
                  className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors"
                  data-testid="button-clear-filters-top"
                >
                  {t.shop.clearFilters}
                </button>
              )}
            </div>

            {filteredProducts.length === 0 && !isLoading ? (
              <div className="text-center py-16 sm:py-24 text-muted-foreground">
                <p data-testid="text-no-products">{t.shop.noProducts}</p>
                <button
                  onClick={() => {
                    setSearch("");
                    setSelectedCategory(null);
                    setFilters({ sort: null, sizes: [], colors: [], brands: [], priceRange: [minPrice, maxPrice], inStockOnly: false, newArrivals: false, onSale: false });
                    setLocation("/shop", { replace: true });
                  }}
                  className="mt-4 text-primary uppercase tracking-widest text-sm font-semibold underline"
                  data-testid="button-clear-filters"
                >
                  {t.shop.clearFilters}
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 min-[1700px]:grid-cols-5 gap-3 sm:gap-4">
                  {visibleProducts.map((product, index) => (
                    <ProductCard key={product.id} product={product} priority={index < 4} />
                  ))}
                </div>

                {hasMore && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 min-[1700px]:grid-cols-5 gap-3 sm:gap-4 mt-4 sm:mt-6">
                    {[...Array(Math.min(4, filteredProducts.length - visibleCount))].map((_, i) => (
                      <div key={i} className="animate-pulse">
                        <div className="bg-muted aspect-[3/4] mb-4"></div>
                        <div className="h-4 bg-muted w-2/3 mb-2"></div>
                        <div className="h-4 bg-muted w-1/4"></div>
                      </div>
                    ))}
                  </div>
                )}

                <div ref={sentinelRef} className="h-1" />
              </>
            )}
          </div>
        </div>
        </div>
      </main>
      <Footer />

      <FilterPanel {...filterProps} />
    </div>
  );
}
