import type { Express, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import { randomUUID } from "crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { api } from "@shared/routes";
import { readCartOfferSettings, type CartOfferQuote } from "@shared/cartOffers";
import { defaultSettings } from "@shared/defaultSettings";
import { saleOriginalPrice } from "@shared/orderDiscounts";
import { orderMoney } from "@shared/orderMoney";
import { sellingPrice } from "@shared/pricing";
import { pendingPayments, type InsertOrder, type InsertOrderItem, type Order, type Product } from "@shared/schema";
import {
  PICKUP_REGION, PICKUP_ADDRESS_PLACEHOLDER, PICKUP_CITY_PLACEHOLDER,
  canonicalPhone, cleanGuestEmail, generateUniquePickupCode, guestOrderToken, guestProofMatchesOrder, isGuestCheckoutEnabled, isOnlinePickupEnabled,
  validateGuestInfo, verifyGuestProof,
} from "./checkoutHelpers";
import { db } from "./db";
import { isPlaceholderEmail, sendOrderConfirmationToCustomer, sendOrderNotification } from "./email";
import { initializeLahzaTransaction, verifyLahzaTransaction } from "./lahza";
import { SITE_URL } from "./seo";
import { storage } from "./storage";
import { sendOrderConfirmationWA, sendPickupConfirmationWA } from "./whatsapp";

/* Placing an order on the website, paid when it arrives or by card. Both ways ask the same questions here:
   who she is, whether the pieces are there, and what it comes to (shared/orderMoney.ts) from the shop's own
   prices and settings. The browser says what she wants, and the total she was shown: an order that would
   cost her more than that is not placed before she has seen the new total. */

type Piece = { productId: number; quantity: number; size?: string | null; color?: string | null };
type OutOfStock = { productId: number; name: string; color?: string | null; size?: string | null; reason: string; available?: number; requested?: number };

/** Something she has to hear before the order can be placed. */
class Stop extends Error {
  constructor(readonly status: number, readonly body: { message: string } & Record<string, unknown>) {
    super(body.message);
  }
}

/** A guest has no account to hold accountable, so the orders one connection can place are capped. Only orders
 *  that went through count, and generously: a whole phone network can share one address. */
const guestOrderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skipFailedRequests: true,
  message: { message: "too_many_orders", code: "TOO_MANY_ORDERS" },
});
const limitGuests: RequestHandler = (req, res, next) => (req.isAuthenticated() ? next() : guestOrderLimiter(req, res, next));

export const allSettings = async (): Promise<Record<string, string>> => Object.fromEntries((await storage.getSiteSettings()).map((row) => [row.key, row.value]));

type Zone = { id: string; price: number; nameAr?: string; nameEn?: string };
export function shippingZones(settings: Record<string, string>): Zone[] {
  for (const raw of [settings.shipping_zones, defaultSettings.shipping_zones]) {
    try {
      const zones = JSON.parse(raw || "");
      if (Array.isArray(zones)) return zones.filter((z) => z?.id && typeof z.price === "number");
    } catch {}
  }
  return [];
}
/** What delivery costs in each zone: zone id → price. */
export async function getShippingRates(): Promise<Record<string, number>> {
  return Object.fromEntries(shippingZones(await allSettings()).map((z) => [z.id, z.price]));
}

/** What the shop does not have of these pieces, one by one. */
export function checkStockForItems(items: Piece[], products: Map<number, Product>): OutOfStock[] {
  const missing: OutOfStock[] = [];
  for (const item of items) {
    const product = products.get(item.productId);
    const say = (reason: string, available?: number) =>
      missing.push({ productId: item.productId, name: product?.name ?? `Product #${item.productId}`, color: item.color, size: item.size, reason, ...(available === undefined ? {} : { available, requested: item.quantity }) });
    if (!product) {
      say("not_found");
      continue;
    }
    const variants = (product.colorVariants || []) as { name: string; sizeInventory?: Record<string, number> }[];
    let sizes = (product.sizeInventory || {}) as Record<string, number>;
    if (variants.length > 0) {
      const variant = variants.find((v) => v.name === item.color);
      if (!variant) {
        say(item.color ? "color_unavailable" : "color_required");
        continue;
      }
      sizes = variant.sizeInventory || {};
    }
    let there = variants.length > 0 ? 0 : product.stockQuantity;
    if (Object.keys(sizes).length > 0 && (item.size || variants.length > 0)) {
      if (!item.size || sizes[item.size] === undefined) {
        say(item.size ? "size_unavailable" : "size_required");
        continue;
      }
      there = sizes[item.size];
    }
    if (there < item.quantity) say(there <= 0 ? "sold_out" : "insufficient_stock", Math.max(0, there));
  }
  return missing;
}

