/** Arabic says how many by the word itself: "فاتورة", "فاتورتين", "3 فواتير", "11 فاتورة". */
export const counted = (n: number, one: string, two: string, few: string): string =>
  n === 1 ? one : n === 2 ? two : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? few : one}`;

/** The shop's most counted things, in the admin's language. */
export const pieceCount = (n: number, ar: boolean) => (ar ? counted(n, "قطعة", "قطعتين", "قطع") : `${n} ${n === 1 ? "piece" : "pieces"}`);
export const invoiceCount = (n: number, ar: boolean) => (ar ? counted(n, "فاتورة", "فاتورتين", "فواتير") : `${n} ${n === 1 ? "invoice" : "invoices"}`);
export const dayCount = (n: number, ar: boolean) => (ar ? counted(n, "يوم", "يومين", "أيام") : `${n} ${n === 1 ? "day" : "days"}`);
export const actionCount = (n: number, ar: boolean) => (ar ? counted(n, "إجراء", "إجراءين", "إجراءات") : `${n} ${n === 1 ? "action" : "actions"}`);
