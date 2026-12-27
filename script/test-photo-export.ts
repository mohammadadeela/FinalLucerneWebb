import assert from "node:assert/strict";
import { PgDialect } from "drizzle-orm/pg-core";
import { buildTrackedPhotoLookupQuery } from "../server/photoExportQuery";
import { buildZip } from "../server/watermark";

const dialect = new PgDialect();
const urls = [
  "https://media.lucerne-boutique.com/media/images/test/main.webp",
  "https://res.cloudinary.com/example/image/upload/ai-generated-photo.jpg",
  "https://example.com/photo?x=' OR 1=1 --",
];

const lookup = dialect.sqlToQuery(buildTrackedPhotoLookupQuery(urls));
assert.match(lookup.sql, /\bIN\s*\(/i);
assert.doesNotMatch(lookup.sql, /ANY\s*\(|::text\[\]/i);
assert.deepEqual(lookup.params, urls, "Each photo URL should be a bound SQL parameter");
assert.equal((lookup.sql.match(/\$\d+/g) || []).length, urls.length);
assert.equal(
  dialect.sqlToQuery(buildTrackedPhotoLookupQuery([urls[0]])).params.length,
  1,
  "A single AI image should also be queryable",
);
assert.equal(
  dialect.sqlToQuery(buildTrackedPhotoLookupQuery(Array.from({ length: 250 }, (_, i) => urls[0] + i))).params.length,
  250,
  "A full lookup chunk should be supported",
);
assert.throws(() => buildTrackedPhotoLookupQuery([]), /between 1 and 250/);
assert.throws(
  () => buildTrackedPhotoLookupQuery(Array.from({ length: 251 }, (_, i) => String(i))),
  /between 1 and 250/,
);

// All three download modes produce the same standard ZIP structure. The
// different modes select different files, not different ZIP encoders.
const zip = buildZip([
  { name: "shoe-001.jpg", data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) },
  { name: "shoe-002.jpg", data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) },
]);
assert.equal(zip.readUInt32LE(0), 0x04034b50);
assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
assert.equal(zip.readUInt16LE(zip.length - 12), 2, "Two images should be listed in the archive");
assert.ok(zip.includes(Buffer.from("shoe-001.jpg")));
assert.ok(zip.includes(Buffer.from("shoe-002.jpg")));

console.log("Photo export: bound SQL lookup, edge cases, and ZIP checks passed.");

const { photosForProduct } = await import("../server/productPhotoSelection");
const { askForFile, prepareProductPhotoDownload } = await import("../client/src/lib/productPhotoDownload");
const JSZip = (await import("jszip")).default;
const products = Array.from({ length: 44 }, (_, i) => ({
  id: i + 1, name: "بوت شتوي",
  colorVariants: ["بني", "أسود"].map((name, color) => ({
    name,
    // No mainImage/isPrimary: first media fallback previously lost AI flag.
    media: [0, 1].map((shot) => ({ type: "image", aiGenerated: true,
      url: `https://example.com/${i}/${color}/${shot}.webp` })),
  })),
}));
const selected = products.flatMap((p) => photosForProduct(p, "ai")).filter((p) => p.aiGenerated);
assert.equal(selected.length, 176, "Both AI shots of every color of all 44 products");
assert.deepEqual(new Set(selected.map((p) => p.color)), new Set(["بني", "أسود"]));
const entries = selected.map((p) => ({ name: `${p.productId}-${p.color}-${p.index}.jpg`, data: Buffer.from(p.url) }));
let calls = 0;
/** The server's answers, four photos at a time; a photo whose file is `gone` is left out and its product named. */
const answers = (gone: number[] = []): typeof fetch => async (_url, init) => {
  calls++;
  const body = JSON.parse(init!.body as string);
  assert.equal(body.ids.length, 44);
  assert.equal(body.mode, "ai");
  const part = entries.map((entry, i) => ({ entry, i })).slice(body.offset, body.offset + 4), end = body.offset + part.length;
  const sent = part.filter(({ i }) => !gone.includes(i)).map(({ entry }) => entry);
  return new Response(new Uint8Array(buildZip(sent)), { headers: {
    "X-Photos-Total": String(entries.length), "X-Photos-Included": String(sent.length),
    "X-Photos-Missing": part.filter(({ i }) => gone.includes(i)).map(({ i }) => selected[i].productId).join(","),
    "X-Photos-Next-Offset": String(end < entries.length ? end : 0),
  } });
};
const ids = products.map((p) => p.id);
const result = await prepareProductPhotoDownload(ids, "ai", () => {}, answers());
const complete = await JSZip.loadAsync(await result.archive.blob().arrayBuffer(), { checkCRC32: true });
assert.equal(result.included, 176);
assert.deepEqual(result.missing, []);
assert.equal(Object.keys(complete.files).length, 176);
assert.equal(calls, 44);
for (const entry of entries) assert.deepEqual(await complete.file(entry.name)!.async("nodebuffer"), entry.data);

