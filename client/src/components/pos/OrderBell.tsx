import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import { BellRing, ChevronLeft, X } from "lucide-react";
import type { ArrivedOrder } from "@shared/tillOrders";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/i18n";
import { describePrintFailure } from "@/lib/print-errors";
import { isTillApp } from "@/lib/till";
import { watchTillOrders } from "@/lib/tillOrders";
import { bringOrderWindow, useOrderWindow } from "@/components/pos/OrderWindow";
import chime from "@/assets/new-order.mp3";

/* A website order arrives at the till: it rings, this card says whose it is, and its paper prints (lib/tillOrders.ts).
   The card stands in the corner, clear of the sale going on beside it, and goes by itself. Pressing it opens the order. */

const SECONDS = 30;
const SHOWN = 4;

let ringing = false;
/** Rings once. The player is closed afterwards: left open, it would keep the computer's speaker busy all day. */
async function ring() {
  if (ringing) return;
  ringing = true;
  const player = new AudioContext();
  try {
    const sound = player.createBufferSource();
    sound.buffer = await player.decodeAudioData(await (await fetch(chime)).arrayBuffer());
    sound.connect(player.destination);
    sound.start();
    await new Promise((over) => setTimeout(over, sound.buffer!.duration * 1000 + 200));
  } catch {
    /* a computer with no sound: the card and the paper still say it */
  } finally {
    ringing = false;
    void player.close();
  }
}

const number = (id: number) => `#${String(id).padStart(6, "0")}`;
const Num = ({ children }: { children: string }) => <span className="ltr-num">{children}</span>;
const titleAr = (n: number) => (n === 1 ? "طلب جديد من الموقع" : n === 2 ? "طلبان جديدان من الموقع" : n <= 10 ? `${n} طلبات جديدة من الموقع` : `${n} طلباً جديداً من الموقع`);
const piecesAr = (n: number) => (n === 1 ? "قطعة واحدة" : n === 2 ? "قطعتان" : n <= 10 ? `${n} قطع` : `${n} قطعة`);

/** Mounted once for the whole app; it does something only in the till, once someone has signed in. */
export function OrderBell() {
  const { data: user } = useAuth();
  const { toast } = useToast();
  const { language } = useLanguage();
  const [location] = useLocation();
  const ar = language !== "en";
  const [orders, setOrders] = useState<ArrivedOrder[]>([]);
  const { openOrder, orderWindow } = useOrderWindow();
  // (The till's second window is the customer's screen: nothing of this is hers.)
  const working = isTillApp() && !location.startsWith("/admin/pos-customer") && (user?.role === "admin" || user?.role === "employee");
  // Employees have the till only, not the orders page.
  const opens = user?.role === "admin";

  useEffect(() => {
    if (!working) return;
    // The order's window is brought now, so that it opens at once, also in the middle of a sale.
    void bringOrderWindow().catch(() => {});
    const stop = watchTillOrders({
      arrived: (came) => {
        setOrders((shown) => [...came, ...shown]);
        void ring();
      },
      notPrinted: (id, error) => {
        const inArabic = useLanguage.getState().language !== "en";
        toast({
          title: inArabic ? `تعذّرت طباعة طلب الموقع ${number(id)}` : `Website order ${number(id)} didn't print`,
          description: describePrintFailure(error, inArabic, { invoiceSaved: false }).description,
          variant: "destructive",
        });
      },
    });
    return () => {
      stop();
      setOrders([]);
    };
  }, [working, toast]);

  /** Opens the order right here, over the page that is open, and its line leaves the card. */
  const open = async (id: number) => {
    if (await openOrder(id)) setOrders((shown) => shown.filter((o) => o.id !== id));
  };

  // (The card waits while an order is open, and has its whole time again after it.)
  if (orderWindow) return orderWindow;
  if (!orders.length) return null;
  const only = opens && orders.length === 1 ? orders[0] : null;
  return (
    <motion.div
      initial={{ y: -40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 26 }}
      role="status"
      dir={ar ? "rtl" : "ltr"}
      className="fixed end-4 top-4 z-[95] w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-3xl bg-background text-foreground shadow-[0_24px_80px_rgba(0,0,0,0.35)] ring-1 ring-border"
      onMouseDown={(e) => e.preventDefault()}
      data-testid="order-bell"
    >
      {/* (With one order, pressing anywhere on the card opens it. No press takes the cursor out of the sale's field.) */}
      <div className={`flex items-center gap-3 px-5 pt-5 ${only ? "cursor-pointer" : ""}`} onClick={only ? () => void open(only.id) : undefined}>
        <motion.span
          key={orders[0].id}
          animate={{ rotate: [0, 16, -14, 12, -9, 5, 0] }}
          transition={{ duration: 0.9, repeat: 1, repeatDelay: 0.1 }}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#c2185b] text-white"
        >
          <BellRing className="h-6 w-6" />
        </motion.span>
        <p className="min-w-0 flex-1 text-xl font-bold leading-tight">{ar ? titleAr(orders.length) : orders.length === 1 ? "New website order" : `${orders.length} new website orders`}</p>
        <button type="button" onClick={(e) => { e.stopPropagation(); setOrders([]); }} className="-me-1 self-start rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted" aria-label={ar ? "إغلاق" : "Close"} data-testid="button-close-order-bell"><X className="h-5 w-5" /></button>
      </div>
      <ul className="space-y-1 px-2.5 pb-3 pt-2">
        {orders.slice(0, SHOWN).map((o) => (
          <li key={o.id}>
            <button type="button" disabled={!opens} onClick={() => void open(o.id)} className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-3 text-start transition-colors enabled:hover:bg-muted enabled:active:bg-muted" data-testid={`button-open-order-${o.id}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-semibold">{o.name}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  <Num>{number(o.id)}</Num> · {o.city ?? (ar ? "استلام من المتجر" : "Collects it")} · {ar ? piecesAr(o.pieces) : `${o.pieces} ${o.pieces === 1 ? "piece" : "pieces"}`}
                </span>
              </span>
              <span className="shrink-0 text-2xl font-extrabold tracking-tight"><Num>{`₪${Number(o.total).toFixed(2)}`}</Num></span>
              {opens && <ChevronLeft className="h-5 w-5 shrink-0 text-muted-foreground ltr:rotate-180" />}
            </button>
          </li>
        ))}
        {orders.length > SHOWN && <li className="px-2.5 pt-1 text-sm font-medium text-muted-foreground">{ar ? `و${orders.length - SHOWN} غيرها` : `and ${orders.length - SHOWN} more`}</li>}
      </ul>
      {/* The time it has left. A new order starts it again. */}
      <span className="block h-1 w-full bg-muted" aria-hidden="true">
        <motion.span key={orders[0].id} className="block h-full origin-right bg-[#c2185b]" initial={{ scaleX: 1 }} animate={{ scaleX: 0 }} transition={{ duration: SECONDS, ease: "linear" }} onAnimationComplete={() => setOrders([])} />
      </span>
    </motion.div>
  );
}
