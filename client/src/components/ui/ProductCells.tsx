import type { Product } from "@shared/schema";
import { CellsInSight } from "@/components/InSight";
import { ProductCard } from "@/components/ui/ProductCard";
import { pName } from "@/i18n";
import { useReturnState } from "@/lib/navigationMemory";

/**
 * The cards of a list of products, inside its grid. Those near the screen are drawn, and stay as the customer left them; the
 * others are a link of the same size until she comes near them. When she comes back from a product, the cards she had
 * gone through are there again, so she is where she was.
 */
export function ProductCells({ products, eager = 0 }: {
  products: Product[];
  /** So many from the beginning have their photo at once. */
  eager?: number;
}) {
  const drawn = useReturnState<(string | number)[]>("list:drawn", []);
  return (
    <CellsInSight
      rows={products}
      keyOf={(product) => product.id}
      guess={380}
      first={12}
      keep
      memory={drawn as any}
      empty={(product, style) => <a href={`/product/${product.id}`} className="block" style={style}><span className="sr-only">{pName(product)}</span></a>}
    >
      {(product, index) => <ProductCard product={product} priority={index < eager} />}
    </CellsInSight>
  );
}
