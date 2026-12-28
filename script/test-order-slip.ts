import assert from "node:assert/strict";
import { barcodeBars } from "../server/barcodeBars";
import { orderSlipPaper, type SlipItem, type SlipOrder } from "../server/orderSlipPaper";

/* The paper a website order prints in the shop: what is on it, and that its numbers add up.
   Run with: node_modules/.bin/tsx script/test-order-slip.ts */

const boot: SlipItem = { number: 12, name: "بوت جلد بني", brand: null, barcode: "2000000001652", size: "38", color: "بني", quantity: 1, price: "249", originalPrice: null };
const base: SlipOrder = {
  id: 190, createdAt: "2026-12-26T19:03:00Z", fullName: "رنا محمد", phone: "+972599123456", phone2: null, city: "رام الله", zone: "الضفة الغربية", address: "شارع الإرسال",
  paymentMethod: "Cash on delivery", deliveryMethod: "delivery", cartOffer: "none", shippingCost: "20.00", totalAmount: "269.00", notes: null, items: [boot],
};
/** What is read on the paper, tags and spaces aside. */
const text = (order: Partial<SlipOrder>) => {
  const html = orderSlipPaper({ ...base, ...order });
  return html.slice(html.indexOf("<body>")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
};
const has = (paper: string, ...parts: string[]) => parts.forEach((part) => assert.ok(paper.includes(part), `«${part}» is missing from: ${paper}`));
const hasNot = (paper: string, ...parts: string[]) => parts.forEach((part) => assert.ok(!paper.includes(part), `«${part}» should not be in: ${paper}`));

/* ── One pair, paid at the door ── */
{
  const paper = text({});
  // The shop's clock (UTC+2 in winter), wherever the server is.
  has(paper, "طلب من الموقع #000190", "2026-12-26 · 09:03 PM", "قطعة واحدة");
  has(paper, "بوت جلد بني", "المقاس 38", "العدد 1", "اللون بني", "#0012 2000000001652", "₪249.00");
  has(paper, "التوصيل ₪20.00", "المطلوب عند التسليم ₪269.00");
  has(paper, "الاسم رنا محمد الهاتف 0599 123 456 المدينة رام الله (الضفة الغربية) العنوان شارع الإرسال");
  hasNot(paper, "المجموع الفرعي", "خصم", "ملاحظات", "بدلاً من", "الماركة", "باركود", "undefined", "null", "NaN");
  assert.ok(!orderSlipPaper(base).includes("<img"), "no photos on it");
}

/* ── Several pieces, a sale price, a code, two phones, a note ── */
{
  const items = [boot, { ...boot, number: 3, name: "ستيليتو وردي", brand: "Lory", size: "37", color: null, barcode: null, price: "179", originalPrice: "209" }, { ...boot, number: 41, name: "سنيكرز أبيض", quantity: 2, price: "124.50" }];
  const paper = text({ items, phone2: "0568123456", discountCode: "LORY10", discountAmount: "67.70", totalAmount: "629.30", notes: "قبل التوصيل بنصف ساعة" });
  has(paper, "4 قطع", "الماركة Lory", "₪179.00 بدلاً من ₪209.00", "العدد 2", "₪249.00 سعر القطعة ₪124.50");
  has(paper, "المجموع الفرعي ₪677.00", "خصم ( LORY10 ) - ₪67.70", "التوصيل ₪20.00", "المطلوب عند التسليم ₪629.30");
  has(paper, "0599 123 456 0568 123 456", "ملاحظات قبل التوصيل بنصف ساعة");
  assert.equal((orderSlipPaper({ ...base, items }).match(/<svg /g) || []).length, 2, "bars for the pieces that have a barcode");
  hasNot(text({ phone2: "0599123456" }), "0599 123 456 0599 123 456");
}

/* ── The cart's offers and points ── */
{
  const gift = text({ cartOffer: "gift", notes: "اللون مهم\n[عرض السلة: جوارب شتوية — أضيفوها مع الطلب]" });
  has(gift, "هدية مع الطلب: جوارب شتوية", "ملاحظات اللون مهم");
  hasNot(gift, "عرض السلة");
  hasNot(text({ cartOffer: "gift", notes: "[عرض السلة: جوارب شتوية — أضيفوها مع الطلب]" }), "ملاحظات");
  has(text({ cartOffer: "shipping", shippingCost: "0", shippingDiscount: "20", totalAmount: "249" }), "التوصيل مجاني", "₪249.00");
  has(text({ cartOffer: "shipping", shippingCost: "5", shippingDiscount: "15", totalAmount: "254" }), "التوصيل ₪20.00 ₪5.00");
  has(text({ discountAmount: "30", bundleDiscount: "30", creditUsed: "15", totalAmount: "224" }), "خصم الكمية - ₪30.00", "رصيد نقاط مستخدم - ₪15.00");
}

/* ── Paid already, collected from the shop, an exchange ── */
{
  const card = text({ paymentMethod: "Card (Lahza)", deliveryMethod: "pickup", pickupCode: "K7M2QX", shippingCost: "0", totalAmount: "249" });
  has(card, "الإجمالي بطاقة · دُفع إلكترونياً ₪249.00", "الاستلام من المتجر · الرمز K7M2QX");
  hasNot(card, "المطلوب عند التسليم", "التوصيل", "العنوان", "شارع الإرسال");
  const exchange = text({ paymentMethod: "Exchange", discountCode: "EXCHANGE", discountAmount: "249.00", totalAmount: "20.00", notes: "استبدال لطلب رقم #000123 · السعر الأصلي: ₪249.00" });
  has(exchange, "طلب استبدال #000190", "خصم الاستبدال - ₪249.00", "المطلوب عند التسليم ₪20.00", "#000123");
  hasNot(exchange, "EXCHANGE");
}

/* ── What a customer types stays text ── */
{
  const html = orderSlipPaper({ ...base, fullName: `<img src=x onerror="alert(1)">`, address: "</div><script>alert(1)</script>", notes: `"<b>` });
  hasNot(html, "<script", "<img src=x", "<b>\"");
  has(html, "&lt;script&gt;alert(1)", "&quot;&lt;b&gt;");
}

/* ── The barcode in bars: the ones on the product's label, a whole number of the printer's dots each ── */
{
  const width = (code: string) => Number(/width:([\d.]+)mm/.exec(barcodeBars(code) || "")?.[1]);
  const units = (code: string) => Number(/viewBox="0 0 (\d+) 1"/.exec(barcodeBars(code) || "")?.[1]);
  // The shop's own barcode has 123 parts (14 pairs and signs of 11, and the end of 13): three dots of 0.125 mm each.
  assert.equal(units("2000000001652"), 123);
  assert.equal(width("2000000001652"), 46.125);
  // A long one is drawn thinner, and one that can't fit is written only.
  assert.equal(width("LORY-2026-00417"), units("LORY-2026-00417") * 0.25);
  assert.equal(barcodeBars("A".repeat(40)), null);
  assert.equal(barcodeBars("باركود"), null);
  const written = text({ items: [{ ...boot, barcode: "A".repeat(40) }] });
  has(written, `باركود ${"A".repeat(40)}`);
  // The same order twice: the same paper.
  assert.equal(orderSlipPaper(base), orderSlipPaper(base));
}
console.log("the paper of a website order: all checks passed");
