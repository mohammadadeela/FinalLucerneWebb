import { useState, type CSSProperties } from "react";
import { Loader2, Lock } from "lucide-react";
import { costProblemText, openProductCost, type SavedCost } from "@/lib/productCost";

/**
 * The small lock on the POS product window, shown to admins only.
 *
 * Pressing it asks for the cost password; the product's full cost in shekels then takes
 * the lock's place (≈ when it is worked back from the selling price because no cost was
 * typed in). Pressing the cost hides it again, and it is gone when the window closes.
 * It lives only in this window: nothing is sent to the customer screen.
 */
export function PosProductCost({ productId, ar }: { productId: number; ar: boolean }) {
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [cost, setCost] = useState<SavedCost | null>(null);

  const cancel = () => {
    setAsking(false);
    setPassword("");
    setError("");
  };

  const unlock = async () => {
    if (!password || checking) return;
    setChecking(true);
    setError("");
    const answer = await openProductCost(productId, password);
    setChecking(false);
    setPassword("");
    if ("problem" in answer) {
      setError(costProblemText(answer, ar));
      return;
    }
    setCost(answer.cost);
    setAsking(false);
  };

  if (cost) {
    return (
      <button
        type="button"
        onClick={() => setCost(null)}
        title={ar ? "إخفاء التكلفة" : "Hide the cost"}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-2 border-border px-3 text-sm font-semibold text-muted-foreground transition-colors hover:border-foreground/40 active:scale-95"
        data-testid="pos-cost-value"
      >
        {ar ? "التكلفة" : "Cost"}
        <span className="ltr-num font-bold text-foreground" dir="ltr">
          {cost.estimated ? "≈ " : ""}₪{cost.ils}
        </span>
      </button>
    );
  }

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        title={ar ? "عرض التكلفة" : "Show the cost"}
        aria-label={ar ? "عرض التكلفة" : "Show the cost"}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-border text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground active:scale-95"
        data-testid="pos-cost-lock"
      >
        <Lock className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <input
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
              e.preventDefault();
              unlock();
            } else if (e.key === "Escape") {
              e.stopPropagation();
              cancel();
            }
          }}
          onBlur={() => {
            if (!password && !checking) cancel();
          }}
          style={{ WebkitTextSecurity: "disc" } as CSSProperties}
          className="h-9 w-24 rounded-xl border-2 border-border bg-background px-2 text-center text-sm outline-none focus:border-foreground/50"
          placeholder={ar ? "كلمة المرور" : "Password"}
          data-testid="pos-cost-password"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()} // keep the field's text when the button is pressed
          onClick={unlock}
          disabled={!password || checking}
          className="flex h-9 items-center justify-center rounded-xl bg-foreground px-3 text-xs font-bold text-background transition-opacity disabled:opacity-40 active:scale-95"
          data-testid="pos-cost-open"
        >
          {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : ar ? "فتح" : "Open"}
        </button>
      </div>
      {error && (
        <p className="text-xs font-medium text-destructive" data-testid="pos-cost-error">
          {error}
        </p>
      )}
    </div>
  );
}
