import { SwipeRow } from "@/components/ui/RowBar";
import { useSiteSettings } from "@/hooks/use-site-settings";
import { useState, useMemo, useEffect, useRef, type ElementType } from "react";
import { SlidersHorizontal, ImageIcon } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { ProductCard } from "@/components/ui/ProductCard";
import { PageHero } from "@/components/ui/PageHero";
import { useProductsByCategory } from "@/hooks/use-products";
import { useQuery } from "@tanstack/react-query";
import { useLanguage } from "@/i18n";
import { useSearch, useLocation } from "wouter";
import type { ColorVariant, Subcategory } from "@shared/schema";
import { FilterPanel, type FilterState, type ColorOption } from "@/components/FilterPanel";
import { ListToolbar } from "@/components/ListToolbar";
import { COLOR_FAMILIES, groupColorsByFamily, productMatchesColorFamily, getColorFamily, normalizeArabic } from "@/lib/colorFamilies";
import { useCategories } from "@/hooks/use-categories";
import { useReturnState } from "@/lib/navigationMemory";
import { createProductFilter } from "@/lib/smartSearch";

interface CategoryPageProps {
  title: string;
  subtitle: string;
  categoryIds: number[];
  heroImage: string;
  heroImagePosition?: string;
  heroVideo?: string;
  heroVideoPosition?: string;
  defaultSizes?: string[];
  icon?: ElementType;
}

