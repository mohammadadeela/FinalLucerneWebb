/* Many receipt printers have sheets of one length (297 mm, 210 mm…) whatever is asked of them. A till app from before 1.0.6
   asks for a page as long as what is on it, and a page shorter than the sheet comes out in its middle, with a blank at the
   top. One longer than the sheet starts at its top. (The newer app knows its printer's sheets: pos-electron/sheets.js.) */
const LONGER_THAN_A_SHEET = "<style>body{min-height:250mm}</style></head>";

/** Hands a paper to the till app. */
export function printInApp(app: any, html: string): Promise<any> {
  return app.printReceipt(app.knowsSheets ? html : html.replace("</head>", LONGER_THAN_A_SHEET));
}

/**
 * Prints a page made for the till's printer: straight on it in the till app, through the browser's own print window
 * anywhere else. Answers with what went wrong, or null.
 */
export async function printPage(html: string): Promise<unknown> {
  const app = (window as any).electronPOS;
  if (app?.printReceipt) {
    const result = await printInApp(app, html).catch((error: unknown) => ({ ok: false, error }));
    return result?.ok === false ? result.error || "failed" : null;
  }
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;top:-10000px;left:-10000px;width:380px;height:600px;border:0";
  // An office printer can't print at the very top of a sheet. (A roll of receipts can.)
  frame.srcdoc = html.replace("</head>", "<style>@media print and (min-width:115mm){body{padding-top:5mm}}</style></head>");
  const drawn = new Promise((done) => { frame.onload = done; });
  document.body.appendChild(frame);
  await drawn;
  const page = frame.contentWindow!;
  // Taken away once it is printed: some browsers go on reading it after print() has answered.
  page.onafterprint = () => setTimeout(() => frame.remove(), 1_000);
  page.focus();
  page.print();
  return null;
}
