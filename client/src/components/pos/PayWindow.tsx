import { useEffect, useRef, useState } from "react";
import { Banknote, Check, CreditCard, Delete, Loader2, Printer, Split, X } from "lucide-react";
import { posMethod } from "@shared/posMath";
import { normalizeArabicDigits } from "@/lib/digits";
import { agorot, inNotesAndCoins, isNote, roundSums, typeAmount } from "@/lib/tillMoney";

/**
 * Money at the till, for a sale, an exchange and a return.
 *
 * `PayWindow` takes it: how much is due, and what the customer hands over. The usual notes finish the sale
 * in one press with the change written on them; any other amount is typed on its own keypad (or a
 * keyboard). Nothing typed means the exact amount.
 * `MoneyDone` says what to hand back, large, and closes by itself: nobody has to close it, it stops nothing
 * behind it, and the next scan or press puts it away.
 */

export type PayMethod = "cash" | "card" | "split";
/** `cash` of a cash payment is what the customer handed over; of a split one, its cash part. */
export type Payment = { method: PayMethod; cash: number; card: number; change: number };

const METHODS = {
  cash: { icon: Banknote, ar: "نقدي", en: "Cash" },
  card: { icon: CreditCard, ar: "بطاقة", en: "Card" },
  split: { icon: Split, ar: "مختلط", en: "Both" },
} as const;

const money = (n: number) => `₪${n.toFixed(2)}`;
/** Large figures leave out ".00". */
const plain = (n: number) => `₪${agorot(n) % 100 === 0 ? Math.round(n) : n.toFixed(2)}`;
const Num = ({ children }: { children: string }) => <span className="ltr-num">{children}</span>;

