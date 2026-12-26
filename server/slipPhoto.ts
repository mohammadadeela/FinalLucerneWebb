import fs from "fs";
import path from "path";
import sharp from "sharp";

/* A product's photo for the till's printer, which only knows black: the background is left white, the shoe's
   edges are drawn darker (a cream shoe would vanish otherwise) and the greys become dots, one for each dot of the
   printer. */

/** 15 mm on paper, at the 203 dots an inch these printers have. */
const SIZE = 120;
const UPLOADS = path.resolve(process.cwd(), "uploads");

/** The stored photo itself: a file of this server, or an address on the photo host. */
async function readPhoto(address: string): Promise<Buffer | null> {
  if (address.startsWith("/uploads/")) {
    const file = path.resolve(UPLOADS, decodeURIComponent(address.slice("/uploads/".length)));
    return file.startsWith(UPLOADS + path.sep) ? fs.promises.readFile(file) : null;
  }
  if (!/^https?:\/\//i.test(address)) return null;
  const res = await fetch(address, { signal: AbortSignal.timeout(8_000) });
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

/** The value a share of the numbers stays under: 0.5 is the middle one. */
const level = (values: ArrayLike<number>, share: number) => {
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
};

/** The photo as black dots on white (a PNG). */
export async function photoInBlack(photo: Buffer): Promise<Buffer> {
  const small = await sharp(photo, { failOn: "none" }).rotate().resize(480, 480, { fit: "inside" }).flatten({ background: "#fff" }).png().toBuffer();
  // Without the empty margin around it, the shoe is as big as the space allows. (A photo of one colour is all margin.)
  const close = await sharp(small).trim({ threshold: 18 }).toBuffer().catch(() => small);
  const { data, info } = await sharp(close).resize(SIZE, SIZE, { fit: "inside" }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const grey = Float32Array.from({ length: w * h }, (_, i) => data[i * info.channels]);
  const at = (x: number, y: number) => grey[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];

  // The background is what runs along the photo's sides: a light one is left white. A photo with little in it that is
  // darker or lighter stays light, and its outline does the drawing.
  const sides: number[] = [];
  for (let x = 0; x < w; x++) sides.push(at(x, 0), at(x, h - 1));
  for (let y = 0; y < h; y++) sides.push(at(0, y), at(w - 1, y));
  const ground = level(sides, 0.5), light = level(grey, 0.99);
  const white = light - ground < 60 ? ground - 8 : light;
  const dark = Math.min(level(grey, 0.01), white - 90);

  // How sharply the grey changes at each dot: the outline, the seams, the laces.
  const edges = grey.map((_, i) => {
    const x = i % w, y = (i - x) / w;
    const across = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
    const down = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
    return Math.hypot(across, down);
  });
  const strong = Math.max(40, level(edges, 0.97));

  // Greys become dots the way Atkinson did it: what a dot is off by is shared between the ones after it.
  const ink = grey.map((g, i) => {
    const tone = Math.min(1, Math.max(0, (g - dark) / (white - dark))) ** 0.75;
    const edge = Math.min(1, Math.max(0, (edges[i] / strong - 0.18) / 0.82));
    return 255 * (tone - 0.8 * edge);
  });
  const dots = Buffer.alloc(w * h);
  for (let i = 0; i < dots.length; i++) {
    const x = i % w, y = (i - x) / w;
    dots[i] = ink[i] > 127 ? 255 : 0;
    for (const [dx, dy] of [[1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2]]) {
      if (x + dx >= 0 && x + dx < w && y + dy < h) ink[i + dy * w + dx] += (ink[i] - dots[i]) / 8;
    }
  }
  const left = Math.floor((SIZE - w) / 2), top = Math.floor((SIZE - h) / 2);
  return sharp(dots, { raw: { width: w, height: h, channels: 1 } })
    .extend({ left, right: SIZE - w - left, top, bottom: SIZE - h - top, background: "#fff" })
    .png({ palette: true, colours: 2, dither: 0 }).toBuffer();
}

/** The photo, ready to stand in the page. Null when it can't be read: the paper goes out without it. */
export async function slipPhoto(address: string | null | undefined): Promise<string | null> {
  try {
    const photo = address ? await readPhoto(address) : null;
    return photo && `data:image/png;base64,${(await photoInBlack(photo)).toString("base64")}`;
  } catch (err) {
    console.warn("[order slip] a photo could not be read:", address, (err as Error)?.message);
    return null;
  }
}
