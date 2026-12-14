/* The delivery zone a customer last chose on this device.

   Delivery is priced at checkout, so the cart does not know where she orders to. To show
   her own delivery offer there (free delivery to Jerusalem and the West Bank, money off
   for the Interior), the zone she picks at checkout is remembered on this device, and
   the details saved with her earlier orders are read when she has not picked one since. */

const ZONE_KEY = "lucerne-delivery-zone";

// What the checkout saves after an order (also read by the checkout to fill the form).
export const GUEST_INFO_KEY = "lucerne_guest_checkout_info_v1";
const SAVED_INFO_KEY_PREFIX = "lucerne_checkout_info_";
export function savedInfoKey(userId: number) {
  return `${SAVED_INFO_KEY_PREFIX}${userId}`;
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function zoneSavedIn(key: string): string | null {
  try {
    const saved = JSON.parse(read(key) || "null");
    return typeof saved?.shippingRegion === "string" && saved.shippingRegion ? saved.shippingRegion : null;
  } catch {
    return null;
  }
}

export function rememberDeliveryZone(zone: string | null | undefined) {
  if (!zone) return;
  try {
    window.localStorage.setItem(ZONE_KEY, zone);
  } catch {
    /* private mode: the cart simply shows every zone's offer */
  }
}

/** The zone she last chose: at checkout, or with an order placed on this device. Null when unknown. */
export function lastDeliveryZone(userId?: number | null): string | null {
  return read(ZONE_KEY) || (userId ? zoneSavedIn(savedInfoKey(userId)) : null) || zoneSavedIn(GUEST_INFO_KEY);
}