export function PayWindow({ due, title, methods = ["cash", "card", "split"], start, busy, ar, onPay, onClose }: {
  due: number;
  title: string;
  methods?: PayMethod[];
  start: PayMethod;
  /** The payment is being saved. */
  busy: boolean;
  ar: boolean;
  onPay: (payment: Payment) => void;
  onClose: () => void;
}) {
  const t = (a: string, e: string) => (ar ? a : e);
  const [method, setMethod] = useState<PayMethod>(start);
  const [typed, setTyped] = useState("");
  // Of a split payment, the part being typed: the other one is what is left.
  const [part, setPart] = useState<"cash" | "card">("cash");
  const box = useRef<HTMLDivElement>(null);

  const amount = parseFloat(typed) || 0;
  const given = typed ? amount : due;
  const rest = (agorot(due) - agorot(amount)) / 100;
  const change = Math.max(0, agorot(given) - agorot(due)) / 100;
  const short = method === "cash" && !!typed && rest > 0;
  // The largest note is 200, so nobody is owed this much: a zero too many.
  const slip = method === "cash" && change >= 500;
  const ready = method === "card" || (method === "cash" ? !short && !slip : amount > 0 && rest > 0);

  const pay = (handed = given) => {
    if (busy) return;
    if (method === "cash") {
      if (handed !== given || ready) onPay({ method, cash: handed, card: 0, change: (agorot(handed) - agorot(due)) / 100 });
    } else if (method === "card") {
      onPay({ method, cash: 0, card: due, change: 0 });
    } else if (ready) {
      onPay({ method, cash: part === "cash" ? amount : rest, card: part === "card" ? amount : rest, change: 0 });
    }
  };
  const choose = (next: PayMethod) => {
    setMethod(next);
    setTyped("");
    setPart("cash");
  };

  // The keyboard types here. A scanner's keys come a few ms apart and end with Enter: a code is no amount.
  const now = useRef({ typed, busy, pay, onClose });
  now.current = { typed, busy, pay, onClose };
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    box.current?.focus();
    let last = 0, before = "", scan = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key === "Tab") return;
      const quick = !e.repeat && e.timeStamp - last < 45;
      last = e.timeStamp;
      if (!quick) {
        scan = false;
        before = now.current.typed;
      }
      const key = e.key === "Backspace" ? "back" : e.key === "," ? "." : normalizeArabicDigits(e.key);
      const pressing = document.activeElement;
      // Enter on a button that was reached with Tab presses that button.
      if ((key === "Enter" || key === " ") && !quick && pressing instanceof HTMLButtonElement && box.current?.contains(pressing) && pressing.matches(":focus-visible")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (now.current.busy) return;
      if (key === "Escape") now.current.onClose();
      else if (key === "Enter") {
        if (!scan) now.current.pay();
      } else if (quick && key.length === 1) {
        scan = true;
        setTyped(before);
      } else if (key === "Delete") setTyped("");
      else if (key === "back" || /^[0-9.]$/.test(key)) setTyped((v) => typeAmount(v, key));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];
  const partBox = (which: "cash" | "card") => {
    const on = part === which, Icon = METHODS[which].icon;
    const value = on ? (typed ? `₪${typed}` : "₪0") : money(Math.max(0, rest));
    return (
      <button
        type="button"
        disabled={busy}
        aria-pressed={on}
        onClick={() => { if (!on) { setPart(which); setTyped(""); } }}
        className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-2xl border-2 px-2 py-3 transition-colors ${on ? "border-foreground bg-background" : "border-transparent bg-muted/60 text-muted-foreground"}`}
        data-testid={`pay-part-${which}`}
      >
        <span className="flex items-center gap-1.5 text-sm font-semibold"><Icon className="h-4 w-4" />{t(METHODS[which].ar, METHODS[which].en)}</span>
        <span className={`text-2xl font-extrabold ${on && !typed ? "opacity-35" : ""}`}><Num>{value}</Num></span>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 md:items-center md:p-4" onClick={() => { if (!busy) onClose(); }} data-testid="pay-backdrop">
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        dir={ar ? "rtl" : "ltr"}
        className="flex max-h-[97dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-background shadow-2xl outline-none md:max-w-3xl md:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="pay-window"
      >
        <div className="flex shrink-0 items-start gap-3 px-4 pt-4 md:px-6 md:pt-5">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-muted-foreground">{title}</p>
            <p className="text-[2.6rem] font-extrabold leading-tight tracking-tight md:text-5xl max-md:[@media(max-height:640px)]:text-3xl" data-testid="pay-due"><Num>{money(due)}</Num></p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="-me-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label={t("إغلاق", "Close")} data-testid="button-pay-close">
            <X className="h-6 w-6" />
          </button>
        </div>

        {methods.length > 1 && (
          <div className="mx-4 mt-2.5 flex shrink-0 gap-1 rounded-2xl bg-muted p-1 md:mx-6 md:mt-3">
            {methods.map((m) => {
              const { icon: Icon, ar: a, en } = METHODS[m];
              return (
                <button
                  key={m}
                  type="button"
                  disabled={busy}
                  aria-pressed={method === m}
                  onClick={() => choose(m)}
                  className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-[15px] font-bold transition-colors ${method === m ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                  data-testid={`pay-method-${m}`}
                >
                  <Icon className="h-5 w-5" />
                  {t(a, en)}
                </button>
              );
            })}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3.5 md:px-6 md:pb-6 md:pt-4">
          <div className={`flex flex-col gap-3 max-md:[@media(max-height:640px)]:gap-2 ${method === "card" ? "" : "md:grid md:grid-cols-[minmax(0,1fr)_18.5rem] md:grid-rows-[auto_1fr_auto] md:gap-x-6 md:gap-y-4"}`}>
            {method === "card" ? (
              <div className="flex flex-col items-center gap-3 py-6 text-center md:py-9">
                <span className="flex h-20 w-20 items-center justify-center rounded-full bg-muted"><CreditCard className="h-9 w-9" strokeWidth={1.6} /></span>
                <p className="text-lg font-bold">{t("مرّر البطاقة على الماكينة", "Take the card on the machine")}</p>
                <p className="text-sm text-muted-foreground">{t("لما الماكينة تقبلها، اكبس «تم الدفع»", "When the machine accepts it, press “Paid”")}</p>
              </div>
            ) : method === "split" ? (
              <div className="flex gap-2.5">{partBox("cash")}{partBox("card")}</div>
            ) : (
              <div className="rounded-2xl bg-muted/50 px-4 py-2.5 md:py-3 max-md:[@media(max-height:640px)]:py-1">
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold text-muted-foreground">{t("المستلم", "Received")}</span>
                  <span className={`text-xl font-bold md:text-2xl ${typed ? "" : "opacity-35"}`} data-testid="pay-received"><Num>{typed ? `₪${typed}` : money(due)}</Num></span>
                </p>
                <p className="mt-1.5 flex items-baseline justify-between gap-3 border-t border-border pt-1.5">
                  <span className={`text-sm font-semibold ${short ? "text-red-600" : "text-muted-foreground"}`}>{short ? t("ناقص", "Short by") : t("الباقي للزبونة", "Change")}</span>
                  <span className={`text-2xl font-extrabold md:text-3xl ${short ? "text-red-600" : change > 0 ? "text-green-700 dark:text-green-400" : "opacity-35"}`} data-testid="pay-change"><Num>{money(short ? rest : change)}</Num></span>
                </p>
              </div>
            )}

            {method === "cash" && (
              <div className="flex gap-2 md:items-start md:gap-2.5" data-testid="pay-sums">
                {short && methods.includes("split") ? (
                  <button type="button" disabled={busy} onClick={() => { setMethod("split"); setPart("cash"); }} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border text-[15px] font-bold transition-colors hover:border-foreground/50 hover:bg-muted" data-testid="button-pay-rest-by-card">
                    <CreditCard className="h-5 w-5" />
                    {t("كمّل", "Put")} <Num>{plain(rest)}</Num> {t("بالبطاقة", "on the card")}
                  </button>
                ) : (
                  roundSums(due).map((sum) => (
                    <button
                      key={sum}
                      type="button"
                      disabled={busy}
                      onClick={() => pay(sum)}
                      className="flex h-[3.75rem] min-w-0 flex-1 flex-col items-center justify-center rounded-2xl border-2 border-border leading-none transition-colors hover:border-foreground/50 hover:bg-muted active:scale-[0.98] disabled:opacity-50 md:h-[4.25rem] max-md:[@media(max-height:640px)]:h-12"
                      data-testid={`button-pay-sum-${sum}`}
                    >
                      <span className="text-xl font-extrabold md:text-2xl"><Num>{plain(sum)}</Num></span>
                      <span className="mt-1.5 text-xs font-semibold text-green-700 dark:text-green-400 max-md:[@media(max-height:640px)]:mt-1">{t("الباقي", "Change")} <Num>{plain((agorot(sum) - agorot(due)) / 100)}</Num></span>
                    </button>
                  ))
                )}
              </div>
            )}

            {method !== "card" && (
              <div className="grid grid-cols-3 gap-2 md:col-start-2 md:row-span-3 md:row-start-1 md:gap-2.5" dir="ltr" data-testid="pay-keys">
                {keys.map((key) => (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => setTyped((v) => typeAmount(v, key))}
                    className="flex h-[3.25rem] items-center justify-center rounded-2xl bg-muted/70 text-2xl font-bold transition-colors hover:bg-muted active:bg-foreground active:text-background md:h-16 max-md:[@media(max-height:640px)]:h-10"
                    aria-label={key === "back" ? t("امسح", "Delete") : undefined}
                    data-testid={`pay-key-${key === "." ? "point" : key}`}
                  >
                    {key === "back" ? <Delete className="h-6 w-6" /> : key}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => pay()}
              disabled={!ready || busy}
              className={`flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-foreground px-4 text-lg font-bold text-background transition-colors hover:bg-foreground/90 active:scale-[0.99] disabled:opacity-40 md:h-16 max-md:[@media(max-height:640px)]:h-12 ${method === "card" ? "" : "md:row-start-3"}`}
              data-testid="button-pay-confirm"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-6 w-6" />}
              {method === "card" ? t("تم الدفع", "Paid")
                : slip ? t("راجع المبلغ", "Check the amount")
                : method === "split" ? t("تأكيد", "Confirm")
                : change > 0 ? <span>{t("تأكيد · الباقي", "Confirm · change")} <Num>{plain(change)}</Num></span>
                : short ? <span>{t("ناقص", "Short by")} <Num>{plain(rest)}</Num></span>
                : <span>{t("دفعت بالزبط", "Paid exactly")} <Num>{plain(due)}</Num></span>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** How money goes back on an invoice that was paid by card, or partly: the way it was paid, or in cash. */
export function BackBy({ order, cash, ar, onChange }: { order: any; cash: boolean; ar: boolean; onChange: (cash: boolean) => void }) {
  const method = posMethod(order);
  if (method === "cash") return null;
  const t = (a: string, e: string) => (ar ? a : e);
  const ways = [
    { cash: false, icon: CreditCard, label: method === "card" ? t("عالبطاقة", "To the card") : t("متل ما دفعت", "As she paid") },
    { cash: true, icon: Banknote, label: method === "card" ? t("نقدي", "In cash") : t("كلها نقدي", "All in cash") },
  ];
  return (
    <div className="mt-3 flex items-center gap-3">
      <span className="shrink-0 text-[13px] font-semibold text-muted-foreground">{t("بترجع", "Goes back")}</span>
      <div className="flex min-w-0 flex-1 gap-1 rounded-xl bg-muted p-1">
        {ways.map(({ cash: way, icon: Icon, label }) => (
          <button
            key={String(way)}
            type="button"
            aria-pressed={cash === way}
            onClick={() => onChange(way)}
            className={`flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-bold transition-colors ${cash === way ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            data-testid={`back-by-${way ? "cash" : "paid"}`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export type Done = {
  /** A new one starts its time again. */
  id: number;
  title: string;
  /** The invoice's number. */
  number?: string;
  /** Cash to hand to the customer, and what goes back to her card. */
  change?: number;
  cardBack?: number;
  /** A line under it: how it was paid, or that it is saved on this device. */
  note?: string;
  onPrint?: () => void;
  more?: { label: string; onClick: () => void };
  /** What else closes with it (the exchange window). Not when she goes on working in the page behind. */
  after?: () => void;
};

const NOTE_COLOR: Record<number, string> = { 200: "bg-sky-600", 100: "bg-orange-500", 50: "bg-emerald-600", 20: "bg-red-600" };

/** The change in notes and coins, so it is counted out at a glance. */
function Notes({ sum }: { sum: number }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5" dir="ltr" data-testid="done-notes">
      {inNotesAndCoins(sum).map(({ value, count }) => (
        <span key={value} className="inline-flex items-center gap-1">
          {count > 1 && <span className="text-sm font-bold text-green-800 dark:text-green-300">{count}×</span>}
          <span className={isNote(value)
            ? `flex h-7 min-w-[3.1rem] items-center justify-center rounded-md px-1.5 text-sm font-bold text-white ${NOTE_COLOR[value]}`
            : "flex h-8 min-w-8 items-center justify-center rounded-full border-2 border-zinc-400 bg-zinc-100 px-1 text-xs font-bold text-zinc-800"}>{value}</span>
        </span>
      ))}
    </div>
  );
}

export function MoneyDone({ done, ar, onClose }: { done: Done; ar: boolean; onClose: () => void }) {
  const t = (a: string, e: string) => (ar ? a : e);
  const change = done.change ?? 0, cardBack = done.cardBack ?? 0;
  // Long enough to count the change out; the invoice panel goes on showing it afterwards.
  const time = change > 0 || cardBack > 0 ? 9000 : done.note || done.more ? 4000 : 2500;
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

  const small = "flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl border border-border px-3 text-sm font-bold transition-colors hover:bg-muted";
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
        {(change > 0 || cardBack > 0) && (
          <div className={`mx-5 mt-4 rounded-2xl px-4 pb-4 pt-3.5 text-center ${change > 0 ? "bg-green-50 dark:bg-green-950/40" : "bg-sky-50 dark:bg-sky-950/40"}`}>
            <p className={`text-[15px] font-bold ${change > 0 ? "text-green-800 dark:text-green-300" : "text-sky-800 dark:text-sky-300"}`}>{change > 0 ? t("رجّع للزبونة", "Give back") : t("رجّع عالبطاقة", "Back to the card")}</p>
            <p className={`mt-0.5 text-6xl font-extrabold leading-none tracking-tight ${change > 0 ? "text-green-700 dark:text-green-400" : "text-sky-700 dark:text-sky-400"}`} data-testid="done-change"><Num>{plain(change > 0 ? change : cardBack)}</Num></p>
            {change > 0 ? <Notes sum={change} /> : <p className="mt-2.5 text-sm text-sky-800 dark:text-sky-300">{t("من ماكينة البطاقة", "On the card machine")}</p>}
            {change > 0 && cardBack > 0 && <p className="mt-3 border-t border-green-200 pt-2.5 text-sm font-bold text-sky-800 dark:border-green-900 dark:text-sky-300">{t("وعالبطاقة", "And to the card")} <Num>{plain(cardBack)}</Num></p>}
          </div>
        )}
        {done.note && <p className="px-5 pt-3 text-sm leading-relaxed text-muted-foreground" data-testid="done-note">{done.note}</p>}
        <div className="flex gap-2 px-5 pb-4 pt-4">
          {done.onPrint && <button type="button" onClick={() => { done.onPrint?.(); }} className={small} data-testid="button-done-print"><Printer className="h-4 w-4" />{t("طباعة", "Print")}</button>}
          {done.more && <button type="button" onClick={() => { onClose(); done.more?.onClick(); }} className={small} data-testid="button-done-more">{done.more.label}</button>}
          <button type="button" onClick={() => close(true)} className="flex h-11 flex-1 items-center justify-center rounded-2xl bg-foreground px-3 text-sm font-bold text-background transition-colors hover:bg-foreground/90" data-testid="button-done-close">{t("تم", "Done")}</button>
        </div>
        <span className="block h-1 w-full bg-muted" aria-hidden="true">
          <span className="block h-full origin-right bg-green-600 transition-transform duration-100 ease-linear" style={{ transform: `scaleX(${Math.max(0, left / time)})` }} />
        </span>
      </div>
    </div>
  );
}
