import { orderDiscounts, type DiscountOrderInput } from "@shared/orderDiscounts";
import { paymentText } from "@shared/orderMoney";
import { localPhone, samePhone } from "@shared/phone";
import { barcodeBars } from "./barcodeBars";

/* The paper of a website order, for the till's printer (80 mm). An employee packs the order from it: the pieces
   first, each with everything that tells it from another and its barcode for the scanner, then the money, then who
   it goes to and where. It is kept short, and everything on it is read at a glance. Checked by script/test-order-slip.ts. */

export type SlipItem = {
  /** The product's number, as in the dashboard: #0012. */
  number: number;
  name: string;
  brand?: string | null;
  barcode?: string | null;
  size?: string | null;
  color?: string | null;
  quantity: number;
  price: string;
  /** The regular price of a piece sold at its sale price. */
  originalPrice?: string | null;
};
export type SlipOrder = DiscountOrderInput & {
  id: number;
  createdAt: Date | string | null;
  fullName: string;
  phone: string;
  phone2?: string | null;
  city: string;
  address: string;
  /** The delivery zone's name. */
  zone?: string | null;
  deliveryMethod?: string | null;
  pickupCode?: string | null;
  items: SlipItem[];
};

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Numbers and codes read left to right inside the Arabic line. */
const ltr = (v: string) => `<span class="n">${v}</span>`;
const money = (n: number) => ltr(`${n < 0 ? "- " : ""}₪${Math.abs(n).toFixed(2)}`);
const crossedOut = (n: number) => ltr(`<s>₪${n.toFixed(2)}</s>`);
const line = (label: string, value: string) => `<div class="line"><span>${label}</span><span>${value}</span></div>`;

/** The number as it is dialled here: 0599 123 456. */
function dialled(phone: string): string {
  const local = localPhone(phone);
  return ltr(esc(local.length === 9 ? `0${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}` : phone));
}

/** The shop's clock, wherever the server is: 2026-12-26 and 09:03 PM. */
function dayAndTime(raw: Date | string | null): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Hebron", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: true })
    .formatToParts(raw ? new Date(raw) : new Date());
  const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${ltr(`${p.year}-${p.month}-${p.day}`)} · ${ltr(`${p.hour}:${p.minute} ${p.dayPeriod}`)}`;
}

const pieceCount = (n: number) => (n === 1 ? "قطعة واحدة" : n === 2 ? "قطعتان" : `${ltr(String(n))} ${n <= 10 ? "قطع" : "قطعة"}`);

function pieceHtml(item: SlipItem): string {
  const price = Number(item.price) || 0, regular = Number(item.originalPrice) || 0, several = item.quantity > 1;
  const box = (label: string, value: string, more = "") => `<span class="box${more}">${label} <b>${value}</b></span>`;
  const boxes = [
    item.size ? box("المقاس", ltr(esc(item.size))) : "",
    // More than one of the same piece is what packing misses: it stands out.
    box("العدد", ltr(String(item.quantity)), several ? " several" : ""),
    item.color ? box("اللون", esc(item.color)) : "",
    item.brand ? box("الماركة", esc(item.brand)) : "",
  ].join("");
  const each = [several ? `سعر القطعة ${money(price)}` : "", regular > price ? `بدلاً من ${crossedOut(regular)}` : ""].filter(Boolean).join(" ");
  const code = item.barcode?.trim(), bars = code ? barcodeBars(code) : null;
  return `<div class="piece">