async function productsOf(items: { productId: number }[]): Promise<Map<number, Product>> {
  const found = new Map<number, Product>();
  for (const id of Array.from(new Set(items.map((it) => it.productId)))) {
    const product = await storage.getProduct(id);
    if (product) found.set(id, product);
  }
  return found;
}

/** Written into the order's notes so whoever packs it sees the offer (above all the free gift). */
function offerNote(offer: CartOfferQuote, giftText: string): string {
  if (offer.applied === "gift") return `[عرض السلة: ${giftText} — أضيفوها مع الطلب]`;
  if (offer.applied === "delivery") return `[عرض السلة: خصم توصيل ₪${offer.shippingDiscount.toFixed(2)}]`;
  return offer.applied === "bundle" ? `[عرض السلة: خصم الكمية ₪${offer.bundleDiscount.toFixed(2)}]` : "";
}
/** Her own notes, and the shop's. A line of the shop's typed into hers is dropped, so nobody can fake a gift,
 *  a discount or a payment for whoever packs the order. */
const withOfferNote = (notes: string | null | undefined, note: string) =>
  [(notes || "").replace(/\[(?:عرض السلة|مدفوع بالبطاقة)[^\]]*\]/g, "").trim().slice(0, 2000), note].filter(Boolean).join("\n") || null;

const orNull = (amount: number) => (amount > 0 ? amount.toFixed(2) : null);

type Read = { row: InsertOrder; items: Omit<InsertOrderItem, "orderId">[]; email: string | null };

