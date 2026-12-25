// ── What Lucy knows about the shop ───────────────────────────────────────────
// One text with the shop's rules, built from the same settings and the same code the
// pages and the checkout use, so Lucy can never say something the site does not do:
//   delivery zones and prices     the admin's shipping zones (what checkout charges)
//   free delivery / gift / bundle shared/cartOffers.ts (what checkout applies)
//   exchange period and limits    shared/exchangePolicy.ts (what the exchange feature enforces)
//   texts, hours, address, FAQ    the admin's own words from the content page
//
// Only the settings named here are read. Nothing else in the settings table can reach the
// model, whatever it is called.

import { POINTS_PER_SHEKEL, POINTS_TO_CONVERT } from "@shared/orderMoney";
import { defaultSettings } from "@shared/defaultSettings";
import { isInteriorZone, readCartOfferSettings } from "@shared/cartOffers";
import { excludedFromExchange, exchangeWindowDays, exchangeWindowLabel } from "@shared/exchangePolicy";

export type Lang = "ar" | "en";
export type Settings = Record<string, string | undefined>;

export interface Zone { id: string; nameAr: string; nameEn: string; price: number }

/** The delivery zones checkout charges, in the admin's order. */
export function shippingZones(settings: Settings): Zone[] {
  const parse = (raw: unknown): Zone[] => {
    try {
      const list = JSON.parse(String(raw || ""));
      return Array.isArray(list) ? list.filter((z) => z && z.id && Number.isFinite(Number(z.price))).map((z) => ({ id: String(z.id), nameAr: String(z.nameAr || z.id), nameEn: String(z.nameEn || z.id), price: Math.max(0, Number(z.price)) })) : [];
    } catch {
      return [];
    }
  };
  const zones = parse(settings.shipping_zones);
  return zones.length ? zones : parse(defaultSettings.shipping_zones);
}

/** Loyalty rules as the code applies them (shared/orderMoney.ts). */
const SHEKELS_PER_POINT_EARNED = 2;

const clean = (text: unknown, max = 900): string => String(text ?? "").replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim().slice(0, max);

