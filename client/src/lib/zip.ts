/** The CRC-32 a ZIP asks for, read piece by piece. */
let table: Uint32Array | undefined;
async function crc32(file: Blob): Promise<number> {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  let crc = -1;
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return (crc ^ -1) >>> 0;
    for (let i = 0; i < value.length; i++) crc = table[(crc ^ value[i]) & 0xff] ^ (crc >>> 8);
  }
}

type Bytes = Uint8Array<ArrayBuffer>;
type Field = [bytes: 2 | 4 | 8, value: number];

/** The fields one after another, little-endian. */
function fields(...list: Field[]): Bytes {
  const out = new Uint8Array(list.reduce((sum, [bytes]) => sum + bytes, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [bytes, value] of list) {
    if (bytes === 2) view.setUint16(at, value, true);
    else if (bytes === 4) view.setUint32(at, value, true);
    else view.setBigUint64(at, BigInt(value), true);
    at += bytes;
  }
  return out;
}

const MAX = 0xffffffff;

/**
 * A ZIP of files that are compressed already (photos, videos): they are stored as they are. It is put together from
 * the files' own Blobs, so gigabytes of videos never have to fit in the page's memory. Above 4 GB the places of the
 * files are written the ZIP64 way.
 */
export class ZipOfFiles {
  private readonly parts: (Bytes | Blob)[] = [];
  private readonly index: Bytes[] = [];
  private readonly names = new Set<string>();
  private size = 0;

  /** Adds a file; when another one has its name already, it gets a number after it. */
  async add(name: string, file: Blob): Promise<void> {
    let free = name;
    for (let n = 2; this.names.has(free); n++) free = name.replace(/(\.[^./]*)?$/, `-${n}$1`);
    this.names.add(free);
    const label = new Uint8Array(new TextEncoder().encode(free));
    const now = new Date();
    const crc = await crc32(file);
    const about: Field[] = [
      [2, 0x0800], // names in UTF-8
      [2, 0], // stored
      [2, (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)],
      [2, ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()],
      [4, crc],
      [4, file.size],
      [4, file.size],
      [2, label.length],
    ];
    const at = this.size, far = at >= MAX;
    const head = fields([4, 0x04034b50], [2, 20], ...about, [2, 0]);
    this.parts.push(head, label, file);
    this.size += head.length + label.length + file.size;
    this.index.push(fields([4, 0x02014b50], [2, 45], [2, far ? 45 : 20], ...about, [2, far ? 12 : 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, far ? MAX : at]), label);
    if (far) this.index.push(fields([2, 1], [2, 8], [8, at]));
  }

  blob(): Blob {
    const count = this.names.size, at = this.size, length = this.index.reduce((sum, part) => sum + part.length, 0);
    const end: Bytes[] = [];
    if (at >= MAX || count >= 0xffff) {
      end.push(
        fields([4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, count], [8, count], [8, length], [8, at]),
        fields([4, 0x07064b50], [4, 0], [8, at + length], [4, 1]),
      );
    }
    end.push(fields([4, 0x06054b50], [2, 0], [2, 0], [2, Math.min(count, 0xffff)], [2, Math.min(count, 0xffff)], [4, length], [4, Math.min(at, MAX)], [2, 0]));
    return new Blob([...this.parts, ...this.index, ...end], { type: "application/zip" });
  }
}
