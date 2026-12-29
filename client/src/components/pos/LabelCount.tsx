import { useState } from "react";
import { Minus, Plus } from "lucide-react";

/** How many labels are printed. It can be emptied while a number is typed. */
export function LabelCount({ count, onChange, ar, testId }: { count: number; onChange: (count: number) => void; ar: boolean; testId: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const step = (by: number) => {
    setTyped(null);
    onChange(Math.min(999, Math.max(0, count + by)));
  };
  const button = "flex w-10 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-foreground active:text-background disabled:opacity-25";
  return (
    <div className="flex h-10 w-32 shrink-0 items-stretch overflow-hidden rounded-lg border border-border bg-background focus-within:border-foreground" dir="ltr">
      <button type="button" tabIndex={-1} disabled={!count} onClick={() => step(-1)} aria-label={ar ? "إنقاص العدد" : "One less"} className={button} data-testid={`${testId}-less`}><Minus className="h-4 w-4" /></button>
      <input
        type="text"
        inputMode="numeric"
        value={typed ?? String(count)}
        placeholder="0"
        aria-label={ar ? "عدد الملصقات" : "Number of labels"}
        onBlur={() => setTyped(null)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onChange={(e) => {
          const figures = e.target.value.replace(/[٠-٩]/g, (figure) => String(figure.charCodeAt(0) - 0x660)).replace(/\D/g, "").slice(0, 3);
          setTyped(figures);
          onChange(Number(figures) || 0);
        }}
        className="w-0 min-w-0 flex-1 bg-transparent text-center text-base font-bold tabular-nums outline-none placeholder:text-muted-foreground/40"
        data-testid={testId}
      />
      <button type="button" tabIndex={-1} onClick={() => step(1)} aria-label={ar ? "زيادة العدد" : "One more"} className={button} data-testid={`${testId}-more`}><Plus className="h-4 w-4" /></button>
    </div>
  );
}
