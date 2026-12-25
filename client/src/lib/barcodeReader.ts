import zxingFile from "zxing-wasm/reader/zxing_reader.wasm?url";

/* Reading a barcode out of a picture: what the phone's camera sees at the till, or a photo of the tag.

   Chrome on Android reads barcodes by itself (BarcodeDetector). Everywhere else (an iPhone, or a page
   with no https) the reader is zxing: it is one of the shop's own files, fetched the first time a
   camera is opened. */

type Found = { text: string; x: number; y: number };
type Reader = (picture: HTMLCanvasElement) => Promise<Found[]>;

let reader: Promise<Reader> | null = null;
/** The reader, made ready once. Asking for it early (when the camera opens) saves the wait at the first code. */
export function barcodeReader(): Promise<Reader> {
  reader ??= phoneReader()
    .then((own) => own ?? shopReader())
    .catch((err) => {
      reader = null; // the connection dropped while it was coming: the next try starts over
      throw err;
    });
  return reader;
}

/** The phone's own reader, when it has one that works. */
async function phoneReader(): Promise<Reader | null> {
  const Detector = (window as any).BarcodeDetector;
  if (!Detector) return null;
  try {
    const known: string[] = await Detector.getSupportedFormats();
    const formats = ["code_128", "ean_13", "ean_8", "upc_a", "upc_e", "code_39"].filter((format) => known.includes(format));
    if (!formats.includes("code_128")) return null;
    const detector = new Detector({ formats });
    // Some phones list the formats and then fail at the first picture.
    const blank = document.createElement("canvas");
    blank.width = blank.height = 32;
    blank.getContext("2d")!.fillRect(0, 0, 32, 32);
    await detector.detect(blank);
    let own: Reader | null = async (picture) =>
      (await detector.detect(picture)).map((code: any) => ({ text: String(code.rawValue || ""), x: code.boundingBox.x + code.boundingBox.width / 2, y: code.boundingBox.y + code.boundingBox.height / 2 }));
    return async (picture) => {
      if (own) {
        try {
          return await own(picture);
        } catch {
          own = null; // it stopped working: the shop's reader takes over
        }
      }
      return (await shopReader())(picture);
    };
  } catch {
    return null;
  }
}

let shop: Promise<Reader> | null = null;
function shopReader(): Promise<Reader> {
  shop ??= (async () => {
    const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
    await prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? zxingFile : prefix + path) }, fireImmediately: true });
    return async (picture: HTMLCanvasElement) => {
      const pixels = picture.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, picture.width, picture.height);
      const codes = await readBarcodes(pixels, { formats: ["Code128", "EAN13", "EAN8", "UPCA", "UPCE", "Code39"], tryHarder: true, tryInvert: false, maxNumberOfSymbols: 4 });
      return codes.filter((code) => code.isValid && code.text).map((code) => {
        const { topLeft: a, bottomRight: b } = code.position;
        return { text: code.text, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      });
    };
  })().catch((err) => {
    shop = null;
    throw err;
  });
  return shop;
}

/** The code nearest the middle of the picture: the one being pointed at when the tag beside it shows too. */
export async function readPicture(picture: HTMLCanvasElement): Promise<string | null> {
  const codes = (await (await barcodeReader())(picture)).filter((code) => code.text.trim());
  const away = (code: Found) => Math.hypot(code.x - picture.width / 2, code.y - picture.height / 2);
  return codes.sort((a, b) => away(a) - away(b))[0]?.text.trim() ?? null;
}

/** The barcode in a photo. It is looked for in the whole photo, then closer and closer to its middle. */
export async function readPhoto(photo: Blob): Promise<string | null> {
  const address = URL.createObjectURL(photo);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = document.createElement("canvas"), draw = canvas.getContext("2d", { willReadFrequently: true })!;
    for (const [part, longest] of [[1, 1400], [0.6, 1600], [1, 2600], [0.35, 1500]]) {
      const w = image.naturalWidth * part, h = image.naturalHeight * part, scale = Math.min(1, longest / Math.max(w, h));
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      draw.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
      const code = await readPicture(canvas);
      if (code) return code;
    }
    return null;
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** A page may show the camera's picture only over https (or on the machine itself); without it the phone takes a photo. */
export const cameraInPage = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
