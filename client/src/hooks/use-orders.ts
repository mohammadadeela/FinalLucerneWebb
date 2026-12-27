import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl } from "@shared/routes";
import { z } from "zod";

export function useOrders(enabled = true) {
  return useQuery({
    enabled,
    queryKey: [api.orders.list.path],
    queryFn: async () => {
      const res = await fetch(api.orders.list.path, { credentials: "include" });
      if (res.status === 401) return [];
      if (!res.ok) throw new Error("Failed to fetch orders");
      const data = await res.json();
      return api.orders.list.responses[200].parse(data);
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

/** Always returns only the current user's own orders, even for admins. Use this in Profile. */
export function useMyOrders() {
  return useQuery({
    queryKey: [api.orders.list.path, "own"],
    queryFn: async () => {
      const res = await fetch(api.orders.list.path + "?own=true", { credentials: "include" });
      if (res.status === 401) return [];
      if (!res.ok) throw new Error("Failed to fetch orders");
      const data = await res.json();
      return api.orders.list.responses[200].parse(data);
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

/** `guestToken` is the signed link token a guest (no account) receives when ordering. */
export function useOrder(id: number, guestToken?: string | null) {
return useQuery({
queryKey: [api.orders.get.path, id, guestToken ?? null],
queryFn: async () => {
const base = buildUrl(api.orders.get.path, { id });
const url = guestToken ? `${base}?t=${encodeURIComponent(guestToken)}` : base;
      const res = await fetch(url, { credentials: "include" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to fetch order details");
      const data = await res.json();
      const parsed = api.orders.get.responses[200].safeParse(data);
      if (parsed.success) return parsed.data;
      return data as z.infer<(typeof api.orders.get.responses)[200]>;
    },
    enabled: !!id,
    staleTime: 30_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });
}

/** Sends a change. What the server says when it can't be done comes along on the error. */
async function send(method: string, path: string, data?: unknown) {
  const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data), credentials: "include" });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(answer.message || "order_failed"), answer);
  return answer;
}

/** Why an order could not be moved or changed, in the admin's language. */
export function orderProblem(err: any, ar: boolean): string {
  const say = (a: string, e: string) => (ar ? a : e);
  switch (err?.message) {
    case "out_of_stock":
      return say(`المخزون غير كافٍ: ${err.piece} (المتوفر ${err.available})`, `Not enough in stock: ${err.piece} (${err.available} left)`);
    case "order_cancelled": return say("الطلب ملغى، ولا يمكن تعديله", "This order is cancelled and can't be changed");
    case "cannot_remove_last_item": return say("لا يمكن حذف آخر منتج في الطلب", "Can't remove the last item in an order");
    case "order_not_found": return say("الطلب غير موجود", "Order not found");
    case "order_item_not_found": return say("هذه القطعة غير موجودة في الطلب", "This piece is no longer in the order");
    case "product_not_found": return say("المنتج غير موجود", "Product not found");
    default: return say("تعذّر تنفيذ العملية، يرجى المحاولة مرة أخرى", "Something went wrong. Please try again");
  }
}

/** Said when pieces came back and their colour is no longer in the product, so there is no shelf to put them on. */
export const lostPieces = (lost: string[], ar: boolean) => ({
  title: ar ? "قطع لم تُعَد إلى المخزون" : "Not back in stock",
  description: `${ar ? "لونها لم يعد ضمن ألوان المنتج. يرجى إضافتها يدوياً:" : "Their colour is no longer on the product. Please add them by hand:"} ${lost.join(ar ? "، " : ", ")}`,
  variant: "destructive" as const,
  duration: 20000,
});

/** An order paid by card: where the bank's page is ({ url }), or the order itself when nothing is left to pay. */
export const payByCard = (data: z.infer<typeof api.orders.create.input>): Promise<{ url?: string; order?: { id: number }; guestToken?: string }> =>
  send("POST", "/api/lahza/create-checkout", data);

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: z.infer<typeof api.orders.create.input>) => api.orders.create.responses[201].parse(await send("POST", api.orders.create.path, data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.orders.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.products.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.products.get.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/loyalty"] });
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
    },
  });
}

/** Moving an order changes the stock and its customer's account too. */
function afterOrderMoved(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of [api.orders.list.path, api.orders.get.path, api.products.list.path, api.products.get.path, "/api/stats"]) queryClient.invalidateQueries({ queryKey: [key] });
}

export function useUpdateOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: number; status: string }) =>
      api.orders.updateStatus.responses[200].parse(await send(api.orders.updateStatus.method, buildUrl(api.orders.updateStatus.path, { id }), { status })),
    onSuccess: () => afterOrderMoved(queryClient),
  });
}

/** `failed`: the orders that could not be moved, with the piece that is out of stock when that is why. */
export function useBulkUpdateOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, status }: { ids: number[]; status: string }): Promise<{ updated: number; failed: { id: number; piece?: string }[]; lost: string[] }> => send("PATCH", "/api/orders/bulk-status", { ids, status }),
    onSuccess: () => afterOrderMoved(queryClient),
  });
}

// ── Admin-only order item editing (add / replace product-color / remove) ──
// Every mutation invalidates the order detail, the orders list (line-item
// count/total can change), and the products list (stock levels change).
function invalidateAfterOrderItemEdit(queryClient: ReturnType<typeof useQueryClient>, orderId: number) {
  queryClient.invalidateQueries({ queryKey: [api.orders.get.path, orderId] });
  queryClient.invalidateQueries({ queryKey: [api.orders.list.path] });
  queryClient.invalidateQueries({ queryKey: [api.products.list.path] });
  queryClient.invalidateQueries({ queryKey: [api.products.get.path] });
}

type Piece = { productId: number; quantity: number; size?: string | null; color?: string | null };

export function useAddOrderItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, ...piece }: { orderId: number } & Piece) => send("POST", `/api/admin/orders/${orderId}/items`, piece),
    onSuccess: (_, { orderId }) => invalidateAfterOrderItemEdit(queryClient, orderId),
  });
}

export function useUpdateOrderItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, itemId, ...piece }: { orderId: number; itemId: number } & Partial<Piece>) => send("PATCH", `/api/admin/orders/${orderId}/items/${itemId}`, piece),
    onSuccess: (_, { orderId }) => invalidateAfterOrderItemEdit(queryClient, orderId),
  });
}

export function useRemoveOrderItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, itemId }: { orderId: number; itemId: number }) => send("DELETE", `/api/admin/orders/${orderId}/items/${itemId}`),
    onSuccess: (_, { orderId }) => invalidateAfterOrderItemEdit(queryClient, orderId),
  });
}
