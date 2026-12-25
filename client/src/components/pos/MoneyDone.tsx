import { useEffect, useRef, useState } from "react";
import { Check, Printer } from "lucide-react";

/**
 * After a sale, an exchange or a return: what to hand back to the customer (or to take from her), large.
 * It closes by itself: nobody has to close it, it stops nothing behind it, and the next scan or press puts
 * it away.
 */
export type Done = {
  /** A new one starts its time again. */
  id: number;
  title: string;
  /** The invoice's number. */
  number?: string;
  /** Cash to hand to the customer, what goes back to her card, and what an exchange leaves her to pay. */
  change?: number;
  cardBack?: number;
  take?: number;
  /** A line under it: how it was paid, or that it is saved on this device. */
  note?: string;
  onPrint?: () => void;
  /** What else closes with it (the exchange window). Not when she goes on working in the page behind. */
  after?: () => void;
};

/** Large figures leave out ".00". */
const plain = (n: number) => `₪${Math.round(n * 100) % 100 === 0 ? Math.round(n) : n.toFixed(2)}`;
const Num = ({ children }: { children: string }) => <span className="ltr-num">{children}</span>;

const LOOK = {
  change: { box: "bg-green-50 dark:bg-green-950/40", label: "text-green-800 dark:text-green-300", sum: "text-green-700 dark:text-green-400" },
  card: { box: "bg-sky-50 dark:bg-sky-950/40", label: "text-sky-800 dark:text-sky-300", sum: "text-sky-700 dark:text-sky-400" },
  take: { box: "bg-red-50 dark:bg-red-950/40", label: "text-red-800 dark:text-red-300", sum: "text-red-700 dark:text-red-400" },
};

export function MoneyDone({ done, ar, onClose }: { done: Done; ar: boolean; onClose: () => void }) {
  const t = (a: string, e: string) => (ar ? a : e);
  const change = done.change ?? 0, cardBack = done.cardBack ?? 0, take = done.take ?? 0;
  const sum = take > 0 ? { ...LOOK.take, text: t("المطلوب من العميل", "To take from her"), amount: take }
    : change > 0 ? { ...LOOK.change, text: t("يُعاد للعميل", "Give back"), amount: change }
    : cardBack > 0 ? { ...LOOK.card, text: t("يُعاد إلى البطاقة", "Back to the card"), amount: cardBack }
    : null;
  // Long enough to count the change out; the invoice panel goes on showing it afterwards.
  const time = sum ? 9000 : done.note ? 4000 : 2500;
  const [left, setLeft] = useState(time);
  const card = useRef<HTMLDivElement>(null);
  const close = (withRest: boolean) => {
    onClose();
    if (withRest) done.after?.();
  };
  const closing = useRef(close);
  closing.current = close;

  useEffect(() => {
    let last = performance.now();
    const clock = setInterval(() => {
      const now = performance.now();
      // A print window stops the page for as long as it is open: that is not time she had to read this.
      const passed = Math.min(250, now - last);
      last = now;
      setLeft((v) => v - passed);
    }, 100);
    const away = (e: PointerEvent) => { if (!card.current?.contains(e.target as Node)) closing.current(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || (e.key !== "Enter" && e.key !== "Escape")) return;
      if (e.key === "Escape") e.stopImmediatePropagation();
      closing.current(true);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      clearInterval(clock);
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
  useEffect(() => { if (left <= 0) closing.current(true); }, [left]);

  return (
    <div className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-black/25 p-4">
      <div
        ref={card}
        role="status"
        dir={ar ? "rtl" : "ltr"}
        className="pointer-events-auto w-full max-w-sm overflow-hidden rounded-3xl bg-background shadow-[0_24px_80px_rgba(0,0,0,0.35)] ring-1 ring-border"
        data-testid="money-done"
      >
        <div className="flex items-center gap-3 px-5 pt-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-600 text-white"><Check className="h-6 w-6" strokeWidth={3} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold leading-tight">{done.title}</p>
            {done.number && <p className="text-sm font-medium text-muted-foreground"><Num>{done.number}</Num></p>}
          </div>
        </div>
        {sum && (
          <div className={`mx-5 mt-4 rounded-2xl px-4 pb-4 pt-3.5 text-center ${sum.box}`}>
            <p className={`text-[15px] font-bold ${sum.label}`}>{sum.text}</p>
            <p className={`-mb-4 mt-0.5 text-6xl font-extrabold leading-none tracking-tight ${sum.sum}`} data-testid="done-change"><Num>{plain(sum.amount)}</Num></p>
            {change > 0 && cardBack > 0 && <p className="mt-3 border-t border-green-200 pt-2.5 text-sm font-bold text-sky-800 dark:border-green-900 dark:text-sky-300">{t("وإلى البطاقة", "And to the card")} <Num>{plain(cardBack)}</Num></p>}
          </div>
        )}
        {done.note && <p className="px-5 pt-3 text-sm leading-relaxed text-muted-foreground" data-testid="done-note">{done.note}</p>}
        <div className="flex gap-2 px-5 pb-4 pt-4">
          {done.onPrint && <button type="button" onClick={() => { done.onPrint?.(); }} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl border border-border px-3 text-sm font-bold transition-colors hover:bg-muted" data-testid="button-done-print"><Printer className="h-4 w-4" />{t("طباعة", "Print")}</button>}
          <button type="button" onClick={() => close(true)} className="flex h-11 flex-1 items-center justify-center rounded-2xl bg-foreground px-3 text-sm font-bold text-background transition-colors hover:bg-foreground/90" data-testid="button-done-close">{t("تم", "Done")}</button>
        </div>
        <span className="block h-1 w-full bg-muted" aria-hidden="true">
          <span className="block h-full origin-right bg-green-600 transition-transform duration-100 ease-linear" style={{ transform: `scaleX(${Math.max(0, left / time)})` }} />
        </span>
      </div>
    </div>
  );
}