// One photo whose file is gone, and a whole part of them: the rest arrive, and their products are named once.
const seen: number[] = [];
const partly = await prepareProductPhotoDownload(ids, "ai", (done) => seen.push(done), answers([5, 8, 9, 10, 11]));
assert.equal(partly.included, 171);
assert.deepEqual(partly.missing, [2, 3]);
assert.equal(seen.at(-1), 176, "The progress reaches its end");
assert.equal(Object.keys((await JSZip.loadAsync(await partly.archive.blob().arrayBuffer(), { checkCRC32: true })).files).length, 171);

// A server that is restarting is asked again; every other trouble says what it is.
let tries = 0;
const waits: number[] = [], realTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((done: () => void, ms: number) => (waits.push(ms), realTimeout(done, 0))) as typeof setTimeout;
await prepareProductPhotoDownload(ids, "ai", () => {}, async (...args) => (tries++ === 0 ? new Response("", { status: 502 }) : answers()(...args)));
const reason = (mode: "main" | "ai", answer: () => Response | Promise<Response>) =>
  prepareProductPhotoDownload([1], mode, () => {}, async () => answer()).then(() => "downloaded", (err) => err.reason);
const part = (headers: Record<string, string>) => new Response(new Uint8Array(buildZip(entries.slice(0, Number(headers["X-Photos-Included"])))), { headers });
assert.equal(await reason("main", () => new Response("{}", { status: 404 })), "no_photos");
assert.equal(await reason("ai", () => new Response("{}", { status: 404 })), "no_ai_photos");
assert.equal(await reason("ai", () => new Response("{}", { status: 401 })), "signed_out");
assert.equal(await reason("ai", () => new Response("{}", { status: 500 })), "failed");
assert.equal(await reason("ai", () => { throw new TypeError("no connection"); }), "failed");
assert.equal(await reason("ai", () => part({ "X-Photos-Total": "1", "X-Photos-Included": "0", "X-Photos-Missing": "1", "X-Photos-Next-Offset": "0" })), "unreadable");
// A photo that is neither in the ZIP nor named as missing is never passed over in silence.
assert.equal(await reason("ai", () => part({ "X-Photos-Total": "2", "X-Photos-Included": "1", "X-Photos-Missing": "", "X-Photos-Next-Offset": "0" })), "failed");

// A long video: the server says it is still at it, and is asked again as long as it takes. A file that is cut in the
// middle, or an answer the site's network gave up on, is asked for again too.
const video202 = () => new Response("{}", { status: 202 }), cut = () => new Response(new ReadableStream({ pull: (c) => c.error(new TypeError("cut")) }));
const script = [video202, video202, video202, cut, () => new Response("", { status: 524 }), video202, () => new Response("the video")];
waits.length = 0;
const long = await askForFile(async () => script.shift()!(), "/video", {});
assert.equal(await long.file.text(), "the video");
assert.deepEqual(waits, [0, 0, 0, 1500, 3000, 0]);
assert.equal((await askForFile(async () => new Response("{}", { status: 410 }), "/video", {})).response.status, 410);
globalThis.setTimeout = realTimeout;

