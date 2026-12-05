import { formulaPriceIls, parseCostUsd, suggestedPriceIls } from "@shared/pricing";

/**
 * Shown under a cost field: the selling price the shop's formula gives for that cost,
 * rounded up to the next ₪10 (the formula is in shared/pricing.ts). Pressing it fills the price.
 */
export function SuggestedPrice({
  costUsd,
  onApply,
  ar = false,
  testId,
}: {
  costUsd: string | number | null | undefined;
  onApply: (price: string) => void;
  ar?: boolean;
  testId?: string;
}) {
  const cost = parseCostUsd(costUsd);
  if (cost === null) return null;
  const suggested = suggestedPriceIls(cost);
  const formula = formulaPriceIls(cost);
  return (
    <button
      type="button"
      onClick={() => onApply(String(suggested))}
      className="block text-start text-xs text-muted-foreground hover:text-primary cursor-pointer transition-colors"
      data-testid={testId}
    >
      {ar ? "المقترح:" : "Suggested:"}{" "}
      <span className="font-semibold text-primary" dir="ltr">₪{suggested}</span>
      {formula !== suggested && (
        <span>
          {" "}
          ({ar ? "المعادلة" : "formula"} <span dir="ltr">₪{formula}</span>)
        </span>
      )}
      {" — "}
      <span className="underline">{ar ? "تطبيق" : "Apply"}</span>
    </button>
  );
}