/** Reads an order she wants to place and works out what it really comes to, or stops with what is in the way. */
async function readOrder(req: Request, pay: "cash" | "card"): Promise<Read> {
  const input = api.orders.create.input.parse(req.body);
  const form = input.order;
  // A guest orders without an account when the shop allows it.
  const me = req.isAuthenticated() ? (req.user as { id: number }) : null, isGuest = !me;
  if (isGuest && !(await isGuestCheckoutEnabled())) throw new Stop(401, { message: "sign_in_required", code: "SIGN_IN_REQUIRED" });
  const settings = await allSettings();
  if (pay === "card" && settings.card_payment_enabled === "false") throw new Stop(400, { message: "card_unavailable", code: "CARD_DISABLED" });
  // Collecting it from the shop is for orders paid online.
  const pickup = form.deliveryMethod === "pickup";
  if (pickup && pay === "cash") throw new Stop(400, { message: "pickup_requires_online_payment", code: "PICKUP_ONLINE_ONLY" });
  if (pickup && !(await isOnlinePickupEnabled())) throw new Stop(400, { message: "pickup_unavailable", code: "PICKUP_DISABLED" });

  // "+970 52…" is really "+972 52…": the numbers are kept the way they can be called.
  const phone = canonicalPhone(form.phone) ?? form.phone.trim();
  const phone2 = form.phone2 ? canonicalPhone(form.phone2) ?? form.phone2.trim() : null;
  const wrong = validateGuestInfo({ ...form, phone }, pickup ? "pickup" : "delivery");
  if (wrong) throw new Stop(400, { message: wrong, code: "GUEST_INFO_INVALID" });
  let guestEmail: string | null = null;
  if (isGuest) {
    // Codes and points belong to accounts.
    if (form.discountCode || Number(input.useCredit) > 0) throw new Stop(400, { message: "guest_discount_not_allowed", code: "GUEST_NO_DISCOUNT" });
    // She confirmed this very phone (by SMS) or email (by a code) before.
    const proof = verifyGuestProof(input.guestProof);
    if (!proof) throw new Stop(400, { message: "guest_verification_required", code: "GUEST_VERIFY_REQUIRED" });
    if (!guestProofMatchesOrder(proof, { phone, guestEmail: form.guestEmail })) throw new Stop(400, { message: "guest_verification_mismatch", code: "GUEST_VERIFY_MISMATCH" });
    guestEmail = proof.channel === "email" ? proof.target : cleanGuestEmail(form.guestEmail);
  }

  const zone = pickup ? undefined : shippingZones(settings).find((z) => z.id === form.shippingRegion);
  if (!pickup && !zone) throw new Stop(400, { message: "region_required", code: "REGION_REQUIRED" });

  // One line for each piece, however the cart sent them.
  const lines = new Map<string, Piece>();
  for (const it of input.items) {
    const key = JSON.stringify([it.productId, it.color || null, it.size || null]);
    const line = lines.get(key);
    if (line) line.quantity += it.quantity;
    else lines.set(key, { productId: it.productId, quantity: it.quantity, size: it.size || null, color: it.color || null });
  }
  const pieces = Array.from(lines.values());
  const products = await productsOf(pieces);
  const outOfStock = checkStockForItems(pieces, products);
  if (outOfStock.length > 0) throw new Stop(400, { message: "Some items are sold out", code: "OUT_OF_STOCK", outOfStock });

  const customer = me ? await storage.getUser(me.id) : undefined;
  const typed = form.discountCode?.trim();
  const code = typed ? await storage.validateDiscountCode(typed.toUpperCase()) : undefined;
  if (code?.maxUsesPerUser && customer && (await storage.discountUses(code.code, customer.id)) >= code.maxUsesPerUser) throw new Stop(400, { message: "already_used_by_user" });
  const credit = Math.min(input.useCredit || 0, Number(customer?.credit || 0));

  const offers = readCartOfferSettings(settings);
  const sums = orderMoney({
    lines: pieces.map((it) => ({ product: products.get(it.productId)!, quantity: it.quantity })),
    code, offers, region: zone?.id, shipping: zone?.price ?? 0, pickup, chosen: input.cartOffer, credit,
  });
  if (input.expectedTotal != null && sums.total - input.expectedTotal > 0.009) {
    throw new Stop(409, { message: "total_changed", code: "TOTAL_CHANGED", total: sums.total, codeEnded: !!typed && !code });
  }

  return {
    row: {
      userId: customer?.id ?? null,
      fullName: form.fullName.trim(),
      phone,
      phone2,
      // The columns are required: an order she collects says so there.
      address: pickup ? PICKUP_ADDRESS_PLACEHOLDER : form.address!.trim(),
      city: pickup ? PICKUP_CITY_PLACEHOLDER : form.city!.trim(),
      notes: withOfferNote(form.notes, offerNote(sums.offer, offers.giftTextAr)),
      guestEmail,
      clientRef: pay === "cash" ? input.clientRef || null : null,
      status: "Pending",
      // Nothing left to pay by card: her points covered all of it.
      paymentMethod: pay === "cash" ? "Cash on delivery" : sums.total < 0.01 ? "Points" : "Card (Lahza)",
      deliveryMethod: pickup ? "pickup" : "delivery",
      shippingRegion: pickup ? PICKUP_REGION : zone!.id,
      totalAmount: sums.total.toFixed(2),
      shippingCost: sums.shipping.toFixed(2),
      discountCode: code?.code ?? null,
      discountAmount: orNull(sums.discount),
      creditUsed: orNull(sums.credit),
      // The offer is kept on the order itself, so the admin sees what it took off. "none" marks an order that
      // got no offer, so its notes are never read for one.
      cartOffer: sums.offer.applied ?? "none",
      shippingDiscount: orNull(sums.offer.shippingDiscount),
      bundleDiscount: orNull(sums.bundleDiscount),
    },
    items: pieces.map((it) => {
      const product = products.get(it.productId)!;
      return { productId: it.productId, quantity: it.quantity, size: it.size, color: it.color, price: String(sellingPrice(product)), originalPrice: saleOriginalPrice(product) };
    }),
    // Where her receipt goes: her account's email, or the one a guest left.
    email: customer?.email && !isPlaceholderEmail(customer.email) ? customer.email : guestEmail,
  };
}

/** What she typed fills in the empty places of her account. */
async function rememberDetails(order: Order) {
  const customer = order.userId ? await storage.getUser(order.userId) : undefined;
  if (!customer) return;
  const pickup = order.deliveryMethod === "pickup";
  const empty = {
    ...(customer.fullName ? {} : { fullName: order.fullName }),
    ...(customer.phone ? {} : { phone: order.phone }),
    ...(customer.address || pickup ? {} : { address: order.address }),
  };
  if (Object.keys(empty).length > 0) await storage.updateUser(customer.id, empty);
}

/** After an order was made: what she bought leaves her account's cart, the shop hears about it, and she gets her
 *  receipt by email and on WhatsApp.
 *  Whatever goes wrong here, the order stands. */
