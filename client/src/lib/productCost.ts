/** What the server answers once the cost password is accepted (see server/productCost.ts). */
export type SavedCost = {
  /** What one piece was bought for, in dollars; null when no cost was typed in. */
  usd: number | null;
  /** The full cost in shekels: from the saved cost, or worked back from the selling price. */
  ils: number;
  estimated: boolean;
};

export type CostAnswer =
  | { cost: SavedCost }
  | { problem: "wrong" | "wait" | "unset" | "failed" | "offline"; minutes?: number };

/** Asks the server for one product's cost. It answers only an admin who typed the cost password. */
export async function openProductCost(productId: number, password: string): Promise<CostAnswer> {
  try {
    const res = await fetch(`/api/admin/products/${productId}/cost`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ password }),
    });
    const body = await res.json().catch(() => null);
    if (res.ok && body?.data) return { cost: body.data as SavedCost };
    if (res.status === 429) {
      return { problem: "wait", minutes: Math.max(1, Math.ceil((Number(body?.retryInSeconds) || 60) / 60)) };
    }
    if (body?.message === "cost_password_not_set") return { problem: "unset" };
    return { problem: res.status === 403 ? "wrong" : "failed" };
  } catch {
    return { problem: "offline" };
  }
}

export function costProblemText(answer: { problem: string; minutes?: number }, ar: boolean): string {
  if (answer.problem === "wrong") return ar ? "كلمة المرور غير صحيحة" : "Wrong password";
  if (answer.problem === "wait") {
    return ar ? `محاولات كثيرة. جرّب بعد ${answer.minutes} دقيقة` : `Too many tries. Try again in ${answer.minutes} min`;
  }
  if (answer.problem === "unset") {
    return ar
      ? "كلمة مرور التكلفة غير مضبوطة على الخادم: أضف COST_PASSWORD إلى ملف ‎.env ثم أعد تشغيل الموقع"
      : "The cost password isn't set on the server: add COST_PASSWORD to the .env file, then restart the site";
  }
  if (answer.problem === "offline") return ar ? "تعذّر الاتصال" : "Connection problem";
  return ar ? "تعذّر فتح التكلفة" : "Couldn't open the cost";
}
