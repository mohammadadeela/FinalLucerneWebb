import type { Express } from "express";
import { storage } from "./storage";
import { allSettings, shippingZones } from "./checkout";
import { orderSlipPaper } from "./orderSlipPaper";
import { slipPhoto } from "./slipPhoto";

/** The paper of an order as it is now, ready to print. Null when there is no such order. */
export async function orderPaper(id: number): Promise<string | null> {
  const found = await storage.getOrder(id);
  if (!found) return null;
  const { order, items } = found;
  const zone = shippingZones(await allSettings()).find((z) => z.id === order.shippingRegion);
  return orderSlipPaper({
    ...order,
    zone: zone?.nameAr,
    items: await Promise.all(items.map(async (item) => {
      const color = item.product?.colorVariants?.find((v) => v.name === item.color);
      return {
        ...item,
        number: item.productId,
        name: item.product?.name || "منتج محذوف",
        brand: item.product?.brand,
        barcode: color?.barcode?.trim() || item.product?.barcode,
        photo: await slipPhoto(color?.mainImage || color?.images?.[0] || item.product?.mainImage),
      };
    })),
  });
}

/** For the print button beside an order on the orders page. */
export function registerOrderPaperRoute(app: Express) {
  app.get("/api/orders/:id/paper", async (req, res) => {
    if (!req.isAuthenticated() || (req.user as any).role !== "admin") return res.status(401).json({ message: "Unauthorized" });
    const id = Number(req.params.id);
    try {
      const paper = Number.isInteger(id) && id > 0 ? await orderPaper(id) : null;
      if (!paper) return res.status(404).json({ message: "Order not found" });
      res.json({ paper });
    } catch (err) {
      console.error(`[order #${id}] its paper:`, err);
      res.status(500).json({ message: "paper_failed" });
    }
  });
}
