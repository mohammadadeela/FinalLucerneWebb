import type { Express, Request } from "express";
import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { z } from "zod";
import { posWithdrawals } from "@shared/schema";
import { mayCancelWithdrawal, withdrawalAmount } from "@shared/withdrawals";
import { db } from "./db";
import { storage } from "./storage";

/* Cash taken out of the till's drawer (the rules: shared/withdrawals.ts). An employee or an admin writes one
   down at the till, with no connection too: it is sent later with the time it was taken. */

type Staff = { id: number; role: string; fullName?: string | null; username?: string | null; email?: string | null };
const isStaff = (user: any): user is Staff => !!user && ["admin", "employee"].includes(user.role);
const staffOf = (req: Request): Staff | null => (req.isAuthenticated() && isStaff(req.user) ? req.user : null);

/** `nameOf`: the name an account is known by at the till. */
export function registerWithdrawalRoutes(app: Express, nameOf: (user: Staff) => string) {
  app.get("/api/pos/withdrawals", async (req, res) => {
    const me = staffOf(req);
    if (!me) return res.status(401).json({ message: "Unauthorized" });
    // An employee counts today's drawer (and after midnight last night's); the admin looks back as far as he likes.
    const recent = me.role === "admin" ? undefined : gte(posWithdrawals.createdAt, new Date(Date.now() - 36 * 60 * 60 * 1000));
    res.json(await db.select().from(posWithdrawals).where(recent).orderBy(desc(posWithdrawals.createdAt), desc(posWithdrawals.id)));
  });

  app.post("/api/pos/withdrawals", async (req, res) => {
    const me = staffOf(req);
    if (!me) return res.status(401).json({ message: "Unauthorized" });
    const body = z.object({
      amount: z.union([z.number(), z.string().max(20)]),
      reason: z.string().max(500).nullish(),
      clientRef: z.string().regex(/^[A-Za-z0-9._:-]{8,80}$/),
      // Taken with no connection: when, and by whom.
      takenAt: z.string().max(40).optional(),
      byId: z.number().int().positive().optional(),
    }).safeParse(req.body);
    const amount = body.success ? withdrawalAmount(body.data.amount) : null;
    if (!body.success || amount === null) return res.status(400).json({ message: "withdrawal_invalid" });
    const { clientRef, takenAt, byId } = body.data;

    let by = me;
    if (byId && byId !== me.id) {
      const claimed = await storage.getUser(byId);
      if (isStaff(claimed)) by = claimed;
    }
    const at = takenAt ? new Date(takenAt).getTime() : NaN, now = Date.now(), day = 24 * 60 * 60 * 1000;
    const [made] = await db.insert(posWithdrawals).values({
      amount: amount.toFixed(2),
      reason: (body.data.reason ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || null,
      byId: by.id, byName: nameOf(by), byRole: by.role, clientRef,
      // A time that can't be is not taken from the till's clock.
      ...(at <= now + 5 * 60 * 1000 && at >= now - 45 * day ? { createdAt: new Date(at) } : {}),
    }).onConflictDoNothing({ target: posWithdrawals.clientRef }).returning();
    if (made) return res.status(201).json(made);
    // Sent before, and the answer was lost on the way.
    const [there] = await db.select().from(posWithdrawals).where(eq(posWithdrawals.clientRef, clientRef));
    res.json(there);
  });

  app.post("/api/pos/withdrawals/:id/cancel", async (req, res) => {
    const me = staffOf(req);
    if (!me) return res.status(401).json({ message: "Unauthorized" });
    const id = Number(req.params.id);
    const [row] = Number.isInteger(id) && id > 0 ? await db.select().from(posWithdrawals).where(eq(posWithdrawals.id, id)) : [];
    if (!row) return res.status(404).json({ message: "withdrawal_not_found" });
    // Cancelled already (pressed twice, or from another till): that is what was asked for.
    if (row.cancelledAt) return res.json(row);
    if (!mayCancelWithdrawal(row, me)) return res.status(403).json({ message: "withdrawal_admin_only" });
    const [done] = await db.update(posWithdrawals).set({ cancelledAt: new Date(), cancelledBy: nameOf(me) }).where(and(eq(posWithdrawals.id, id), isNull(posWithdrawals.cancelledAt))).returning();
    res.json(done ?? row);
  });
}
