/* The number of an invoice that was sold with no connection.

   The till goes on counting: the customer's paper has the next number after the last invoice the till knew, as on any
   other day, and the invoice takes that very number when it reaches the server. If another till sold something meanwhile
   and has the number, the invoice gets the next one instead and keeps what is on its paper beside it, so that the paper's
   barcode still finds it. */

/** A number further than this from the last invoice is not believed. */
const FAR = 2000;

export interface PaperNumber {
  /** What is on the customer's paper. */
  number: number;
  /** The highest number this till has put on a paper so far. */
  printed: number;
}

/** `last`: the last number the server gave; `taken`: an invoice has the paper's number already.
 *  `id`: the number the invoice takes (null: the next free one); `pass`: how many numbers to use up first, so that
 *  none of those on a paper is given to a later invoice. */
export function invoiceNumber({ number, printed, last, taken }: PaperNumber & { last: number; taken: boolean }): { id: number | null; pass: number } {
  const fits = (n: number) => Number.isInteger(n) && n > 0 && n <= last + FAR;
  if (!taken && fits(number)) return { id: number, pass: Math.max(0, number - last) };
  return { id: null, pass: fits(printed) ? Math.max(0, printed - last) : 0 };
}