export default function CategoryPage({ title, subtitle, categoryIds, heroImage, heroImagePosition = "center", heroVideo, heroVideoPosition = "50% 50%", defaultSizes, icon: CategoryIcon }: CategoryPageProps) {
  const { data: products, isLoading } = useProductsByCategory(categoryIds);
  const { data: allSubcategories } = useQuery<Subcategory[]>({ queryKey: ["/api/subcategories"] });
  const { t, language } = useLanguage();
  const searchString = useSearch();
  const [location, navigate] = useLocation();
  const urlSubParam = new URLSearchParams(searchString).get("sub");
  const urlColor = new URLSearchParams(searchString).get("color") || "";
  const urlSize  = new URLSearchParams(searchString).get("size")  || "";
  const normalizedUrlColor = useMemo(() => {
    if (!urlColor) return "";
    const family = getColorFamily(urlColor);
    return family ? family.key : urlColor;
  }, [urlColor]);
  const [activeSubId, setActiveSubId] = useState<number | null>(null);
  const productsRef = useRef<HTMLElement>(null);
  const subButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  // Resolve ?sub= param — supports both numeric ID and slug
  useEffect(() => {
    if (!urlSubParam) { setActiveSubId(null); return; }
    const asNum = Number(urlSubParam);
    if (!isNaN(asNum) && String(asNum) === urlSubParam) {
      setActiveSubId(asNum);
    } else if (allSubcategories) {
      const found = allSubcategories.find(s => s.slug === urlSubParam);
      setActiveSubId(found ? found.id : null);
    }
  }, [urlSubParam, allSubcategories]);

  // Scroll selected subcategory button into view (for the horizontal strip)
  useEffect(() => {
    if (activeSubId !== null) {
      const btn = subButtonRefs.current[activeSubId];
      if (btn) btn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }, [activeSubId]);

  const handleSubClick = (subId: number) => {
    if (activeSubId === subId) {
      navigate(location.split("?")[0], { replace: true });
    } else {
      navigate(`${location.split("?")[0]}?sub=${subId}`, { replace: true });
      setTimeout(() => {
        productsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
    }
  };
  // Search and filters come back as she left them when she returns with Back (navigationMemory).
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

  // Apply color/size deep-links (e.g. from the chatbot) when the URL changes
  // (not when she has just come back: her own filters stay).
  const keepFilters = useRef({ color: filtersRestored, size: filtersRestored, price: filtersRestored });
  useEffect(() => {
    if (keepFilters.current.color) { keepFilters.current.color = false; return; }
    setFilters((prev) => ({ ...prev, colors: normalizedUrlColor ? [normalizedUrlColor] : [] }));
  }, [normalizedUrlColor]);
  useEffect(() => {
    if (keepFilters.current.size) { keepFilters.current.size = false; return; }
    setFilters((prev) => ({ ...prev, sizes: urlSize ? [urlSize] : [] }));
  }, [urlSize]);

  const categoryProducts = useMemo(() => products ?? [], [products]);

  const allColors = useMemo((): ColorOption[] => {
    const seen = new Map<string, { name: string; colorCode: string }>();
    categoryProducts.forEach((p) => {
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
        (p.colors || []).forEach((c: string) => {
          const key = normalizeArabic(c.trim().toLowerCase());
          if (!seen.has(key)) seen.set(key, { name: c.trim(), colorCode: "#d1d5db" });
        });
      }
    });
    return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [categoryProducts]);

  const colorGroups = useMemo(() => groupColorsByFamily(allColors), [allColors]);

  const allSizes = useMemo(() => {
    const set = new Set<string>();
    categoryProducts.forEach((p) => {
      const cv = (p as any).colorVariants as ColorVariant[] | undefined;
      // Only sizes that are in stock: a size nobody can buy is not worth a filter button.
      const add = (sizes: string[] | undefined, inventory: Record<string, number> | undefined) =>
        (sizes?.length ? sizes : Object.keys(inventory || {})).forEach((s: string) => {
          if (!inventory || inventory[s] === undefined || Number(inventory[s]) > 0) set.add(s);
        });
      if (cv && cv.length > 0) cv.forEach((v: any) => add(v.sizes, v.sizeInventory));
      else add(p.sizes as string[], (p as any).sizeInventory);
    });
    return Array.from(set);
  }, [categoryProducts]);

  const allBrands = useMemo(() => {
    const set = new Set<string>();
    categoryProducts.forEach((p) => { if (p.brand) set.add(p.brand); });
    return Array.from(set).sort();
  }, [categoryProducts]);

  const { minPrice, maxPrice } = useMemo(() => {
    if (categoryProducts.length === 0) return { minPrice: 0, maxPrice: 9999 };
    const prices = categoryProducts.map((p) => parseFloat((p.discountPrice ?? p.price).toString()));
    return { minPrice: Math.floor(Math.min(...prices)), maxPrice: Math.ceil(Math.max(...prices)) };
  }, [categoryProducts]);

  useEffect(() => {
    if (keepFilters.current.price) {
      // Back from a product: her price range stays (once the products are here).
      if (products) keepFilters.current.price = false;
      return;
    }
    setFilters((prev) => ({ ...prev, priceRange: [minPrice, maxPrice] }));
  }, [minPrice, maxPrice]);

  // The page's search box uses the shop's smart search (name, description, colour, size,
  // price…); a product whose name contains the text is always kept, as before.
  const { data: allCategories } = useCategories();
  const taxonomy = useMemo(() => ({ categories: allCategories, subcategories: allSubcategories }), [allCategories, allSubcategories]);
  const searchFilter = useMemo(() => createProductFilter(search, categoryProducts, taxonomy), [search, categoryProducts, taxonomy]);

  const filtered = useMemo(() => {
    let result = categoryProducts;
    if (activeSubId !== null) result = result.filter((p: any) => {
      const ids: number[] = Array.isArray(p.subcategoryIds) ? p.subcategoryIds : [];
      return ids.includes(activeSubId) || p.subcategoryId === activeSubId;
    });
    if (searchFilter) result = result.filter(searchFilter);
    if (filters.colors.length > 0) {
      result = result.filter((p) => {
        const cv = (p as any).colorVariants as ColorVariant[] | undefined;
        const cols = cv && cv.length > 0 ? cv.map((v) => v.name) : (p.colors || []);
        const allTags = cv && cv.length > 0 ? cv.flatMap((v) => v.colorTags || []) : [];
        return productMatchesColorFamily(cols, filters.colors, colorGroups, allTags);
      });
    }
    if (filters.sizes.length > 0) {
      result = result.filter((p) => {
        const cv = (p as any).colorVariants as ColorVariant[] | undefined;
        const szs: string[] = cv && cv.length > 0 ? cv.flatMap((v) => v.sizes || []) : (p.sizes || []);
        return szs.some((s) => filters.sizes.includes(s));
      });
    }
    if (filters.brands.length > 0) result = result.filter((p) => filters.brands.includes(p.brand || ""));
    result = result.filter((p) => {
      const price = parseFloat((p.discountPrice ?? p.price).toString());
      return price >= filters.priceRange[0] && price <= filters.priceRange[1];
    });
    if (filters.inStockOnly) result = result.filter((p) => (p.stockQuantity ?? 0) > 0);
    if (filters.newArrivals) result = result.filter((p) => p.isNewArrival);
    if (filters.onSale) result = result.filter((p) => !!p.discountPrice);
    if (filters.sort === "rising") result = [...result].sort((a, b) => parseFloat(a.price.toString()) - parseFloat(b.price.toString()));
    else if (filters.sort === "decreasing") result = [...result].sort((a, b) => parseFloat(b.price.toString()) - parseFloat(a.price.toString()));
    return result;
  }, [categoryProducts, searchFilter, filters, activeSubId]);

  const activeCount =
    (filters.sort ? 1 : 0) +
    filters.sizes.length + filters.colors.length + filters.brands.length +
    (filters.inStockOnly ? 1 : 0) + (filters.newArrivals ? 1 : 0) + (filters.onSale ? 1 : 0) +
    (filters.priceRange[0] > minPrice || filters.priceRange[1] < maxPrice ? 1 : 0);

  const clearAll = () => setFilters({ sort: null, sizes: [], colors: [], brands: [], priceRange: [minPrice, maxPrice], inStockOnly: false, newArrivals: false, onSale: false });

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
    defaultSizes,
    resultCount: filtered.length,
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      {/* Always the banner: with no photo or video it shows the shop's default art. */}
      <PageHero
        image={heroImage}
        imagePosition={heroImagePosition}
        video={heroVideo}
        videoPosition={heroVideoPosition}
        title={title}
        subtitle={subtitle}
        titleTestId="text-category-title"
        subtitleTestId="text-category-subtitle"
      />


      {(() => {
        const subs = (allSubcategories || []).filter(s => categoryIds.some(cid => s.categoryId === cid) && s.isActive);
        if (subs.length === 0) return null;
        const ar = language === "ar";
        return (
          <section className="w-full bg-background border-b border-border/40">
            <div className="px-4 sm:px-6 lg:px-8 pt-4 pb-3 sm:pt-5 sm:pb-4">
              {/* Scroll container: horizontal scroll on mobile, centered wrap on desktop */}
              <div className="relative">
                {/* Edge fade hint – mobile only, accounts for RTL */}
                <div className={`absolute inset-y-0 ${ar ? 'left-0 bg-gradient-to-r' : 'right-0 bg-gradient-to-l'} from-background to-transparent w-10 z-10 pointer-events-none sm:hidden`} />
                <SwipeRow bar="!mt-1.5 sm:hidden"
                  className="flex gap-3 sm:gap-5 md:gap-7 overflow-x-auto sm:overflow-visible sm:flex-wrap sm:justify-center py-2 px-1 scrollbar-hide snap-x snap-mandatory"
                  data-testid="subcategory-circles"
                >
                  {subs.map(sub => (
                    <button
                      key={sub.id}
                      ref={el => { subButtonRefs.current[sub.id] = el; }}
                      type="button"
                      onClick={() => handleSubClick(sub.id)}
                      className="snap-start flex flex-col items-center gap-2 flex-shrink-0 group"
                      data-testid={`subcategory-circle-${sub.id}`}
                    >
                      <div className={`w-[72px] h-[72px] sm:w-[90px] sm:h-[90px] md:w-[104px] md:h-[104px] rounded-full overflow-hidden border-2 transition-all duration-200 ${activeSubId === sub.id ? 'border-primary ring-2 ring-primary/40 ring-offset-2 shadow-md' : 'border-border group-hover:border-primary/50 group-hover:shadow-sm'}`}>
                        {sub.image ? (
                          <img
                            src={sub.image}
                            alt={ar ? (sub.nameAr || sub.name) : sub.name}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110"
                          />
                        ) : (
                          <div className="w-full h-full bg-muted/30 flex items-center justify-center">
                            <ImageIcon className="w-6 h-6 sm:w-7 sm:h-7 text-muted-foreground/30" />
                          </div>
                        )}
                      </div>
                      <span className={`text-[11px] sm:text-xs font-medium text-center leading-tight max-w-[76px] sm:max-w-[94px] transition-colors duration-200 ${activeSubId === sub.id ? 'text-primary font-semibold' : 'text-foreground group-hover:text-primary'}`}>
                        {ar ? (sub.nameAr || sub.name) : sub.name}
                      </span>
                    </button>
                  ))}
                </SwipeRow>
              </div>
            </div>
          </section>
        );
      })()}

      <main ref={productsRef} className="mx-auto w-full max-w-[1640px] flex-1 px-4 sm:px-6 lg:px-8 pt-3 pb-8 sm:pt-4 sm:pb-12">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 mb-3 sm:mb-3">
          <div className="flex items-center gap-3">
            <p className="text-sm flex items-center gap-1.5 lg:hidden" data-testid="text-product-count">
              {CategoryIcon && <CategoryIcon size={14} className="text-muted-foreground" />}
              <span className="font-semibold text-foreground tabular-nums">{filtered.length}</span>
              <span className="text-muted-foreground">{t.shop.itemsCount}</span>
            </p>
            {activeCount > 0 && (
              <button onClick={clearAll} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors" data-testid="button-clear-filters-top">
                {t.shop.clearFilters}
              </button>
            )}
          </div>
          <div className="flex flex-row gap-2 w-full sm:w-auto items-center">
            <input
              type="text"
              placeholder={t.shop.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 sm:h-12 flex-1 sm:flex-none sm:w-52 rounded-2xl border border-border bg-background/80 px-4 text-sm shadow-sm transition-colors placeholder:text-muted-foreground/70 focus:outline-none focus:border-primary"
              data-testid="input-category-search"
            />
            
          </div>
        </div>
        <div className="flex flex-col lg:flex-row lg:gap-8">
          <aside className="hidden w-[280px] shrink-0 lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-6.5rem)] overflow-y-auto pb-4 pe-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <FilterPanel variant="sidebar" {...filterProps} />
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <ListToolbar filters={filters} onChange={setFilters} onOpenFilters={() => setFilterOpen(true)} activeCount={activeCount} count={filtered.length} />

        {filtered.length === 0 && !isLoading ? (
          <div className="text-center py-16 sm:py-24 text-muted-foreground">
            <p data-testid="text-no-products">{t.shop.noProducts}</p>
            <button onClick={clearAll} className="mt-4 text-primary uppercase tracking-widest text-sm font-semibold underline" data-testid="button-clear-filters">
              {t.shop.clearFilters}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 min-[1700px]:grid-cols-5 gap-3 sm:gap-4">
            {filtered.map((product, index) => (
              <ProductCard key={product.id} product={product} priority={index < 4} />
            ))}
          </div>
        )}
          </div>
        </div>
      </main>
      <Footer />

      <FilterPanel {...filterProps} />
    </div>
  );
}