async function orderPlaced(order: Order, items: Read["items"], email: string | null) {
  try {
    const pickup = order.deliveryMethod === "pickup", cash = /^cash/i.test(order.paymentMethod);
    if (order.userId) {
      for (const it of items) await storage.removeCartItem(order.userId, it.productId, it.size, it.color);
      await rememberDetails(order);
    }
    const products = await productsOf(items);
    const lines = items.map((it) => ({ ...it, name: products.get(it.productId)?.name || `Product #${it.productId}` }));
    sendOrderNotification({
      orderId: order.id, customerName: order.fullName, phone: order.phone, address: order.address, city: order.city, totalAmount: order.totalAmount,
      paymentMethod: pickup ? `${order.paymentMethod} — استلام من المتجر / PICKUP · ${order.pickupCode}` : order.paymentMethod,
      items: lines,
    }).catch(console.error);
    const settings = await allSettings();
    if (email) {
      const zone = pickup ? undefined : shippingZones(settings).find((z) => z.id === order.shippingRegion);
      sendOrderConfirmationToCustomer(email, order, lines, pickup ? null : zone?.nameAr || order.shippingRegion || "").catch(console.error);
    }
    // A guest confirmed her phone or email just now, so she gets no WhatsApp message.
    if (!order.userId) return;
    if (pickup && order.pickupCode) {
      sendPickupConfirmationWA(order.phone, { customerName: order.fullName, orderId: order.id, totalAmount: order.totalAmount, pickupCode: order.pickupCode, link: `${SITE_URL}/order-confirmation/${order.id}` }).catch(console.error);
    } else if (cash && settings.checkout_whatsapp_enabled !== "false") {
      sendOrderConfirmationWA(order.phone, { customerName: order.fullName, orderId: order.id, totalAmount: order.totalAmount, items: lines.map((it) => ({ name: it.name, quantity: it.quantity })) }).catch(console.error);
    }
  } catch (err) {
    console.error(`[order #${order.id}] after placing it:`, err);
  }
}

/** Places the order she asked for. When something went between reading and placing it (the last pair, the code's
 *  last use), it is read once more, and she hears exactly what changed. */
async function placeNow(req: Request, pay: "cash" | "card", first?: Read): Promise<Order> {
  for (let again = false; ; again = true) {
    const { row, items, email } = !again && first ? first : await readOrder(req, pay);
    // Read again, and her points no longer cover all of it: now there is something to pay.
    if (pay === "card" && row.paymentMethod !== "Points") throw new Stop(409, { message: "total_changed", code: "TOTAL_CHANGED", total: Number(row.totalAmount) });
    try {
      const pickupCode = row.deliveryMethod === "pickup" ? await generateUniquePickupCode() : null;
      const order = await storage.createOrder({ ...row, pickupCode }, items);
      await orderPlaced(order, items, email);
      return order;
    } catch (err: any) {
      if (again || !/^(STOCK_ERROR|CODE_ENDED|CREDIT_CHANGED)/.test(err?.message || "")) throw err;
    }
  }
}

function answerError(res: Response, err: any, where: string) {
  if (err instanceof Stop) return res.status(err.status).json(err.body);
  if (err instanceof z.ZodError) return res.status(400).json({ message: "Validation error" });
  if (err?.message === "CODE_USED") return res.status(400).json({ message: "already_used_by_user" });
  console.error(`[${where}] error:`, err);
  return res.status(500).json({ message: "order_failed" });
}

/* ── Card payments (Lahza) ──────────────────────────────────────────────────────────────────
   What she is about to buy is kept in pending_payments until the money arrives. Her order is made when she
   comes back from the bank's page, and if she never does (she closed it, the server was restarting), by the
   check below. A payment makes one order (storage.createPaidOrder). */

/** The gateway has not decided yet. */
const UNDECIDED = new Set(["pending", "processing", "ongoing", "queued"]);

async function settlePayment(reference: string): Promise<Order | "unknown" | "waiting" | "failed"> {
  const [payment] = await db.select().from(pendingPayments).where(eq(pendingPayments.reference, reference));
  if (!payment) return "unknown";
  if (payment.orderId) return (await storage.getOrder(payment.orderId))?.order ?? "unknown";
  const { status } = await verifyLahzaTransaction(reference);
  if (status !== "success") return UNDECIDED.has(status) ? "waiting" : "failed";
  const { row, items, email } = payment.data as Read;
  const made = await storage.createPaidOrder(reference, { ...row, pickupCode: row.deliveryMethod === "pickup" ? await generateUniquePickupCode() : null }, items);
  if (!made) return "unknown";
  if (made.created) await orderPlaced(made.order, items, email);
  return made.order;
}

