// Downloading what is on the products: their videos alone, or photos and videos together.
import { askForFiles, DownloadError, freeName, prepareProductPhotoDownload, type PhotoDownload, type PhotoExportMode } from "@/lib/productPhotoDownload";

export interface ProductVideoRef { productId: number; url: string }

/** Every video that is on these products, one entry per different file. */
export function productVideoRefs(products: any[], ids: number[]): ProductVideoRef[] {
  return ids.flatMap((id) => {
    const product = products.find((p) => p.id === id);
    const media = (Array.isArray(product?.colorVariants) ? product.colorVariants : []).flatMap((colour: any) => (Array.isArray(colour?.media) ? colour.media : []));
    const urls: unknown[] = media.filter((m: any) => m?.type === "video").map((m: any) => m.url);
    // (The product's own field repeats its first colour's video. Alone, it belongs to a product with no colours.)
    if (!urls.length) urls.push(product?.videoUrl);
    const found = new Set(urls.filter((url): url is string => typeof url === "string").map((url) => url.trim()).filter(Boolean));
    return [...found].map((url) => ({ productId: id, url }));
  });
}

function saveBlob(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 60000);
}

/** The products' photos, saved as one ZIP. */
export async function downloadProductPhotos(
  ids: number[],
  mode: PhotoExportMode,
  watermark: boolean,
  onProgress: (done: number, total: number) => void,
): Promise<PhotoDownload> {
  const photos = await prepareProductPhotoDownload(ids, mode, onProgress, fetch, watermark);
  saveBlob(photos.blob, `lucerne-${ids.length === 1 ? `product-${ids[0]}` : `${ids.length}-products`}-${mode}-photos${watermark ? "-wm" : ""}.zip`);
  return photos;
}

export interface MediaDownloadResult {
  photos: number;
  videos: number;
  /** The products with a photo or a video that could not be read (its file is gone). */
  missing: number[];
}

/**
 * Saves the videos of the chosen products, with or without their photos.
 *  - one video and no photos: the .mp4 itself
 *  - anything more: a single ZIP (photos at the top, videos in a "videos" folder)
 */
export async function downloadProductMedia(opts: {
  products: any[];
  ids: number[];
  withPhotos: boolean;
  photoMode?: PhotoExportMode;
  watermark?: boolean;
  onProgress?: (text: { done: number; total: number; stage: "photos" | "videos" }) => void;
}): Promise<MediaDownloadResult> {
  const { products, ids, withPhotos, watermark = false, onProgress } = opts;
  const refs = productVideoRefs(products, ids);
  if (!withPhotos && !refs.length) throw new DownloadError("no_videos");

  let photos: PhotoDownload | null = null;
  const missing: number[] = [];
  if (withPhotos) {
    try {
      photos = await prepareProductPhotoDownload(ids, opts.photoMode || "main", (done, total) => onProgress?.({ done, total, stage: "photos" }), fetch, watermark);
      missing.push(...photos.missing);
    } catch (err) {
      // Products with videos only: their videos are still saved.
      if (!refs.length || !(err instanceof DownloadError) || (err.reason !== "no_photos" && err.reason !== "unreadable")) throw err;
      if (err.reason === "unreadable") missing.push(...ids);
    }
  }

  const videos: { name: string; blob: Blob }[] = [];
  for (let i = 0; i < refs.length; i++) {
    onProgress?.({ done: i, total: refs.length, stage: "videos" });
    const response = await askForFiles(fetch, "/api/admin/ai-studio/download", { ...refs[i], watermark });
    if (response.ok) videos.push({ name: decodeURIComponent(response.headers.get("X-File-Name") || "") || `lucerne-video-${i + 1}.mp4`, blob: await response.blob() });
    else missing.push(refs[i].productId);
  }
  onProgress?.({ done: refs.length, total: refs.length, stage: "videos" });

  const result = { photos: photos?.included ?? 0, videos: videos.length, missing: [...new Set(missing)] };
  const label = ids.length === 1 ? `product-${ids[0]}` : `${ids.length}-products`;
  if (!photos && !videos.length) throw new DownloadError("unreadable");
  if (!photos && videos.length === 1) saveBlob(videos[0].blob, videos[0].name);
  else if (photos && !videos.length) saveBlob(photos.blob, `lucerne-${label}-photos.zip`);
  else {
    const JSZip = (await import("jszip")).default;
    const archive = photos ? await JSZip.loadAsync(photos.blob) : new JSZip();
    for (const file of videos) archive.file(freeName(archive, photos ? `videos/${file.name}` : file.name), file.blob);
    // Photos and videos are already compressed: storing them is faster and loses nothing.
    saveBlob(await archive.generateAsync({ type: "blob", compression: "STORE" }), `lucerne-${label}-${photos ? "photos-videos" : "videos"}${watermark ? "-watermark" : ""}.zip`);
  }
  return result;
}
