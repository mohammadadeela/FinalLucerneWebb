import { useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, ChevronUp, Plus } from "lucide-react";
import { tx } from "@/i18n";
import { cn } from "@/lib/utils";

export type SizeRow = { size: string; qty: number };

/** Enter goes on to the next field of the list, like in a sheet. What stands over the sizes (the money, on a small screen) comes before them. */
export function toNextCell(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const cells = Array.from(document.querySelectorAll<HTMLElement>("[data-row]")).flatMap((row) => {
    const own = Array.from(row.querySelectorAll<HTMLInputElement>("[data-cell]"));
    if (own.length === 0) return own;
    const top = own[0].getBoundingClientRect().top;
    const over = own.filter((cell) => cell.getBoundingClientRect().bottom <= top);
    return [...over, ...own.filter((cell) => !over.includes(cell))];
  });
  cells[cells.indexOf(e.currentTarget as HTMLInputElement) + 1]?.focus();
}

/** One size and how many there are of it. It can be emptied while a number is typed; the arrows give one more or one less. */
function SizeStep({ size, qty, onChange, testId }: { size: string; qty: number; onChange: (qty: number) => void; testId: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const step = (by: number) => {
    const next = Math.max(0, qty + by);
    onChange(next);
    if (typed !== null) setTyped(String(next));
  };
  const arrow = "flex w-6 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-foreground active:text-background disabled:opacity-25 max-lg:w-9";
  return (
    <div className="min-w-0 lg:w-20">
      <span className="mb-1 block text-center text-[13px] font-bold leading-none">{size}</span>
      <div className={cn("flex h-10 items-stretch overflow-hidden rounded-xl border bg-background transition-colors focus-within:border-foreground max-lg:h-11", qty ? "border-border" : "border-dashed border-border")}>
        <button type="button" tabIndex={-1} disabled={!qty} onClick={() => step(-1)} aria-label={tx(`إنقاص مقاس ${size}`, `One less of ${size}`)} className={arrow} data-testid={`${testId}-${size}-less`}><ChevronDown className="h-4 w-4" /></button>
        <input
          type="text"
          inputMode="numeric"
          data-cell
          value={typed ?? String(qty)}
          placeholder="0"
          aria-label={tx(`كمية مقاس ${size}`, `Quantity of ${size}`)}
          onFocus={(e) => { setTyped(String(qty)); e.currentTarget.select(); }}
          onBlur={() => setTyped(null)}
          onChange={(e) => {
            const figures = e.target.value.replace(/[٠-٩]/g, (figure) => String(figure.charCodeAt(0) - 0x660)).replace(/\D/g, "").slice(0, 4);
            setTyped(figures);
            onChange(Number(figures) || 0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); step(e.key === "ArrowUp" ? 1 : -1); }
            else toNextCell(e);
          }}
          className={cn("w-0 min-w-0 flex-1 bg-transparent text-center text-base font-bold tabular-nums outline-none placeholder:text-muted-foreground/40", !qty && typed === null && "text-muted-foreground/50")}
          data-testid={`${testId}-${size}`}
        />
        <button type="button" tabIndex={-1} onClick={() => step(1)} aria-label={tx(`زيادة مقاس ${size}`, `One more of ${size}`)} className={arrow} data-testid={`${testId}-${size}-more`}><ChevronUp className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

/** Sizes in the order the shop lists them, the others after. */
const inOrder = (rows: SizeRow[], offered: string[]) => {
  const at = (size: string) => (offered.includes(size) ? offered.indexOf(size) : Number(size) ? 100 + Number(size) : 1000);
  return [...rows].sort((a, b) => at(a.size) - at(b.size));
};

/** The sizes of one colour in a row, each with its quantity. The last button chooses which sizes there are. */
export function SizeStrip({ rows, offered, onChange, testId }: { rows: SizeRow[]; offered: string[]; onChange: (rows: SizeRow[]) => void; testId: string }) {
  const [choosing, setChoosing] = useState(false);
  const [custom, setCustom] = useState("");
  const has = (size: string) => rows.some((row) => row.size === size);
  const put = (size: string) => onChange(inOrder([...rows, { size, qty: 1 }], offered));
  const addCustom = () => {
    const size = custom.trim().toUpperCase();
    if (size && !has(size)) put(size);
    setCustom("");
  };
  const all = inOrder([...offered.filter((size) => !has(size)).map((size) => ({ size, qty: 0 })), ...rows], offered).map((row) => row.size);
  return (
    <div className="min-w-0">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] items-end gap-2 lg:flex lg:flex-wrap">
        {rows.map((row, i) => (
          <SizeStep key={row.size} size={row.size} qty={row.qty} testId={testId} onChange={(qty) => onChange(rows.map((other, j) => (j === i ? { ...other, qty } : other)))} />
        ))}
        <button
          type="button"
          onClick={() => setChoosing((v) => !v)}
          aria-expanded={choosing}
          className={cn("flex h-10 items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 text-xs font-semibold transition-colors max-lg:h-11 lg:px-2.5", choosing ? "border-foreground bg-foreground text-background" : "border-foreground/25 text-muted-foreground hover:border-foreground hover:text-foreground")}
          data-testid={`${testId}-choose`}
        >
          {choosing ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {choosing ? tx("تم", "Done") : rows.length ? tx("مقاس", "Size") : tx("إضافة المقاسات", "Add sizes")}
        </button>
      </div>
      {choosing && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-xl bg-muted/60 p-2.5">
          {all.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={has(size)}
              onClick={() => (has(size) ? onChange(rows.filter((row) => row.size !== size)) : put(size))}
              className={cn("h-9 min-w-11 rounded-lg border px-2.5 text-[13px] font-bold transition-colors", has(size) ? "border-foreground bg-foreground text-background" : "border-border bg-background hover:border-foreground")}
              data-testid={`${testId}-has-${size}`}
            >
              {size}
            </button>
          ))}
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }}
            onBlur={addCustom}
            placeholder={tx("مقاس آخر", "Another size")}
            className="h-9 w-24 rounded-lg border border-border bg-background px-2.5 text-[13px] outline-none focus:border-foreground max-lg:text-base"
            data-testid={`${testId}-custom`}
          />
        </div>
      )}
    </div>
  );
}
