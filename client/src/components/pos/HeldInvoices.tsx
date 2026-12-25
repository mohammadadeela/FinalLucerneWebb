import { X } from "lucide-react";
import { pieceCount } from "@/lib/counted";

/** What an invoice on hold shows of itself. */
export type HeldInvoice = { id: number; photos: string[]; names: string[]; pieces: number; total: number; time: Date };

const plain = (n: number) => `₪${Math.round(n * 100) % 100 === 0 ? Math.round(n) : n.toFixed(2)}`;

/** Its shoes, one print over the other (`held-pile` in index.css: they spread under the pointer). */
const Pile = ({ photos, className }: { photos: string[]; className: string }) => (
  <span className={`held-pile ${className}`} aria-hidden="true">
    {photos.slice(0, 3).map((photo, i) => <img key={i} src={photo} alt="" />)}
  </span>
);

/**
 * The invoices on hold, in the place of the invoice itself: under an empty one, or over the one that is open (then
 * `onClose` puts them away). One press brings an invoice back, and the open one goes on hold in its place.
 */
export function HeldInvoices({ invoices, ar, onOpen, onClose }: { invoices: HeldInvoice[]; ar: boolean; onOpen: (id: number) => void; onClose?: () => void }) {
  return (
    <section aria-label={ar ? "الفواتير المعلّقة" : "Invoices on hold"} data-testid="pos-held">
      <div className="flex h-11 items-center justify-between px-4 pt-1">
        <h2 className="font-sans text-[13px] font-bold">{ar ? "الفواتير المعلّقة" : "On hold"}</h2>
        {onClose && (
          <button type="button" onClick={onClose} aria-label={ar ? "إغلاق" : "Close"} className="-me-2 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" data-testid="button-held-close">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <ul className="space-y-2.5 px-3 pb-4">
        {invoices.map((invoice, i) => (
          <li key={invoice.id} className="animate-in fade-in slide-in-from-top-2 fill-mode-both duration-300" style={{ animationDelay: `${Math.min(i, 6) * 45}ms` }}>
            <button
              type="button"
              onClick={() => onOpen(invoice.id)}
              className="held-invoice flex w-full items-center gap-5 rounded-2xl bg-background p-3 pe-4 text-start"
              data-testid={`button-recall-cart-${invoice.id}`}
            >
              <Pile photos={invoice.photos} className="ms-2.5 h-14 w-14 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold leading-snug">{invoice.names[0]}{invoice.names.length > 1 && <span className="ms-1.5 font-semibold text-muted-foreground"><span className="ltr-num">+{invoice.names.length - 1}</span></span>}</span>
                <span className="mt-1 block text-xs font-medium leading-none text-muted-foreground">
                  {pieceCount(invoice.pieces, ar)} · <span className="ltr-num">{invoice.time.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
                </span>
              </span>
              <span className="shrink-0 text-xl font-extrabold tracking-tight"><span className="ltr-num">{plain(invoice.total)}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The way to them from an invoice that is open: the shoes of the last one, and how many are waiting. */
export function HeldBadge({ invoices, ar, open, onPress }: { invoices: HeldInvoice[]; ar: boolean; open: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      onClick={onPress}
      aria-expanded={open}
      aria-label={ar ? `الفواتير المعلّقة: ${invoices.length}` : `Invoices on hold: ${invoices.length}`}
      className="relative me-1 flex h-8 w-8 shrink-0 items-center justify-center transition-transform active:scale-95"
      data-testid="button-held"
    >
      <img key={invoices[0].id} src={invoices[0].photos[0]} alt="" className="h-8 w-8 animate-in zoom-in-50 rounded-full object-cover ring-2 ring-white/90 duration-300" />
      <span className="absolute -end-1 -top-1 flex h-[1.1rem] min-w-[1.1rem] items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-extrabold leading-none text-black ring-2 ring-black"><span className="ltr-num">{invoices.length}</span></span>
    </button>
  );
}
