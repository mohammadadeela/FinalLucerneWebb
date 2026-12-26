/* The day an order should reach the customer: two working days after it was placed. The shop is closed on Fridays, so
   they don't count, and an order placed on a Friday counts from Saturday. One rule for the order's tracker and for the
   chat, by the shop's own calendar whatever clock the server or her phone runs on. */

const ZONE = "Asia/Hebron";
const WORKING_DAYS = 2;
const DAY = 86_400_000;
const isFriday = (day: number) => new Date(day).getUTCDay() === 5;

/** A moment's calendar day at the shop, as noon UTC: days are counted on it without clocks. */
export function shopDay(at: unknown): number {
  const time = at == null ? NaN : +new Date(at as any);
  if (!Number.isFinite(time)) return NaN;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(time);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(part("year"), part("month") - 1, part("day"), 12);
}

/** The day an order placed at this moment should arrive. */
export function expectedDay(placedAt: unknown): number {
  let day = shopDay(placedAt);
  if (!Number.isFinite(day)) return NaN;
  if (isFriday(day)) day += DAY;
  for (let left = WORKING_DAYS; left > 0; ) {
    day += DAY;
    if (!isFriday(day)) left--;
  }
  return day;
}

/** "الاثنين، 28 ديسمبر" · "Monday 28 December" */
export const sayDay = (day: number, lang: "ar" | "en"): string =>
  new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(day);

/**
 * The day an order on its way is expected, and how many days from today that is (below zero: it is late). Nothing for
 * one that arrived or was cancelled, or that the customer collects from the shop.
 */
export function expectedDelivery(
  order: { createdAt?: unknown; status?: string | null; deliveryMethod?: string | null },
  now: number = Date.now(),
): { day: number; inDays: number } | null {
  if (order.deliveryMethod === "pickup" || order.status === "Delivered" || order.status === "Cancelled") return null;
  const day = expectedDay(order.createdAt);
  return Number.isFinite(day) ? { day, inDays: Math.round((day - shopDay(now)) / DAY) } : null;
}
