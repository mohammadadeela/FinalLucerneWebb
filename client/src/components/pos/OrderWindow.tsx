import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/i18n";

/* A website order's window, the same one as on the orders page, over the page that is open: at the till the sale stays
   behind it as it was. */

export const bringOrderWindow = () => import("@/pages/admin/Orders");
const OrderWindow = lazy(() => bringOrderWindow().then((page) => ({ default: page.OrderWindow })));

/** `openOrder(id)` shows the order; `orderWindow` is where the page puts its window (null while none is open). */
export function useOrderWindow() {
  const { toast } = useToast();
  const [id, setId] = useState<number | null>(null);
  /** Where the cursor was (at the till, in the barcode's field): it is put back there after the window. */
  const field = useRef<Element | null>(null);
  const openOrder = useCallback(
    async (order: number) => {
      try {
        // Its file comes first: if it can't (no connection), that is said here, and the page with the sale stays open.
        await bringOrderWindow();
        field.current = document.activeElement;
        setId(order);
        return true;
      } catch {
        const ar = useLanguage.getState().language !== "en";
        toast({ title: ar ? "تعذّر فتح الطلب. يرجى المحاولة مرة أخرى." : "The order could not be opened. Try again.", variant: "destructive" });
        return false;
      }
    },
    [toast],
  );
  const close = () => {
    setId(null);
    setTimeout(() => (field.current as HTMLElement | null)?.focus());
  };
  const orderWindow = id && (
    <Suspense fallback={null}>
      <OrderWindow key={id} id={id} onClose={close} />
    </Suspense>
  );
  return { openOrder, orderWindow };
}