// Its preparation is done once, however often it is asked for; after a failure it starts again.
const { finishedOrNull } = await import("../server/longWork");
let started = 0, finish: (v: string) => void, fail: (e: Error) => void;
const work = () => (started++, new Promise<string>((yes, no) => { finish = yes; fail = no; }));
assert.equal(await finishedOrNull("a", work, 5), null);
const two = [finishedOrNull("a", work, 1000), finishedOrNull("a", work, 1000)];
finish!("ready");
assert.deepEqual(await Promise.all(two), [{ made: "ready" }, { made: "ready" }]);
assert.equal(started, 1);
const failing = finishedOrNull("a", work, 1000);
fail!(new Error("no"));
await assert.rejects(failing, /no/);
assert.equal(await finishedOrNull("a", work, 5), null);
assert.equal(started, 3);

// The ZIP of photos and videos: every name once, in Arabic too, each file as it was.
const { ZipOfFiles } = await import("../client/src/lib/zip");
const pack = new ZipOfFiles(), clip = new Uint8Array(200_000).map((_, i) => (i * 7) ^ (i >> 5));
for (const name of ["صندل.jpg", "صندل.jpg", "videos/صندل.7.mp4", "videos/صندل.7.mp4", "videos/no-dot"]) await pack.add(name, new Blob([name, clip]));
const packed = await JSZip.loadAsync(await pack.blob().arrayBuffer(), { checkCRC32: true });
assert.deepEqual(Object.values(packed.files).filter((f) => !f.dir).map((f) => f.name), ["صندل.jpg", "صندل-2.jpg", "videos/صندل.7.mp4", "videos/صندل.7-2.mp4", "videos/no-dot"]);
assert.deepEqual(await packed.file("videos/صندل.7-2.mp4")!.async("nodebuffer"), Buffer.concat([Buffer.from("videos/صندل.7.mp4"), clip]));
assert.equal(Object.keys((await JSZip.loadAsync(await new ZipOfFiles().blob().arrayBuffer())).files).length, 0);

// Photos kept on this server (no photo host) are downloaded like the others; an address of the browser's own is not.
const kept = { id: 7, name: "كعب", mainImage: "/uploads/a.webp", images: ["/uploads/a.webp", "/uploads/b.webp", "blob:x"], colorVariants: [] };
assert.deepEqual(photosForProduct(kept, "main").map((p) => p.url), ["/uploads/a.webp"]);
assert.deepEqual(photosForProduct(kept, "all").map((p) => p.url), ["/uploads/a.webp", "/uploads/b.webp"]);

// Every video of every colour, once; the product's own field only when no colour has one.
const { productVideoRefs } = await import("../client/src/lib/productMediaDownload");
const video = (url: string) => ({ type: "video", url }), photo = { type: "image", url: "p.webp" };
const withVideos = [
  { id: 1, videoUrl: "a.mp4", colorVariants: [{ media: [photo, video("a.mp4"), video(" b.mp4 ")] }, { media: [video("b.mp4"), video("c.mp4")] }] },
  { id: 2, videoUrl: "d.mp4", colorVariants: [] },
  { id: 3, videoUrl: null, colorVariants: [{ media: [photo] }, {}] },
];
assert.deepEqual(productVideoRefs(withVideos, [2, 1, 3, 9]).map((v) => `${v.productId} ${v.url}`), ["2 d.mp4", "1 a.mp4", "1 b.mp4", "1 c.mp4"]);
console.log("44 products / 176 color photos merged into one valid ZIP; files that are gone, retries, long videos, local photos and videos checked.");

