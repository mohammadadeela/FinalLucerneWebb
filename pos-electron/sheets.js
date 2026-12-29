/* The sheet a paper is printed on.

   The till asks its printer for a paper as long as what is on it. Many of the 80 mm printers don't take any length: their
   driver has sheets of its own (297 mm, 210 mm…) and gives one of those instead. A page shorter than the sheet is then put
   in the MIDDLE of it, so an order's short paper came out with a blank at its top, and a page longer than the sheet lost its
   end. So Windows is asked first what this printer gives for each length, and the page is made for the sheet it will get. */
const { execFile } = require("child_process");

/** The lengths that are asked for, in millimetres. */
const LENGTHS = [60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 400, 500, 700, 1000, 1500, 2200, 3200];
/** When Windows doesn't say: longer than the sheet such printers come with (297 mm), so the page starts at its top. */
const LONGER_THAN_USUAL = 312;
/** A driver can be told by hand to use another sheet while the till is open, so the answer is not kept for ever. */
const FRESH_MS = 10 * 60 * 1000;

/* The same questions, in the same order, as the printing itself asks: the driver's own settings, with this width and this
   length in them, and then what paper it says it will print on. */
const ASK = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$code = @'
using System;
using System.Runtime.InteropServices;
public static class Sheet {
  [DllImport(~winspool.drv~, CharSet = CharSet.Unicode)] static extern bool OpenPrinterW(string name, out IntPtr printer, IntPtr defaults);
  [DllImport(~winspool.drv~)] static extern bool ClosePrinter(IntPtr printer);
  [DllImport(~winspool.drv~, CharSet = CharSet.Unicode)] static extern int DocumentPropertiesW(IntPtr window, IntPtr printer, string name, IntPtr into, IntPtr from, int mode);
  [DllImport(~gdi32.dll~, CharSet = CharSet.Unicode)] static extern IntPtr CreateICW(string driver, string name, IntPtr port, IntPtr settings);
  [DllImport(~gdi32.dll~)] static extern int GetDeviceCaps(IntPtr dc, int which);
  [DllImport(~gdi32.dll~)] static extern bool DeleteDC(IntPtr dc);
  public static string Of(string name, int width, int length) {
    IntPtr printer;
    if (!OpenPrinterW(name, out printer, IntPtr.Zero)) return ~~;
    IntPtr settings = IntPtr.Zero, dc = IntPtr.Zero;
    try {
      int size = DocumentPropertiesW(IntPtr.Zero, printer, name, IntPtr.Zero, IntPtr.Zero, 0);
      if (size < 220) return ~~;
      settings = Marshal.AllocHGlobal(size * 2);
      for (int i = 0; i < size * 2; i++) Marshal.WriteByte(settings, i, 0);
      if (DocumentPropertiesW(IntPtr.Zero, printer, name, settings, IntPtr.Zero, 2) != 1) return ~~;
      Marshal.WriteInt32(settings, 72, Marshal.ReadInt32(settings, 72) | 1 | 4 | 8);
      Marshal.WriteInt16(settings, 76, 1);
      Marshal.WriteInt16(settings, 80, (short)length);
      Marshal.WriteInt16(settings, 82, (short)width);
      if (DocumentPropertiesW(IntPtr.Zero, printer, name, settings, settings, 2 | 8) != 1) return ~~;
      dc = CreateICW(~WINSPOOL~, name, IntPtr.Zero, settings);
      if (dc == IntPtr.Zero) return ~~;
      int across = GetDeviceCaps(dc, 88), down = GetDeviceCaps(dc, 90);
      if (across <= 0 || down <= 0) return ~~;
      return (GetDeviceCaps(dc, 110) * 254L / across) + ~ ~ + (GetDeviceCaps(dc, 111) * 254L / down);
    } finally {
      if (dc != IntPtr.Zero) DeleteDC(dc);
      if (settings != IntPtr.Zero) Marshal.FreeHGlobal(settings);
      ClosePrinter(printer);
    }
  }
}
'@
Add-Type -TypeDefinition $code.Replace([string][char]126, [string][char]34)
foreach ($length in $env:TILL_LENGTHS.Split(' ')) { $length + '=' + [Sheet]::Of($env:TILL_PRINTER, [int]$env:TILL_WIDTH, [int]$length) }
`;

/** What the driver gives for each length: [{ asked, length, width }] in millimetres. Null when Windows doesn't say. */
function askWindows(printer, widthMm) {
  return new Promise((resolve) => {
    const env = { ...process.env, TILL_PRINTER: printer, TILL_WIDTH: String(Math.round(widthMm * 10)), TILL_LENGTHS: LENGTHS.map((mm) => mm * 10).join(" ") };
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ASK], { env, windowsHide: true, timeout: 30000, maxBuffer: 1 << 20 }, (_err, out) => {
      const sheets = Array.from(String(out || "").matchAll(/^(\d+)=(\d+) (\d+)\s*$/gm), (m) => ({ asked: Number(m[1]) / 10, width: Number(m[2]) / 10, length: Number(m[3]) / 10 }));
      resolve(sheets.length === LENGTHS.length && sheets.every((s) => s.length > 0) ? sheets : null);
    });
  });
}

const known = new Map();
/** Asked when the till opens, so the first paper doesn't wait for it, and again now and then: until the new answer comes,
    the one before goes on being used. */
function sheetsOf(printer, widthMm) {
  if (process.platform !== "win32") return Promise.resolve([]);
  const key = `${widthMm} ${printer}`;
  let it = known.get(key);
  if (!it) known.set(key, (it = { at: 0, asking: null, last: undefined }));
  if (!it.asking && Date.now() - it.at > FRESH_MS) {
    it.asking = askWindows(printer, widthMm).then((sheets) => {
      it.at = Date.now();
      it.asking = null;
      return (it.last = sheets ?? it.last ?? null);
    });
  }
  return it.last === undefined ? it.asking : Promise.resolve(it.last);
}

/** How long a page to ask for, in millimetres, for a paper that needs `content`. `roomy` is that and some more, for a
    printer that takes any length. */
function pageLength(sheets, content, roomy) {
  if (!sheets) return Math.max(roomy, LONGER_THAN_USUAL);
  // It gives this length, and the ones before it, as they are asked for: any length will do.
  const at = sheets.findIndex((s) => s.asked >= roomy);
  if (!sheets.length || (at >= 0 && sheets.slice(Math.max(0, at - 3), at + 1).every((s) => Math.abs(s.length - s.asked) < 3))) return roomy;
  // The first sheet that holds it, asked for by a length that isn't less than the sheet's own: the page starts at its top.
  const sheet = sheets.find((s) => s.length >= content && s.asked >= s.length - 1);
  if (sheet) return Math.max(sheet.asked, sheet.length);
  // Longer than any of them: the longest, and what is left goes on the next sheet.
  return Math.max(...sheets.map((s) => s.length));
}

module.exports = { sheetsOf, pageLength };
