import { formulaPriceIls, fullCostIls, parseCostUsd, suggestedPriceIls } from "@shared/pricing";

/**
 * Shown under a cost field: what the piece costs the shop in shekels — the cost in dollars
 * plus the shipping and the buyer, at the shop's dollar rate (the formula is in shared/pricing.ts).
 * Same number the product form shows as "Full cost".
 */
export function FullCostIls({
  costUsd,
  ar = false,
  testId,
}: {
  costUsd: string | number | null | undefined;
  ar?: boolean;
  testId?: string;
}) {
  const cost = parseCostUsd(costUsd);
  if (cost === null) return null;
  return (
    <p className="text-xs text-muted-foreground" dir={ar ? "rtl" : "ltr"} data-testid={testId}>
      {ar ? "التكلفة بالشيكل:" : "Cost in ₪:"}{" "}
      <span className="font-semibold text-foreground" dir="ltr">₪{fullCostIls(cost)}</span>{" "}
      <span>{ar ? "(مع الشحن والعامل)" : "(with shipping and buyer)"}</span>
    </p>
  );
}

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
