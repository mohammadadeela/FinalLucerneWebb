import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getSessionId } from "@/lib/tracking";
import { useBestSellers } from "@/hooks/use-products";
import type { ReasonKey } from "@shared/cartSuggest";

/**
 * "Goes well with your cart": the pieces the server picked for THIS cart and THIS customer.
 * When the server cannot (switched off in the admin, a database hiccup, offline) the page
 * falls back to the best sellers, so the box is never empty because of us.
 */

export interface CartSuggestionItem {
  product: any;
  reasons: ReasonKey[];
  /** The size she usually wears for this kind of piece, when the piece has it in stock. */
  size?: string;
}

interface CartLineInput {
  product: { id: number };
  quantity: number;
  size?: string;
  color?: string;
}

// How many times a piece was already shown to this browser without being added, so the same
// three pieces do not sit under every visit. Forgotten after two weeks.
const SEEN_KEY = "lucerne_cart_suggest_seen";
const SEEN_FOR_MS = 14 * 24 * 60 * 60 * 1000;

function readSeen(): Record<number, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") as Record<string, { n: number; at: number }>;
    const now = Date.now();
    const out: Record<number, number> = {};
    for (const [id, v] of Object.entries(raw)) {
      if (v && now - Number(v.at) < SEEN_FOR_MS && Number(v.n) > 0) out[Number(id)] = Math.min(10, Number(v.n));
    }
    return out;
  } catch {
    return {};
  }
}

function markSeen(ids: number[]) {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") as Record<string, { n: number; at: number }>;
    const now = Date.now();
    for (const id of ids) {
      const prev = raw[id];
      const fresh = prev && now - Number(prev.at) < SEEN_FOR_MS;
      raw[id] = { n: Math.min(10, (fresh ? Number(prev.n) : 0) + 1), at: now };
    }
    for (const [id, v] of Object.entries(raw)) if (now - Number(v?.at || 0) >= SEEN_FOR_MS) delete raw[id as any];
    localStorage.setItem(SEEN_KEY, JSON.stringify(raw));
  } catch {
    /* storage can be blocked: the list then just does not rotate */
  }
}

/** The cart, reduced to what the server needs, in a stable order so the same cart is the same key. */
function cartKey(lines: CartLineInput[]) {
  return lines
    .map((l) => `${l.product.id}:${l.size ?? ""}:${l.color ?? ""}:${l.quantity}`)
    .sort()
    .join("|");
}

export function useCartSuggestions(lines: CartLineInput[], limit = 4) {
  const key = useMemo(() => cartKey(lines), [lines]);

  // Plus and minus clicks come fast: ask once the cart has been still for a moment.
  const [settledKey, setSettledKey] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setSettledKey(key), 350);
    return () => clearTimeout(t);
  }, [key]);

  // What was already shown is read once per visit, so the list does not reshuffle while she shops.
  const seenRef = useRef<Record<number, number> | null>(null);
  if (seenRef.current === null) seenRef.current = readSeen();

  const linesRef = useRef(lines);
  linesRef.current = lines;

  const smart = useQuery({
    queryKey: ["/api/cart/suggestions", settledKey, limit],
    enabled: settledKey.length > 0,
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
    retry: 0,
    queryFn: async () => {
      const res = await fetch("/api/cart/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          items: linesRef.current.map((l) => ({ productId: l.product.id, size: l.size, color: l.color, quantity: l.quantity })),
          sessionId: getSessionId(),
          seen: seenRef.current,
          limit,
        }),
      });
      if (!res.ok) throw new Error("suggestions unavailable");
      return (await res.json()) as { ok: boolean; personal?: boolean; suggestions: CartSuggestionItem[] };
    },
  });

  const fallback = useBestSellers(12);

  const inCart = useMemo(() => new Set(lines.map((l) => l.product.id)), [lines]);
  const usable = (p: any) => !!p && !inCart.has(p.id) && (p.stockQuantity ?? 0) > 0;

  const smartList = smart.data?.ok ? (smart.data.suggestions || []).filter((s) => usable(s.product)) : [];
  const useSmart = smartList.length > 0;
  const suggestions: CartSuggestionItem[] = useSmart
    ? smartList.slice(0, limit)
    : (fallback.data || []).filter(usable).slice(0, limit).map((product: any) => ({ product, reasons: [] as ReasonKey[] }));

  // One impression per piece per visit, counted once the list is really on screen.
  const counted = useRef(new Set<number>());
  const shownKey = suggestions.map((s) => s.product.id).join(",");
  useEffect(() => {
    if (!useSmart) return;
    const fresh = suggestions.map((s) => s.product.id).filter((id) => !counted.current.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => counted.current.add(id));
    markSeen(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey, useSmart]);

  return { suggestions, smart: useSmart, personal: !!smart.data?.personal };
}
