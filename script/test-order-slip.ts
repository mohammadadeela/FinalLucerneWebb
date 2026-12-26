import assert from "node:assert/strict";
import sharp from "sharp";
import { orderSlipPaper, type SlipItem, type SlipOrder } from "../server/orderSlipPaper";
import { photoInBlack } from "../server/slipPhoto";

/* The paper a website order prints in the shop: what is on it, and that its numbers add up.
   Run with: node_modules/.bin/tsx script/test-order-slip.ts */

const boot: SlipItem = { number: 12, name: "بوت جلد بني", brand: null, barcode: "2000000001652", size: "38", color: "بني", quantity: 1, price: "249", originalPrice: null, photo: "data:image/png;base64,AAAA" };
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
  has(paper, "بوت جلد بني", "المقاس 38", "العدد 1", "اللون بني", "#0012 · باركود 2000000001652", "₪249.00");
  has(paper, "التوصيل ₪20.00", "المطلوب عند التسليم ₪269.00");
  has(paper, "رنا محمد 0599 123 456 رام الله (الضفة الغربية) شارع الإرسال");
  hasNot(paper, "المجموع الفرعي", "خصم", "ملاحظات", "بدلاً من", "الماركة", "undefined", "null", "NaN");
  assert.ok(orderSlipPaper(base).includes(`<img src="data:image/png;base64,AAAA"`), "the photo of the piece");
}

/* ── Several pieces, a sale price, a code, two phones, a note ── */
{
  const items = [boot, { ...boot, number: 3, name: "ستيليتو وردي", brand: "Lory", size: "37", color: null, barcode: null, photo: null, price: "179", originalPrice: "209" }, { ...boot, number: 41, name: "سنيكرز أبيض", quantity: 2, price: "124.50" }];
  const paper = text({ items, phone2: "0568123456", discountCode: "LORY10", discountAmount: "67.70", totalAmount: "629.30", notes: "قبل التوصيل بنصف ساعة" });
  has(paper, "4 قطع", "الماركة Lory", "₪179.00 بدلاً من ₪209.00", "العدد 2", "₪249.00 سعر القطعة ₪124.50");
  has(paper, "المجموع الفرعي ₪677.00", "خصم ( LORY10 ) - ₪67.70", "التوصيل ₪20.00", "المطلوب عند التسليم ₪629.30");
  has(paper, "0599 123 456 0568 123 456", "ملاحظات: قبل التوصيل بنصف ساعة");
  assert.equal((orderSlipPaper({ ...base, items }).match(/<img /g) || []).length, 2, "a piece with no photo has no empty place for one");
  hasNot(text({ phone2: "0599123456" }), "0599 123 456 0599 123 456");
}

/* ── The cart's offers and points ── */
{
  const gift = text({ cartOffer: "gift", notes: "اللون مهم\n[عرض السلة: جوارب شتوية — أضيفوها مع الطلب]" });
  has(gift, "هدية مع الطلب: جوارب شتوية", "ملاحظات: اللون مهم");
  hasNot(gift, "عرض السلة");
  hasNot(text({ cartOffer: "gift", notes: "[عرض السلة: جوارب شتوية — أضيفوها مع الطلب]" }), "ملاحظات");
  has(text({ cartOffer: "shipping", shippingCost: "0", shippingDiscount: "20", totalAmount: "249" }), "التوصيل مجاني", "₪249.00");
  has(text({ cartOffer: "shipping", shippingCost: "5", shippingDiscount: "15", totalAmount: "254" }), "التوصيل ₪20.00 ₪5.00");
  has(text({ discountAmount: "30", bundleDiscount: "30", creditUsed: "15", totalAmount: "224" }), "خصم الكمية - ₪30.00", "رصيد نقاط مستخدم - ₪15.00");
}

/* ── Paid already, collected from the shop, an exchange ── */
{
  const card = text({ paymentMethod: "Card (Lahza)", deliveryMethod: "pickup", pickupCode: "K7M2QX", shippingCost: "0", totalAmount: "249" });
  has(card, "الإجمالي بطاقة · دُفع إلكترونياً ₪249.00", "استلام من المتجر · رمز الاستلام K7M2QX");
  hasNot(card, "المطلوب عند التسليم", "التوصيل", "شارع الإرسال");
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

/* ── The photo in black: dots only, the background white, a cream shoe still drawn ── */
(async () => {
  const shape = (fill: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#f3e4dd"/><path d="M200 420 L560 180 L640 200 L660 440 L620 440 L600 330 L420 440 L200 440 Z" fill="${fill}"/></svg>`)).jpeg().toBuffer();
  for (const fill of ["#101010", "#f7f1ea"]) {
    const { data, info } = await sharp(await photoInBlack(await shape(fill))).greyscale().raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [120, 120]);
    assert.ok(data.every((v) => v === 0 || v === 255), "black or white, nothing between");
    const black = data.filter((v) => v === 0).length / data.length;
    assert.ok(black > 0.01 && black < 0.6, `${fill}: ${Math.round(black * 100)}% black`);
    assert.ok(data.subarray(0, 120 * 10).every((v) => v === 255), "nothing above the shoe");
  }
  await photoInBlack(await sharp({ create: { width: 50, height: 80, channels: 3, background: "#ccc" } }).png().toBuffer()); // one colour: no crash
  console.log("the paper of a website order: all checks passed");
})();
