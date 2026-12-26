import { format } from "date-fns";
import { invoicePaid, isDeliverySale, isPosCancelled, laterMoves, posMethod, posSale } from "@shared/posMath";
import { standingReturns } from "@shared/posReturn";
import type { Withdrawal } from "@shared/withdrawals";

/* A day at the till, on paper.

   - `daySummary` adds the day up: what was sold and stayed sold, how it was paid, and the cash that
     should be in the drawer. Money that is still with the courier is not in it, and a return or a
     swap's difference on an invoice of an earlier day is: it left (or entered) the drawer today. Cash that
     was taken out of the drawer (shared/withdrawals.ts) is off it.
   - `daySummaryPapers` is the slip. The admin's is the sums; the cash count («جرد الصندوق») also lists the day's
     money line by line: every invoice, what came back, what was swapped, and the cash that was taken out.
   Either can be about one department (the shoes, or everything else): an invoice with pieces of both gives
   each its own share of the money. What an invoice is worth comes from shared/posMath.ts, as everywhere else. */

type Money = { cash: number; card: number; count: number };
export type SlipInvoice = {
  number: string;
  at: Date;
  method: "cash" | "card" | "split";
  delivery: boolean;
  /** Saved on this device with no connection, and not uploaded yet. */
  waiting: boolean;
  cashier: string;
  total: number;
  cash: number;
  card: number;
};
export type DaySummary = {
  day: string;
  invoices: SlipInvoice[];
  pieces: number;
  discount: number;
  total: number;
  cashOnly: Money;
  cardOnly: Money;
  split: Money;
  delivery: Money;
  /** On invoices of earlier days. */
  returnsBefore: Money;
  swapsBefore: Money;
  /** Invoices of today that came back whole, their money given back another way than it was paid: the
      machine still has it and the drawer is short of it, or the other way round (cash = minus card). */
  otherWay: Money;
  /** Cash that was taken out of the drawer today, in the order it was. */
  withdrawals: { at: Date; name: string; reason: string; amount: number }[];
  withdrawn: number;
  /** Cash that should be in the drawer from the day (the float it started with is not counted). */
  drawer: number;
  /** What went through the card machine. */
  machine: number;
  /** Who sold, when more than one did. */
  cashiers: { name: string; invoices: number; cash: number; card: number }[];
  /** Pieces that came back today, whatever day they were sold. */
  returned: { number: string; today: boolean; amount: number }[];
  swapped: { from: SwapSide; to: SwapSide[]; difference: number }[];
};
type SwapSide = { id: number; size: string; color: string; quantity: number };

/** A sale saved on this device while there was no connection (see offline-pos.ts). */
type WaitingSale = { clientRef?: string; status: string; offlineNumber: string; soldAt: string; sellerName?: string; payload: any };
type TakenOut = Pick<Withdrawal, "amount" | "reason" | "byName" | "createdAt" | "cancelledAt">;

const none = (): Money => ({ cash: 0, card: 0, count: 0 });
const dayOf = (raw: unknown): string => {
  const d = new Date(String(raw ?? ""));
  return Number.isNaN(d.getTime()) ? "" : format(d, "yyyy-MM-dd");
};
const soldAt = (order: any) => order?.createdAt ?? order?.created_at;

/** `inScope`: the products of the department it is about (left out: all of them; the drawer is one for all, so what was
    taken out of it goes with those). */