const { selectAiPhotoHistory, aiPhotoSeeds } = await import("../server/productPhotoSelection");
const { buildAiPhotoHistoryQuery } = await import("../server/photoExportQuery");
const legacyProducts = products.map((product, p) => ({ ...product,
  colorVariants: product.colorVariants.map((variant, c) => ({ ...variant,
    originalImage: `https://example.com/source/${p}/${c}`,
    mainImage: `https://example.com/source/${p}/${c}`,
    // Simulates older products: only 10 images carry explicit AI markers.
    media: variant.media.map((m, shot) => ({ ...m, aiGenerated: p < 5 && c === 0 ? true : undefined })),
    images: [`https://example.com/legacy/${p}/${c}.webp`],
  })),
}));
const history = legacyProducts.flatMap((product) => product.colorVariants.flatMap((v) => [
  ...v.media.map((m) => ({ url: m.url, source_url: v.originalImage })),
  { url: v.images[0], source_url: null }, // old URL-only tracking still supported
  { url: v.originalImage + "/missing-from-gallery.webp", source_url: v.originalImage },
  { url: v.originalImage + "/regenerated.webp", source_url: v.originalImage + "/missing-from-gallery.webp" },
]));
assert.equal(legacyProducts.flatMap((p) => photosForProduct(p, "ai")).filter((p) => p.aiGenerated).length, 10);
const recovered = selectAiPhotoHistory(legacyProducts, history);
assert.equal(recovered.length, 440, "Recover all 5 generated images of each of 88 product colors, not only the 10 flagged photos");
assert.equal(new Set(recovered.map((p) => p.productId)).size, 44);
assert.ok(recovered.every((p) => !p.url.endsWith("/0") && !p.url.endsWith("/1")));
assert.equal(aiPhotoSeeds(legacyProducts[0]).filter((p) => p.url.includes("/legacy/")).length, 2);
assert.equal(selectAiPhotoHistory([legacyProducts[0]], [...history,
  { url: "https://unrelated.test/ai.webp", source_url: "https://unrelated.test/source" },
]).length, 10, "Unselected product history must not leak into the download");
const cycle = [{ url: "https://cycle.test/a", source_url: "https://cycle.test/b" },
  { url: "https://cycle.test/b", source_url: "https://cycle.test/a" }];
assert.equal(selectAiPhotoHistory([{ id: 999, mainImage: cycle[0].url }], cycle).length, 2);
const historyQuery = dialect.sqlToQuery(buildAiPhotoHistoryQuery(urls));
assert.deepEqual(historyQuery.params, urls);
assert.match(historyQuery.sql, /WITH RECURSIVE/);
assert.doesNotMatch(historyQuery.sql, /UNION ALL/);
console.log("AI history: 10 flagged photos expanded to 440 recorded photos across 44 products / 88 colors; legacy arrays, lineage, cycles and selection boundaries passed.");

// Public storefront snapshot from the user's exact 44-product selection.
// Pre-provenance generation appended photos after the source without AI flags.
const { readFile } = await import("node:fs/promises");
const actualLegacyProducts = JSON.parse(await readFile(new URL("./fixtures/legacy-winter-shoe-photos.json", import.meta.url), "utf8"));
assert.equal(actualLegacyProducts.length, 44);
assert.equal(actualLegacyProducts.flatMap((p: any) => p.colorVariants.flatMap((v: any) => v.media)).filter((m: any) => m.aiGenerated).length, 10);
const actualRecovered = selectAiPhotoHistory(actualLegacyProducts, []);
assert.equal(actualRecovered.length, 76);
assert.equal(new Set(actualRecovered.map((p) => p.productId)).size, 44);
for (const product of actualLegacyProducts) {
  for (const variant of product.colorVariants) {
    const source = variant.originalImage || variant.media[0].url;
    assert.ok(!actualRecovered.some((photo) => photo.productId === product.id && photo.url === source));
    for (const output of variant.media.slice(1)) {
      assert.ok(actualRecovered.some((photo) => photo.productId === product.id && photo.url === output.url),
        `Missing repeated generation for product ${product.id}, color ${variant.name}`);
    }
  }
}
const { legacyGeneratedPhotoUrls } = await import("../server/productPhotoSelection");
assert.equal(legacyGeneratedPhotoUrls({ mainImage: "https://x/source", media: [
  { type: "image", url: "https://x/source" }, { type: "image", url: "https://x/other" },
] }).size, 0, "Ordinary source-primary galleries must not be reclassified");
assert.deepEqual([...legacyGeneratedPhotoUrls({ mainImage: "https://x/output", media: [
  { type: "image", url: "https://x/source" }, { type: "image", url: "https://x/original2", aiGenerated: false },
  { type: "image", url: "https://x/output" },
] })], ["https://x/output"]);
console.log("Exact public selection: recovered 76 photos for all 44 products / 55 colors instead of 10; originals excluded and every repeated generation retained.");
