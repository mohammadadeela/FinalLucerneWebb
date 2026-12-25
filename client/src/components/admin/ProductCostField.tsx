import { useState, type CSSProperties } from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SuggestedPrice } from "@/components/admin/SuggestedPrice";
import { costProblemText, openProductCost, type SavedCost } from "@/lib/productCost";
import { fullCostIls, parseCostUsd } from "@shared/pricing";

/**
 * The cost field of the product form.
 *
 * A new product: an ordinary field, the cost is being typed for the first time.
 * A saved product: the cost is not in the page at all. A lock stands in its place; the
 * admin types the cost password and the server hands over this one product's cost,
 * which can then be read and changed. It locks again when the form is closed.
 */
export function ProductCostField({
  productId,
  value,
  open,
  onChange,
  onOpened,
  onApplyPrice,
  ar,
}: {
  /** null while a new product is being added. */
  productId: number | null;
  /** The cost in dollars, as typed. */
  value: string;
  /** false while a saved product's cost is still locked. */
  open: boolean;
  onChange: (cost: string) => void;
  /**
   * The password was accepted; `cost` is the saved cost ("" when the product has none).
   * The password is handed back because saving a changed cost needs it again.
   */
  onOpened: (cost: string, password: string) => void;
  onApplyPrice: (price: string) => void;
  ar: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<SavedCost | null>(null);

  const unlock = async () => {
    if (!productId || !password || checking) return;
    setChecking(true);
    setError("");
    const answer = await openProductCost(productId, password);
    setChecking(false);
    setPassword("");
    if ("problem" in answer) {
      setError(costProblemText(answer, ar));
      return;
    }
    setSaved(answer.cost);
    setAsking(false);
    onOpened(answer.cost.usd != null ? String(answer.cost.usd) : "", password);
  };

  const label = (
    <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {ar ? "سعر التكلفة ($)" : "Cost ($)"}
    </label>
  );

  if (!open) {
    return (
      <div className="space-y-1.5">
        {label}
        {!asking ? (
          <button
            type="button"
            onClick={() => setAsking(true)}
            title={ar ? "عرض التكلفة" : "Show the cost"}
            aria-label={ar ? "عرض التكلفة" : "Show the cost"}
            className="flex h-9 w-full items-center gap-2 rounded-md border border-input bg-muted/40 px-3 text-sm text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
            data-testid="button-show-cost"
          >
            <Lock className="h-4 w-4 shrink-0" />
            <span className="tracking-[0.3em]" aria-hidden>
              ••••
            </span>
          </button>
        ) : (
          <div className="flex gap-2">
            <Input
              // A plain field drawn as dots, so the browser doesn't offer to save or fill a login password.
              type="text"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault(); // Enter must not save the whole product form
                  unlock();
                } else if (e.key === "Escape") {
                  setAsking(false);
                  setPassword("");
                  setError("");
                }
              }}
              style={{ WebkitTextSecurity: "disc" } as CSSProperties}
              className="h-9 rounded-md"
              placeholder={ar ? "كلمة المرور" : "Password"}
              data-testid="input-cost-password"
            />
            <Button
              type="button"
              size="sm"
              className="h-9 shrink-0 px-3"
              onClick={unlock}
              disabled={!password || checking}
              data-testid="button-unlock-cost"
            >
              {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : ar ? "فتح" : "Open"}
            </Button>
          </div>
        )}
        {error && (
          <p className="text-xs text-destructive" data-testid="text-cost-error">
            {error}
          </p>
        )}
      </div>
    );
  }

  const cost = parseCostUsd(value);
  return (
    <div className="space-y-1.5">
      {label}
      <Input
        type="number"
        step="0.01"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md"
        placeholder={ar ? "اختياري" : "Optional"}
        data-testid="input-cost-price"
      />
      {cost !== null ? (
        <p className="text-xs text-muted-foreground" data-testid="text-full-cost">
          {ar ? "التكلفة الكاملة:" : "Full cost:"}{" "}
          <span className="font-semibold text-foreground" dir="ltr">₪{fullCostIls(cost)}</span>{" "}
          {ar ? "(مع الشحن والعامل)" : "(with shipping and buyer)"}
        </p>
      ) : (
        saved?.estimated && (
          <p className="text-xs text-muted-foreground" data-testid="text-estimated-cost">
            {ar ? "بدون تكلفة محفوظة. التكلفة من سعر البيع:" : "No cost saved. Cost from the selling price:"}{" "}
            <span className="font-semibold text-foreground" dir="ltr">₪{saved.ils}</span>
          </p>
        )
      )}
      <SuggestedPrice costUsd={value} onApply={onApplyPrice} ar={ar} testId="button-apply-suggested-price" />
    </div>
  );
}
