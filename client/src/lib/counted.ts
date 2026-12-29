/** Arabic says how many by the word itself: "فاتورة", "فاتورتان", "3 فواتير", "11 فاتورة". */
export const counted = (n: number, one: string, two: string, few: string): string =>
  n === 1 ? one : n === 2 ? two : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? few : one}`;

/** The shop's most counted things, in the admin's language. `after`: behind a noun ("إرجاع قطعتين"), where two takes its other ending. */
export const pieceCount = (n: number, ar: boolean, after = false) => (ar ? counted(n, "قطعة", after ? "قطعتين" : "قطعتان", "قطع") : `${n} ${n === 1 ? "piece" : "pieces"}`);
export const invoiceCount = (n: number, ar: boolean) => (ar ? counted(n, "فاتورة", "فاتورتان", "فواتير") : `${n} ${n === 1 ? "invoice" : "invoices"}`);
export const labelCount = (n: number, ar: boolean) => (ar ? counted(n, "ملصق", "ملصقان", "ملصقات") : `${n} ${n === 1 ? "label" : "labels"}`);
export const dayCount = (n: number, ar: boolean) => (ar ? counted(n, "يوم", "يومان", "أيام") : `${n} ${n === 1 ? "day" : "days"}`);
export const actionCount = (n: number, ar: boolean) => (ar ? counted(n, "إجراء", "إجراءان", "إجراءات") : `${n} ${n === 1 ? "action" : "actions"}`);