/** Asks about the payments of the last hours that never came back, and forgets what nobody paid for in a week. */
async function checkOpenPayments(hours: number) {
  try {
    const open = await db.select({ reference: pendingPayments.reference }).from(pendingPayments)
      .where(and(isNull(pendingPayments.orderId), sql`${pendingPayments.createdAt} BETWEEN NOW() - make_interval(hours => ${hours}) AND NOW() - INTERVAL '5 minutes'`))
      .orderBy(pendingPayments.createdAt).limit(100);
    for (const { reference } of open) {
      const result = await settlePayment(reference).catch((err) => { console.error(`[payments] ${reference}:`, err?.message ?? err); return "waiting" as const; });
      if (typeof result === "object") console.log(`[payments] ${reference} was paid without her coming back: order #${result.id}`);
    }
    await db.delete(pendingPayments).where(and(isNull(pendingPayments.orderId), sql`${pendingPayments.createdAt} < NOW() - INTERVAL '7 days'`));
  } catch (err) {
    console.error("[payments] check failed:", err);
  }
}

export function registerCheckoutRoutes(app: Express) {
  app.post("/api/cart/validate", async (req, res) => {
    try {
      const { items } = z.object({ items: api.orders.create.input.shape.items }).parse(req.body);
      const outOfStock = checkStockForItems(items, await productsOf(items));
      res.json({ valid: outOfStock.length === 0, outOfStock });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: "Invalid items" });
      console.error(err);
      res.status(500).json({ message: "Validation error" });
    }
  });

  /** A guest's order is hers by the token in its link: she has no account to look it up in. */
  const tokenOf = (order: Order) => (order.userId == null ? { guestToken: guestOrderToken(order.id) } : {});

  app.post(api.orders.create.path, limitGuests, async (req, res) => {
    const answer = (order: Order) => res.status(201).json({ ...order, ...tokenOf(order) });
    const ref = typeof req.body?.clientRef === "string" ? req.body.clientRef : "";
    // Sent again because the first answer never reached her: it is the same order.
    const placed = async () => (ref ? storage.getOrderByClientRef(ref) : undefined);
    try {
      const before = await placed();
      answer(before ?? (await placeNow(req, "cash")));
    } catch (err) {
      // Both tries arrived at once, and the other one was first.
      const made = await placed().catch(() => undefined);
      if (made) answer(made);
      else answerError(res, err, "POST /api/orders");
    }
  });

  app.post("/api/lahza/create-checkout", limitGuests, async (req, res) => {
    try {
      const read = await readOrder(req, "card");
      // Her points paid for all of it: there is nothing to send her to the bank for.
      if (read.row.paymentMethod === "Points") {
        const order = await placeNow(req, "card", read);
        return res.json({ order: { id: order.id }, ...tokenOf(order) });
      }
      const reference = `LUC-${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
      const host = req.get("host") || "";
      // An address with a port is the test server, which has no certificate.
      const base = `${req.secure || !/:\d+$/.test(host) ? "https" : "http"}://${host}`;
      const payment = await initializeLahzaTransaction({
        email: read.email ?? `${read.row.userId ? `user${read.row.userId}` : `guest-${reference.slice(-10)}`}@lucerneboutique.com`,
        amount: Number(read.row.totalAmount),
        reference,
        callback_url: `${base}/checkout/success?reference=${reference}`,
      });
      await db.insert(pendingPayments).values({ reference, data: read });
      res.json({ url: payment.authorization_url, reference });
    } catch (err) {
      answerError(res, err, "POST /api/lahza/create-checkout");
    }
  });

  app.get("/api/lahza/verify", async (req, res) => {
    try {
      const reference = typeof req.query.reference === "string" ? req.query.reference : "";
      const result = reference ? await settlePayment(reference) : "unknown";
      if (result === "unknown") return res.status(404).json({ message: "payment_unknown" });
      if (result === "failed") return res.status(400).json({ message: "payment_not_completed" });
      if (result === "waiting") return res.status(202).json({ message: "payment_waiting" });
      res.json({ order: { id: result.id }, ...tokenOf(result) });
    } catch (err) {
      console.error("[GET /api/lahza/verify] error:", err);
      res.status(500).json({ message: "payment_waiting" });
    }
  });

  if (process.env.LAHZA_SECRET_KEY) {
    setTimeout(() => checkOpenPayments(72), 60 * 1000).unref();
    setInterval(() => checkOpenPayments(3), 10 * 60 * 1000).unref();
  }
}