<div class="line"><span class="name">${esc(item.name)}</span><span class="price">${money(price * item.quantity)}</span></div>
${each ? `<div class="each">${each}</div>` : ""}
<div class="boxes">${boxes}</div>
<div class="codes"><span>${ltr(`#${String(item.number).padStart(4, "0")}`)}</span>${code ? `<span class="code">${bars ?? ""}<span>${bars ? "" : "باركود "}${ltr(esc(code))}</span></span>` : ""}</div>
</div>`;
}

/** The whole page, ready to print. */
export function orderSlipPaper(order: SlipOrder): string {
  const d = orderDiscounts(order, order.items);
  const pickup = order.deliveryMethod === "pickup", exchange = order.paymentMethod === "Exchange";
  const toCollect = exchange || /^cash/i.test(order.paymentMethod || "");
  // Everything between the pieces and the total, so what is on the paper adds up.
  const sums = [
    order.items.length > 1 ? line("المجموع الفرعي", money(d.subtotal)) : "",
    d.codeDiscount > 0 ? line(`خصم${d.code ? ` (${ltr(esc(d.code))})` : ""}`, money(-d.codeDiscount)) : "",
    d.exchangeDiscount > 0 ? line("خصم الاستبدال", money(-d.exchangeDiscount)) : "",
    d.bundleDiscount > 0 ? line("خصم الكمية", money(-d.bundleDiscount)) : "",
    d.credit > 0 ? line("رصيد نقاط مستخدم", money(-d.credit)) : "",
    d.otherDiscount > 0 ? line("خصم آخر", money(-d.otherDiscount)) : "",
    pickup ? "" : line("التوصيل", d.shipping > 0 ? `${d.shippingDiscount > 0 ? `${crossedOut(d.shippingFull)} ` : ""}${money(d.shipping)}` : "مجاني"),
  ].join("");

  const phones = [order.phone, ...(order.phone2 && !samePhone(order.phone, order.phone2) ? [order.phone2] : [])].map(dialled).join(" ");
  const zone = order.zone && order.zone.trim() !== order.city.trim() ? ` (${esc(order.zone)})` : "";
  // The gift stands with the pieces, so the notes are what the customer wrote.
  const notes = (d.notes || "").replace(/\[عرض السلة:[^\]]*\]/g, "").trim();
  const said = (label: string, value: string, look = "") => (value ? `<dt>${label}</dt><dd${look}>${value}</dd>` : "");
  const who = [
    said("الاسم", esc(order.fullName)),
    said("الهاتف", phones, ` class="phones"`),
    ...(pickup
      ? [said("الاستلام", `من المتجر${order.pickupCode ? ` · الرمز ${ltr(esc(order.pickupCode))}` : ""}`)]
      : [said("المدينة", `${esc(order.city)}${zone}`), said("العنوان", esc(order.address))]),
    said("ملاحظات", esc(notes).replace(/[#₪]\d[\d.,]*/g, ltr)),
  ].join("");

  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>طلب ${order.id}</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;max-width:80mm;margin:0 auto;padding:2px 6.5mm 8px;color:#000;background:#fff;font-size:12px;font-weight:700;line-height:1.35}
.n{direction:ltr;unicode-bidi:isolate;display:inline-block;white-space:nowrap}
.line{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.line>:last-child{flex-shrink:0}
.head{font-size:15px}
.head .n{font-size:19px}
.sub{padding-bottom:5px;border-bottom:2px solid #000}
.piece{padding:7px 0 6px;border-bottom:1px dashed #000;break-inside:avoid}
.name{font-size:14px;line-height:1.3;min-width:0;overflow-wrap:anywhere}
.boxes{display:flex;flex-wrap:wrap;gap:3px;margin-top:4px}
.box{border:1.3px solid #000;border-radius:4px;padding:0 3px;font-size:10px;line-height:1.6}
.box b{font-size:13.5px}
.several{background:#000;color:#fff}
/* The bars keep clear space on both sides: the scanner needs it. */
.codes{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:2px 4mm;margin-top:7px;font-size:13px}
.code{margin-inline-start:auto;text-align:center;font-size:12.5px;letter-spacing:.6px}
.code svg{display:block;height:9mm;margin-bottom:1px}
.price{font-size:14px}
.each{font-size:11px;text-align:left}
.gift{padding:6px 0;border-bottom:1px dashed #000;font-size:13px}
.sums{padding-top:5px}
.total{margin-top:4px;padding:5px 7px;border:2px solid #000;border-radius:6px;font-size:12.5px;align-items:center}
.total .n{font-size:20px;line-height:1.2}
.who{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 9px;align-items:baseline;padding-top:9px;font-size:13.5px}
.who dt{font-size:11px;white-space:nowrap}
.who dd{overflow-wrap:anywhere;white-space:pre-wrap}
.who .phones{display:flex;flex-wrap:wrap;column-gap:14px;font-size:15px}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
/* The sides are the body's own, so the page is laid out the same when the till measures it and when it prints it. */
@page{margin:0}
</style></head><body>
<div class="line head"><span>${exchange ? "طلب استبدال" : "طلب من الموقع"}</span>${ltr(`#${String(order.id).padStart(6, "0")}`)}</div>
<div class="line sub"><span>${dayAndTime(order.createdAt)}</span><span>${pieceCount(order.items.reduce((n, item) => n + item.quantity, 0))}</span></div>
${order.items.map(pieceHtml).join("\n")}
${d.gift ? `<div class="gift">هدية مع الطلب: ${esc(d.gift)}</div>` : ""}
<div class="sums">${sums}</div>
<div class="line total"><span>${toCollect ? "المطلوب عند التسليم" : `الإجمالي<br>${esc(paymentText(order.paymentMethod, "ar"))}`}</span>${money(Number(order.totalAmount) || 0)}</div>
<dl class="who">${who}</dl>
</body></html>`;
}
