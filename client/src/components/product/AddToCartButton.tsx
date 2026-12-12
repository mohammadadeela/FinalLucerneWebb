import { forwardRef, useEffect, useRef } from "react";
import { ChevronUp, ShoppingBag } from "lucide-react";

/**
 * The product page's buy button, in the four states a shopper can meet:
 *  - pick:        the piece has sizes and none is chosen yet. NOT disabled and not grey: a soft-pink
 *                 call that says what to do. Pressing it takes her to the sizes (see nudgeSizes).
 *  - ready:       solid pink "add to cart". The pink fills the button when a size is chosen.
 *  - soldout / unavailable: still and quiet, but readable.
 * The look is the .buy-cta rules in index.css.
 */
export type BuyState = "pick" | "ready" | "soldout" | "unavailable";

export const AddToCartButton = forwardRef<
  HTMLButtonElement,
  {
    state: BuyState;
    pickLabel: string;
    addLabel: string;
    /** What the quiet states say: sold out, out of stock, or the most she can put in the cart. */
    unavailableLabel: string;
    onPress: () => void;
    /** "main" is the wide button in the product info; "bar" is the slim one in the phone buy bar. */
    variant?: "main" | "bar";
    className?: string;
    testId: string;
  }
>(function AddToCartButton({ state, pickLabel, addLabel, unavailableLabel, onPress, variant = "main", className, testId }, ref) {
  /* The label slides in when the state changes, not when the page first draws. */
  const drawn = useRef(false);
  useEffect(() => {
    drawn.current = true;
  }, []);

  const label = state === "pick" ? pickLabel : state === "ready" ? addLabel : unavailableLabel;

  return (
    <button
      ref={ref}
      type="button"
      onClick={onPress}
      disabled={state === "soldout" || state === "unavailable"}
      data-state={state}
      className={`buy-cta buy-cta-${variant} ${className ?? ""}`}
      data-testid={testId}
    >
      <span key={state} className="buy-cta-label" data-swap={drawn.current ? "true" : "false"}>
        {state === "pick" && variant === "main" && <ChevronUp className="buy-cta-arrow" aria-hidden="true" />}
        {state === "ready" && <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />}
        {label}
      </span>
    </button>
  );
});

/**
 * "Add" was pressed before a size was chosen. Instead of an error message, the sizes are brought
 * into view (only when they are not already) and call for a tap, one after the other.
 */
export function nudgeSizes() {
  const group = document.querySelector<HTMLElement>("[data-size-group]");
  if (!group) return;
  const r = group.getBoundingClientRect();
  const top = 84; //                              under the header
  const bottom = window.innerHeight - 96; //      above the phone buy bar
  if (r.top < top || r.bottom > bottom) {
    group.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  group.classList.remove("size-nudge");
  void group.offsetWidth; // so a second press plays it again
  group.classList.add("size-nudge");
  window.setTimeout(() => group.classList.remove("size-nudge"), 1800);
  try {
    navigator.vibrate?.(14);
  } catch {
    /* not every phone can */
  }
  group.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
}