export function buildKnowledge(settings: Settings, categories: any[], subcategories: any[], lang: Lang): string {
  const get = (key: string): string => clean(settings[key] ?? defaultSettings[key] ?? "");
  const both = (base: string): string => get(`${base}_${lang}`) || get(`${base}_${lang === "ar" ? "en" : "ar"}`);
  const on = (key: string, fallback = true): boolean => {
    const value = settings[key] ?? defaultSettings[key];
    return value == null || value === "" ? fallback : value !== "false";
  };
  const out: string[] = [];

  /* The shop */
  out.push("THE SHOP");
  out.push("- Lucerne Boutique (لوسيرن بوتيك): women's fashion and shoes. A real shop customers can visit, and this online store.");
  const address = both("location_address") || both("contact_address");
  const hours = both("location_hours") || both("contact_hours");
  const phone = get("location_phone") || get("contact_phone");
  if (address) out.push(`- Shop address: ${address}`);
  if (hours) out.push(`- Opening hours: ${hours}`);
  if (phone) out.push(`- Phone: ${phone}`);
  const directions = both("location_directions");
  if (directions) out.push(`- Getting there: ${directions}`);
  out.push("- A person from the shop answers on WhatsApp (button: whatsapp). The map is on the Our Location page (button: location).");

  /* Delivery */
  const zones = shippingZones(settings);
  const offers = readCartOfferSettings(settings as Record<string, string>);
  out.push("", "DELIVERY");
  out.push(`- Delivery prices by area: ${zones.map((z) => `${lang === "ar" ? z.nameAr : z.nameEn} ₪${z.price}`).join(", ")}. The customer picks her area at checkout.`);
  const shippingText = both("shipping_details");
  if (shippingText) out.push(`- The shop's delivery details (for delivery times and areas; the prices above and the offer below are what checkout really charges):\n${shippingText.split("\n").map((l) => `  ${l}`).join("\n")}`);
  if (offers.deliveryOn) {
    const free = zones.filter((z) => !isInteriorZone(z.id)).map((z) => (lang === "ar" ? z.nameAr : z.nameEn));
    const interior = zones.filter((z) => isInteriorZone(z.id));
    out.push(
      `- Free delivery offer: when the pieces in the cart reach ₪${offers.deliveryOver} (after any discount code), delivery is free${free.length ? ` to ${free.join(" and ")}` : ""}` +
        (interior.length && offers.interiorDiscount > 0 ? `; for ${interior.map((z) => (lang === "ar" ? z.nameAr : z.nameEn)).join(", ")} it is ₪${offers.interiorDiscount} off the delivery price instead` : "") +
        ". It is applied by itself in the cart and at checkout; nothing to press.",
    );
  } else {
    out.push("- There is no free-delivery offer right now.");
  }
  if (offers.giftOn) out.push(`- Gift offer: a free gift (${lang === "ar" ? offers.giftTextAr : offers.giftTextEn}) with orders of ₪${offers.giftOver} or more.`);
  if (offers.bundleOn) out.push(`- Quantity offer: ${offers.bundlePercent}% off when the cart has ${offers.bundleQty} pieces or more.`);
  if ([offers.deliveryOn, offers.giftOn, offers.bundleOn].filter(Boolean).length > 1) out.push("- One order gets one of these offers only: the one that saves the most.");
  const cardOn = on("card_payment_enabled");
  const pickupOn = on("online_pickup_enabled") && cardOn;
  out.push(
    pickupOn
      ? "- Collecting from the shop: free. Chosen at checkout, paid online only. The customer gets a pickup code and a WhatsApp message when the order is ready."
      : "- Collecting an online order from the shop is not offered right now (customers can still shop in the shop itself).",
  );
  const shippingNote = both("shipping_note");
  if (shippingNote) out.push(`- Note: ${shippingNote}`);

  /* Payment and ordering */
  out.push("", "PAYMENT AND ORDERING");
  out.push(`- Payment: cash on delivery${cardOn ? ", or by card online at checkout" : " (card payment online is switched off right now)"}.`);
  out.push("- To order: open a product, choose the colour and size, add to cart, then checkout: name, phone, address, area, payment.");
  out.push(
    on("guest_checkout_enabled")
      ? "- Ordering without an account is possible: the customer confirms her phone or email with a code at checkout. Guests cannot use discount codes, store credit or earn points; an account is needed for those."
      : "- An account is needed to order (sign-in button: login).",
  );
  out.push("- Discount codes: typed in the discount field at checkout, signed-in customers only. You never know, guess, create or give out codes.");
  out.push("- Order status: Pending (received, being prepared) → On the Way (with the delivery company) → Delivered. Ready for pickup (shop collection). Cancelled. Signed-in customers follow their orders in My Account (button: my_orders).");
  out.push("- Changing or cancelling an order, or a problem with one, is handled by the shop on WhatsApp.");

  /* Returns and exchange */
  out.push("", "RETURNS AND EXCHANGE");
  const returnsText = both("returns_details");
  if (returnsText) out.push(`- Return policy, in the shop's words:\n${returnsText.split("\n").map((l) => `  ${l}`).join("\n")}`);
  if (on("exchanges_enabled")) {
    const days = exchangeWindowDays(settings.exchange_window_days ?? defaultSettings.exchange_window_days);
    out.push(`- Exchange: can be requested within ${exchangeWindowLabel(days, lang)} of receiving the order (counted from when the order is marked Delivered).`);
    out.push("- How: sign in → My Account → Exchanges → pick the piece, the size and colour wanted, and the reason → send. The shop answers with a notification. One request per piece, and the wanted size must be in stock (button: exchanges).");
    const excluded = excludedFromExchange(settings, categories, subcategories, lang);
    if (excluded.length) out.push(`- Cannot be exchanged: ${excluded.join(", ")}.`);
    const note = get("exchange_note");
    if (note) out.push(`- Exchange note from the shop: ${note}`);
  } else {
    out.push("- Exchange requests through the site are switched off right now; the shop handles them on WhatsApp.");
  }

  /* Points */
  if (on("loyalty_points_enabled")) {
    out.push("", "LOYALTY POINTS");
    out.push(`- Signed-in customers earn 1 point for every ₪${SHEKELS_PER_POINT_EARNED} of products in an order (delivery cost not counted). Points are added when the order is delivered.`);
    out.push(`- ${POINTS_PER_SHEKEL} points = ₪1 of store credit. Converting is done in My Account, from ${POINTS_TO_CONVERT} points (₪${POINTS_TO_CONVERT / POINTS_PER_SHEKEL}) and up. Store credit is used at checkout.`);
  }

  /* The site */
  out.push("", "THE WEBSITE");
  out.push("- Every product page has its photos and videos, colours, sizes in stock, a size guide with a Find My Size helper, the product number (press it to copy), and pieces that complete the look.");
  out.push("- The heart on a product saves it to the wishlist (needs an account; button: wishlist). The bag icon opens the cart.");
  out.push("- Finding things: the search icon in the top bar searches by name; every product list can be filtered by colour, size, price and what is on sale, and sorted.");
  out.push("- Account: a forgotten password is reset from the sign-in page (\"Forgot password\"); name, phone, address and password are changed in My Account.");
  out.push("- Pages: Sales (button: offers), Shipping & Exchange (shipping), FAQ (faq), Contact (contact), Our Location (location), My Account with orders, exchanges, points and details (my_orders).");
  out.push(`- The site is in English and Arabic; the language switch is in the top bar. Signing in works with ${on("phone_signup_enabled") ? "a phone number or an email" : "an email"}.`);

  /* FAQ */
  try {
    const items = JSON.parse(String(settings.faq_items ?? defaultSettings.faq_items ?? "[]"));
    const lines = (Array.isArray(items) ? items : [])
      .map((item: any) => ({ q: clean(item?.[`question_${lang}`] || item?.question_ar || item?.question_en, 200), a: clean(item?.[`answer_${lang}`] || item?.answer_ar || item?.answer_en, 500) }))
      .filter((item) => item.q && item.a)
      .slice(0, 20);
    if (lines.length) {
      out.push("", "FAQ (written by the shop; if a line here differs from the sections above, the sections above are what the site really does)");
      for (const item of lines) out.push(`- ${item.q} — ${item.a}`);
    }
  } catch {
    /* a broken FAQ setting just means no FAQ lines */
  }

  return out.join("\n");
}

