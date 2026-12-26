import { pieceCount } from "@/lib/counted";

/** What an invoice on hold shows of itself. */
export type HeldInvoice = { id: number; photos: string[]; names: string[]; pieces: number; total: number; time: Date };

const plain = (n: number) => `₪${Math.round(n * 100) % 100 === 0 ? Math.round(n) : n.toFixed(2)}`;

/**
 * The invoices on hold: a row over the products and the invoice. One press brings an invoice back, and the one that is
 * open goes on hold in its place.
 */
export function HeldInvoices({ invoices, ar, onOpen }: { invoices: HeldInvoice[]; ar: boolean; onOpen: (id: number) => void }) {
  return (
    <section aria-label={ar ? "الفواتير المعلّقة" : "Invoices on hold"} className="mb-3 flex w-fit max-w-full shrink-0 animate-in items-center gap-3 rounded-2xl bg-muted/70 p-2 ps-3.5 fade-in slide-in-from-top-2 duration-200 short:mb-2.5 short:p-1.5 short:ps-3.5" data-testid="pos-held">
      <h2 className="shrink-0 font-sans text-[13px] font-bold leading-[1.35]">
        {ar ? <>الفواتير<br />المعلّقة</> : <>On<br />hold</>}
      </h2>
      <ul
        className="-my-2 flex min-w-0 flex-1 gap-2.5 overflow-x-auto overscroll-x-contain py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onWheel={(e) => { if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += ar ? -e.deltaY : e.deltaY; }}
      >
        {invoices.map((invoice) => (
          <li key={invoice.id} className="w-[15.5rem] shrink-0 animate-in fade-in zoom-in-95 fill-mode-both duration-300 xl:w-[17.5rem]">
            <button
              type="button"
              onClick={() => onOpen(invoice.id)}
              className="held-invoice flex h-[3.75rem] w-full items-center gap-3 rounded-xl bg-background p-1.5 pe-3.5 text-start short:h-[3.25rem]"
              data-testid={`button-recall-cart-${invoice.id}`}
            >
              <span className="held-photos flex h-full shrink-0" aria-hidden="true">
                {invoice.photos.slice(0, 3).map((photo, i) => <img key={i} src={photo} alt="" />)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-1.5 text-[13px] font-bold leading-snug">
                  <span className="truncate">{invoice.names[0]}</span>
                  {invoice.names.length > 1 && <span className="ltr-num shrink-0 text-xs font-semibold text-muted-foreground">+{invoice.names.length - 1}</span>}
                </span>
                <span className="mt-0.5 block truncate text-xs font-medium text-muted-foreground">
                  {pieceCount(invoice.pieces, ar)} · <span className="ltr-num">{invoice.time.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
                </span>
              </span>
              <span className="shrink-0 text-lg font-extrabold tracking-tight"><span className="ltr-num">{plain(invoice.total)}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
