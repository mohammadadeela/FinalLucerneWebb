/* What a till is told about the shop's website orders: server/tillOrders.ts answers, client/src/lib/tillOrders.ts asks. */
export const TILL_ORDERS_PATH = "/api/pos/website-orders";

export type ArrivedOrder = {
  id: number;
  name: string;
  /** Null when she collects it from the shop. */
  city: string | null;
  pieces: number;
  total: string;
};

export type TillNews = {
  /** The newest order there is. The till says it back when it asks again. */
  heard: number;
  /** What came since the till last asked, the newest first. */
  arrived: ArrivedOrder[];
  /** The next order's paper, ready to print. */
  slip: { id: number; paper: string } | null;
};