/** The shop's own facts in a few lines, for the ready answers given when the language model isn't there. */
export interface ShopFacts { delivery: string; visit: string; returns: string; payment: string }

export function shopFacts(settings: Settings, lang: Lang): ShopFacts {
  const ar = lang === "ar";
  const get = (key: string): string => clean(settings[key] ?? defaultSettings[key] ?? "");
  const both = (base: string): string => get(`${base}_${lang}`) || get(`${base}_${ar ? "en" : "ar"}`);
  const on = (key: string): boolean => (settings[key] ?? defaultSettings[key]) !== "false";
  const money = (n: number) => `${ar ? "" : "₪"}${Number.isInteger(n) ? n : n.toFixed(2)}${ar ? " شيكل" : ""}`;
  const zoneName = (z: Zone) => (ar ? z.nameAr : z.nameEn);

  const zones = shippingZones(settings);
  const offers = readCartOfferSettings(settings as Record<string, string>);
  const free = offers.deliveryOn ? zones.filter((z) => z.price > 0 && !isInteriorZone(z.id)).map(zoneName) : [];
  const delivery = [
    zones.map((z) => `• ${zoneName(z)}: ${z.price > 0 ? money(z.price) : ar ? "مجاني" : "free"}`).join("\n"),
    // How long it takes, in the shop's words.
    both("shipping_details").split("\n").filter((line) => /\d.*(يوم|أيام|days?)/i.test(line)).join("\n"),
    free.length
      ? ar
        ? `التوصيل مجاني إلى ${free.join(" و")} لما توصل قيمة القطع ${money(offers.deliveryOver)}.`
        : `Delivery is free to ${free.join(" and ")} when the pieces reach ${money(offers.deliveryOver)}.`
      : "",
  ];

  const days = exchangeWindowDays(settings.exchange_window_days ?? defaultSettings.exchange_window_days);
  const returns = [
    both("returns_details"),
    on("exchanges_enabled")
      ? ar
        ? `التبديل خلال ${exchangeWindowLabel(days, "ar")} من استلام المنتج، من «طلباتي».`
        : `Exchanges are within ${exchangeWindowLabel(days, "en")} of receiving the product, from "My Orders".`
      : "",
  ];

  const card = on("card_payment_enabled");
  return {
    delivery: delivery.filter(Boolean).join("\n\n"),
    visit: [both("location_address") || both("contact_address"), both("location_hours") || both("contact_hours")].filter(Boolean).join("\n"),
    returns: returns.filter(Boolean).join("\n\n"),
    payment: ar ? `الدفع عند الاستلام${card ? "، أو بالبطاقة عبر الموقع عند إتمام الطلب" : ""}.` : `Cash on delivery${card ? ", or by card online at checkout" : ""}.`,
  };
}

/** The shop's WhatsApp number, digits only ("" when none is set). */
export function whatsappNumber(settings: Settings): string {
  return String(settings.whatsapp_number || settings.contact_phone || defaultSettings.contact_phone || "").replace(/\D/g, "");
}
