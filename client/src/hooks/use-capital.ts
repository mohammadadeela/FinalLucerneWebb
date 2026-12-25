import { useQuery } from "@tanstack/react-query";

/** What a group of products holds in stock (server/reports.ts). */
export type StockFigures = {
  productCount: number;
  inStockCount: number;
  outOfStockCount: number;
  totalUnits: number;
  avgPrice: number;
  /** At the price they are sold for, and at what they cost the shop. */
  sellingValue: number;
  capital: number;
  expectedProfit: number;
};
export type CapitalRow = StockFigures & { id: number; name: string; nameAr: string; image: string | null };
export type Capital = {
  /** Every product once. */
  total: StockFigures;
  /** Some products are in more than one category or subcategory: the rows add up to more than the total. */
  inTwo: boolean;
  /** Its subcategories, and (with no id) the products that are in none of them. */
  categories: (CapitalRow & { inside: (Omit<CapitalRow, "id"> & { id: number | null })[] })[];
};

/** The capital of every category and of its subcategories. */
export function useCapital(refetchInterval?: number) {
  return useQuery<Capital>({
    queryKey: ["/api/admin/capital"],
    queryFn: async () => {
      const res = await fetch("/api/admin/capital", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load the capital");
      return res.json();
    },
    staleTime: 30_000,
    refetchInterval,
    refetchIntervalInBackground: false,
  });
}

/** How the capital is worked out, in a line under it. */
export const capitalRule = (ar: boolean, inTwo: boolean) =>
  (ar ? "رأس المال هو تكلفة القطع الموجودة في المخزن. ويُحتسب المنتج الذي لا توجد له تكلفة محفوظة بنصف سعره." : "Capital = what the pieces in stock cost. A product with no saved cost counts at half its price.") +
  (inTwo ? (ar ? " والمنتج الموجود في أكثر من فئة أو فئة فرعية يُحتسب في كل واحدة منها، وفي الإجمالي مرة واحدة." : " A product in more than one category or subcategory counts in each of them, and once in the total.") : "");