export function daySummary(orders: any[], waiting: WaitingSale[] = [], now = new Date(), taken: TakenOut[] = [], inScope: (productId: number) => boolean = () => true): DaySummary {
  const day = format(now, "yyyy-MM-dd");
  const uploaded = new Set(orders.map((o) => o?.clientRef ?? o?.client_ref).filter(Boolean));
  const all = [
    ...orders,
    // Sold already, with its money in the drawer: it counts before it reaches the server (and once, when it just did).
    ...waiting.filter((s) => s.status !== "synced" && !uploaded.has(s.clientRef)).map((s) => ({ ...s.payload, id: s.offlineNumber, createdAt: s.soldAt, sellerName: s.sellerName, waiting: true })),
  ];
  const today = all.filter((o) => dayOf(soldAt(o)) === day);
  const sum: DaySummary = {
    day, invoices: [], pieces: 0, discount: 0, total: 0, cashOnly: none(), cardOnly: none(), split: none(), delivery: none(),
    returnsBefore: none(), swapsBefore: none(), otherWay: none(), withdrawals: [], withdrawn: 0, drawer: 0, machine: 0, cashiers: [], returned: [], swapped: [],
  };
  const cashiers = new Map<string, DaySummary["cashiers"][number]>();
  for (const order of today) {
    const sale = posSale(order);
    const mine = sale.lines.filter((l) => inScope(l.productId));
    if (sale.cancelled || (mine.length === 0 && (sale.lines.length > 0 || !inScope(0)))) continue;
    const net = mine.reduce((s, l) => s + l.net, 0), gross = mine.reduce((s, l) => s + l.out * l.price, 0);
    const share = mine.length === sale.lines.length ? 1 : sale.net > 0 ? net / sale.net : 0;
    const kept = sale.kept * share, keptCash = sale.keptCash * share, keptCard = sale.keptCard * share;
    const method = posMethod(order), delivery = isDeliverySale(order);
    const cashier = String(order.sellerName ?? order.seller_name ?? "").trim();
    const discount = Math.max(0, gross - net);
    sum.invoices.push({
      number: typeof order.id === "string" ? order.id : `#${order.id}`, at: new Date(soldAt(order)), method, delivery, waiting: !!order.waiting, cashier,
      total: kept, cash: keptCash, card: keptCard,
    });
    sum.pieces += mine.reduce((s, l) => s + l.out, 0);
    sum.discount += discount;
    sum.total += kept;
    for (const group of [method === "cash" ? sum.cashOnly : method === "card" ? sum.cardOnly : sum.split, ...(delivery ? [sum.delivery] : [])]) {
      group.cash += keptCash;
      group.card += keptCard;
      group.count += 1;
    }
    const seller = cashiers.get(cashier) ?? { name: cashier, invoices: 0, cash: 0, card: 0 };
    seller.invoices += 1;
    seller.cash += delivery ? 0 : keptCash;
    seller.card += keptCard;
    cashiers.set(cashier, seller);
  }
  sum.invoices.sort((a, b) => a.at.getTime() - b.at.getTime());
  if (cashiers.size > 1) sum.cashiers = [...cashiers.values()].sort((a, b) => b.invoices - a.invoices);

  for (const order of all) {
    const before = dayOf(soldAt(order)) < day, number = `#${order.id}`;
    if (before) {
      for (const move of laterMoves(order)) {
        const part = move.products.reduce((s, p) => s + (inScope(p.id) ? p.part : 0), 0);
        if (dayOf(move.at) !== day || part <= 0) continue;
        const group = move.kind === "return" ? sum.returnsBefore : sum.swapsBefore;
        group.cash += move.cash * part;
        group.card += move.card * part;
        group.count += 1;
      }
    }
    for (const event of standingReturns(order)) {
      const items = event.items.filter((it) => inScope(it.productId));
      if (dayOf(event.at) !== day || items.length === 0) continue;
      const worth = (list: typeof items) => list.reduce((s, it) => s + (parseFloat(it.price) || 0) * it.quantity, 0);
      const part = items.length === event.items.length ? 1 : worth(event.items) > 0 ? worth(items) / worth(event.items) : 0;
      if (event.whole && !before && event.card != null && !isDeliverySale(order)) {
        const paid = invoicePaid(order), total = paid.cash + paid.card;
        const card = part * ((total > 0 ? (paid.card / total) * (parseFloat(event.amount) || 0) : 0) - (parseFloat(event.card) || 0));
        if (Math.abs(card) > 0.005) {
          sum.otherWay.card += card;
          sum.otherWay.cash -= card;
          sum.otherWay.count += 1;
        }
      }
      sum.returned.push({
        number, today: !before, amount: isDeliverySale(order) ? 0 : part * (parseFloat(event.amount) || 0),
      });
    }
    if (isPosCancelled(order)) continue;
    for (const swap of Array.isArray(order.swapHistory) ? order.swapHistory : []) {
      if (dayOf(swap?.swappedAt) !== day || !inScope(Number(swap.from?.productId) || 0)) continue;
      // Of several pieces swapped together, one may have nothing in its place.
      const to = Array.isArray(swap.toItems) && swap.toItems.length ? swap.toItems : [swap.to].filter(Boolean);
      const side = (it: any, quantity: unknown): SwapSide => ({ id: Number(it?.productId) || 0, size: String(it?.size || ""), color: String(it?.color || ""), quantity: Number(quantity) || 1 });
      sum.swapped.push({ from: side(swap.from, swap.quantity), to: to.map((it: any) => side(it, it?.quantity ?? swap.quantity)), difference: parseFloat(swap.priceDifference) || 0 });
    }
  }
  sum.withdrawals = taken
    .filter((w) => !w.cancelledAt && dayOf(w.createdAt instanceof Date ? w.createdAt.toISOString() : w.createdAt) === day)
    .map((w) => ({ at: new Date(w.createdAt!), name: String(w.byName ?? "").trim(), reason: String(w.reason ?? "").trim(), amount: parseFloat(w.amount) || 0 }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  sum.withdrawn = sum.withdrawals.reduce((s, w) => s + w.amount, 0);
  const cash = sum.cashOnly.cash + sum.split.cash, card = sum.cardOnly.card + sum.split.card;
  sum.drawer = cash - sum.delivery.cash + sum.returnsBefore.cash + sum.swapsBefore.cash + sum.otherWay.cash - sum.withdrawn;
  sum.machine = card + sum.returnsBefore.card + sum.swapsBefore.card + sum.otherWay.card;
  return sum;
}

/** Whether anything happened at the till that day. */
export const dayIsEmpty = (sum: DaySummary) => sum.invoices.length + sum.returned.length + sum.swapped.length + sum.withdrawals.length === 0;

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** One paper of the slip holds about a metre and a half: printer drivers refuse a page of more than three. */
const LINES_ON_A_PAPER = 260;

/**
 * The slip for the till's printer (80 mm). `detail`: the day's money line by line too. It is one paper; on a
 * very long day the lines go on over the next ones. `offline`: printed with no connection, from what this till has.
 */
export function daySummaryPapers(sum: DaySummary, { ar, detail, department = "", printedBy, offline = false, linesOnPaper = LINES_ON_A_PAPER }: { ar: boolean; detail: boolean; department?: string; printedBy?: string; offline?: boolean; linesOnPaper?: number }): string[] {
  const t = (a: string, e: string) => (ar ? a : e);
  const ltr = (v: string) => `<span class="n">${v}</span>`;
  const money = (n: number) => ltr(`${n < -0.004 ? "- " : ""}₪${Math.abs(n).toFixed(2)}`);
  const signed = (n: number) => ltr(`${n < 0 ? "- " : "+ "}₪${Math.abs(n).toFixed(2)}`);
  const row = (label: string, value: string, look = "row") => `<div class="${look}"><span>${label}</span><span>${value}</span></div>`;
  const cash = sum.cashOnly.cash + sum.split.cash, card = sum.cardOnly.card + sum.split.card;
  const cardBefore = sum.returnsBefore.card + sum.swapsBefore.card;
  const paid = { cash: t("نقدي", "Cash"), card: t("بطاقة", "Card"), split: t("نقدي + بطاقة", "Cash + card") };
  const title = [detail ? t("جرد الصندوق", "Cash count") : t("ملخص اليوم", "Daily summary"), department].filter(Boolean).join(" · ");
  /** One line of the detail: what it is, a word about it, its money. */
  const entry = (what: (string | false | undefined)[], amount: string, word = "", more = "") => `<div class="entry"><div class="line"><span>${what.filter(Boolean).join(" · ")}</span><span>${word}</span><span>${amount}</span></div>${more ? `<div class="more">${more}</div>` : ""}</div>`;
  const hour = (at: Date) => ltr(format(at, "HH:mm"));

  /** The products by their numbers: "#2 ← #58". Of one product, what changed in it: "#2 (36 ← 37)". */
  const swapText = ({ from, to }: DaySummary["swapped"][number]) => {
    const arrow = t("←", "→"), times = (n: number) => (n > 1 ? ` ${ltr(`×${n}`)}` : ""), number = (p: SwapSide) => `${ltr(`#${p.id}`)}${times(p.quantity)}`;
    if (!to.length || to.some((p) => p.id !== from.id)) return `${number(from)} ${arrow} ${to.map(number).join(" + ") || "—"}`;
    const sizes = to.some((p) => p.size !== from.size), colors = to.some((p) => p.color !== from.color);
    const changed = (p: SwapSide) => [sizes && p.size ? ltr(esc(p.size)) : "", colors ? esc(p.color) : ""].filter(Boolean).join(" ") + (to.length > 1 && p !== from ? times(p.quantity) : "");
    return `${number(from)} (${changed(from)} ${arrow} ${to.map(changed).join(" + ")})`;
  };

  const invoice = (o: SlipInvoice) => entry(
    [ltr(esc(o.number)), hour(o.at), sum.cashiers.length > 0 && esc(o.cashier)], money(o.total), o.delivery ? t("توصيل", "Delivery") : paid[o.method],
    o.method === "split" ? `${paid.cash} ${money(o.cash)} · ${paid.card} ${money(o.card)}` : "",
  );

  // The detail, cut where a paper is full.
  const papers: string[][] = [[]];
  let lines = 45;
  const add = (html: string, height: number) => {
    if (lines + height > linesOnPaper) {
      papers.push([]);
      lines = 10;
    }
    papers[papers.length - 1].push(html);
    lines += height;
  };
  const part = <T,>(name: string, items: T[], show: (item: T) => string, height: (item: T) => number) =>
    items.forEach((item, i) => add((i ? "" : `<div class="part">${name}</div>`) + show(item), height(item) + (i ? 0 : 2)));
  if (detail) {
    part(t("حسب الكاشير", "By cashier"), sum.cashiers, (c) => row(`${esc(c.name || t("بدون اسم", "No name"))} (${ltr(String(c.invoices))})`, `${paid.cash} ${money(c.cash)}${c.card ? ` · ${paid.card} ${money(c.card)}` : ""}`, "subrow wide"), () => 1.5);
    part(t("السحوبات", "Taken out of the drawer"), sum.withdrawals, (w) => entry([hour(w.at), esc(w.name), esc(w.reason)], money(w.amount)), (w) => (w.reason.length > 20 ? 2.6 : 1.4));
    part(t("فواتير اليوم", "Today's invoices"), sum.invoices, invoice, (o) => (o.method === "split" ? 2.6 : 1.4));
    part(t("مرتجعات اليوم", "Came back today"), sum.returned, (r) => entry([ltr(esc(r.number)), !r.today && t("من يوم سابق", "of an earlier day")], r.amount ? signed(-r.amount) : t("توصيل", "Delivery")), () => 1.4);
    part(t("تبديل اليوم (رقم المنتج)", "Swapped today (product no.)"), sum.swapped, (s) => `<div class="swap"><span>${swapText(s)}</span><span>${s.difference ? signed(s.difference) : ""}</span></div>`, () => 1.5);
  }

  const paper = (body: string, number = "") => `<!DOCTYPE html><html dir="${t("rtl", "ltr")}" lang="${t("ar", "en")}"><head><meta charset="UTF-8"><title>${title}</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;padding:6px 20px 20px;max-width:340px;margin:0 auto;color:#000}
.n{direction:ltr;unicode-bidi:isolate;display:inline-block;white-space:nowrap}
h1{text-align:center;font-size:24px;font-weight:800;letter-spacing:3px;margin-bottom:6px}
.title{text-align:center;font-size:18px;font-weight:800}
.sub{text-align:center;font-size:13px;font-weight:600;color:#444;margin:2px 0 12px}
.row,.subrow,.total-row,.swap{display:flex;justify-content:space-between;align-items:baseline;gap:10px}
.row>span:last-child,.subrow>span:last-child,.swap>span:last-child{flex-shrink:0;text-align:end}
.row{padding:9px 0;border-bottom:1.5px dashed #999;font-size:16px;font-weight:600}
.row>span:last-child{font-weight:800;font-size:17px}
.subrow{padding:5px 0;padding-inline-start:14px;border-bottom:1px dashed #ccc;font-size:13px;font-weight:500;color:#444}
.subrow.wide{padding-inline-start:0}
.subrow>span:last-child{font-weight:700;color:#222}
.box{border:2.5px solid #000;border-radius:8px;padding:10px 12px;margin:12px 0}
.box .row{border:0;padding:2px 0;font-size:17px;font-weight:800}
.box .row>span:last-child{font-size:22px}
.total-row{padding:12px 0 4px;font-size:22px;font-weight:800;border-top:3px solid #000;margin-top:8px}
.part{font-size:15px;font-weight:800;margin:18px 0 2px;padding-bottom:4px;border-bottom:2.5px solid #000}
.entry{padding:5px 0;border-bottom:1px dashed #999;break-inside:avoid;page-break-inside:avoid;font-size:13px;font-weight:600}
.line{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(66px,auto);gap:8px;align-items:baseline}
.line>span:last-child{text-align:end;font-weight:800}
.more{font-size:12px;font-weight:500;padding-top:2px}
.swap{font-size:14px;font-weight:700;padding:5px 0;break-inside:avoid;page-break-inside:avoid}
@media print{
  @page{size:80mm auto;margin:0 4mm 4mm 4mm}
  *{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;color-adjust:exact !important}
  body,body *{color:#000 !important;-webkit-text-stroke:0.2px #000}
  .row,.subrow,.entry{border-color:#000 !important}
  .more,.subrow,.sub{font-weight:700 !important}
}
</style></head><body>
<h1>LUCERNE BOUTIQUE</h1>
<div class="title">${title}${number}</div>
<div class="sub">${ltr(sum.day)}${detail ? ` · ${ltr(format(new Date(), "HH:mm"))}${printedBy ? ` · ${esc(printedBy)}` : ""}` : ""}</div>
${offline ? `<div class="sub">${t("بدون اتصال بالإنترنت، وقد لا يشمل مبيعات الأجهزة الأخرى", "No connection: sales on other devices may be missing")}</div>` : ""}
${body}
</body></html>`;

  const sums = `${row(t("عدد الفواتير", "Invoices"), ltr(String(sum.invoices.length)))}
${row(t("قطع مباعة", "Items sold"), ltr(String(sum.pieces)))}
${row(t("نقدي فقط", "Cash only"), `${money(sum.cashOnly.cash)} ${ltr(`(${sum.cashOnly.count})`)}`)}
${row(t("بطاقة فقط", "Card only"), `${money(sum.cardOnly.card)} ${ltr(`(${sum.cardOnly.count})`)}`)}
${sum.split.count ? row(t("مختلط", "Split"), `${ltr(String(sum.split.count))} ${t("فاتورة", "invoices")}`) + row(`↳ ${paid.cash}`, money(sum.split.cash), "subrow") + row(`↳ ${paid.card}`, money(sum.split.card), "subrow") : ""}
${sum.discount > 0.004 ? row(t("الخصومات", "Discounts"), ltr(`- ₪${sum.discount.toFixed(2)}`)) : ""}
${row(t("إجمالي النقدي", "Total cash"), money(cash))}
${sum.delivery.cash > 0.004 ? row(`↳ ${t("توصيل، لم يُستلم من المندوب بعد", "Delivery, still with the courier")} ${ltr(`(${sum.delivery.count})`)}`, signed(-sum.delivery.cash), "subrow") : ""}
${sum.returnsBefore.cash ? row(`↳ ${t("مرتجعات من فواتير سابقة", "Returns on earlier invoices")} ${ltr(`(${sum.returnsBefore.count})`)}`, signed(sum.returnsBefore.cash), "subrow") : ""}
${sum.swapsBefore.cash ? row(`↳ ${t("فروق تبديل لفواتير سابقة", "Swap differences, earlier invoices")} ${ltr(`(${sum.swapsBefore.count})`)}`, signed(sum.swapsBefore.cash), "subrow") : ""}
${sum.otherWay.cash ? row(`↳ ${sum.otherWay.cash < 0 ? t("دُفع بالبطاقة وأُعيد نقداً", "Paid by card, given back in cash") : t("دُفع نقداً وأُعيد إلى البطاقة", "Paid in cash, given back by card")} ${ltr(`(${sum.otherWay.count})`)}`, signed(sum.otherWay.cash), "subrow") : ""}
${sum.withdrawn ? row(`↳ ${t("سحوبات من الصندوق", "Taken out of the drawer")} ${ltr(`(${sum.withdrawals.length})`)}`, signed(-sum.withdrawn), "subrow") : ""}
${row(t("إجمالي البطاقة", "Total card"), money(card))}
${sum.otherWay.card ? row(`↳ ${sum.otherWay.card > 0 ? t("دُفع بالبطاقة وأُعيد نقداً", "Paid by card, given back in cash") : t("دُفع نقداً وأُعيد إلى البطاقة", "Paid in cash, given back by card")}`, signed(sum.otherWay.card), "subrow") : ""}
${Math.abs(cardBefore) > 0.004 ? row(`↳ ${t("مرتجعات وفروق تبديل سابقة", "Returns and swaps, earlier invoices")}`, signed(cardBefore), "subrow") : ""}
<div class="total-row"><span>${t("مبيعات اليوم", "Sales today")}</span><span>${money(sum.total)}</span></div>
<div class="box">${row(t("النقدي في الدرج", "Cash in the drawer"), money(sum.drawer))}</div>`;
  return papers.map((blocks, i) => paper(`${i ? "" : sums}\n${blocks.join("\n")}`, papers.length > 1 ? ` ${ltr(`${i + 1}/${papers.length}`)}` : ""));
}
