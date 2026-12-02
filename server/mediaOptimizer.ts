import sharp from "sharp";
import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";
import fs from "fs";

const execFileAsync = promisify(execFile);

/**
 * Optimizes an uploaded image using Sharp.
 * - Converts to WebP (modern, ~30-50% smaller than JPEG)
 * - Caps width at 1600px (enough for any display, including 2× retina)
 * - Quality 82 — visually lossless for fashion photography
 * - Preserves full color fidelity and sharp edges
 * Returns the path of the optimized file (replaces the original).
 */
export async function optimizeImage(filePath: string): Promise<string> {
  const dir = path.dirname(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath, ext);
  const outPath = path.join(dir, `${base}.webp`);

  await sharp(filePath)
    .rotate()                    // auto-rotate from EXIF (fixes sideways phone photos)
    .resize({
      width: 1600,
      height: 2200,
      fit: "inside",             // never upscale; keep aspect ratio
      withoutEnlargement: true,
    })
    .webp({
      quality: 82,               // sweet spot: premium quality + fast loading
      effort: 4,                 // balanced encode speed
      smartSubsample: true,
    })
    .toFile(outPath);

  // Remove original if it's a different file (e.g., .jpg → .webp)
  if (outPath !== filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }

  return outPath;
}

/** What an uploaded video file holds: its picture and sound tracks. */
export interface VideoProbe {
  hasAudio: boolean;
  videoCodec: string;
  audioCodec: string;
  width: number;
}

/** Reads the tracks of a video file. Null when the file cannot be read at all. */
export async function probeVideo(filePath: string): Promise<VideoProbe | null> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width", "-of", "json", filePath],
      { maxBuffer: 4 * 1024 * 1024 },
    );
    const streams: any[] = JSON.parse(String(stdout || "{}")).streams || [];
    const video = streams.find((stream) => stream.codec_type === "video");
    const audio = streams.find((stream) => stream.codec_type === "audio");
    return {
      hasAudio: Boolean(audio),
      videoCodec: String(video?.codec_name || "").toLowerCase(),
      audioCodec: String(audio?.codec_name || "").toLowerCase(),
      width: Number(video?.width) || 0,
    };
  } catch {
    // No ffprobe on this server: ffmpeg prints the same track list when it is given only an input.
    try {
      await execFileAsync("ffmpeg", ["-hide_banner", "-i", filePath], { maxBuffer: 4 * 1024 * 1024 });
      return null;
    } catch (err: any) {
      const text = String(err?.stderr || "");
      if (!/Stream #/.test(text)) return null;
      const video = text.match(/Stream #[^\n]*Video: ([A-Za-z0-9_]+)[^\n]*?\b(\d{2,5})x(\d{2,5})\b/);
      const audio = text.match(/Stream #[^\n]*Audio: ([A-Za-z0-9_]+)/);
      return {
        hasAudio: Boolean(audio),
        videoCodec: video ? video[1].toLowerCase() : "",
        audioCodec: audio ? audio[1].toLowerCase() : "",
        width: video ? Number(video[2]) : 0,
      };
    }
  }
}

/**
 * The copy of an uploaded video that KEEPS its sound — for posting to Instagram, TikTok and
 * WhatsApp. The shop itself never shows this file: the site plays the silent video.mp4.
 * H.264 + AAC MP4, at most 1080px wide, ready for every social app.
 * Returns null when the upload has no sound, or the copy could not be made (the upload
 * itself still goes through).
 */
export async function makeSocialCopy(
  sourcePath: string,
  outPath: string,
  probe?: VideoProbe | null,
): Promise<string | null> {
  const info = probe === undefined ? await probeVideo(sourcePath) : probe;
  if (!info || !info.hasAudio) return null;
  // Already H.264 with AAC sound and not too big: kept exactly as it is, only re-packed.
  const keepAsIs = info.videoCodec === "h264" && info.audioCodec === "aac" && info.width > 0 && info.width <= 1080;
  const args = keepAsIs
    ? ["-i", sourcePath, "-map", "0:v:0", "-map", "0:a:0", "-c", "copy", "-movflags", "+faststart", "-y", outPath]
    : [
        "-i", sourcePath,
        "-map", "0:v:0",
        "-map", "0:a:0",
        "-vf", "scale='min(1080,iw)':-2",
        "-c:v", "libx264",
        "-crf", "20",
        "-preset", "veryfast",
        "-profile:v", "high",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "192k",
        "-ar", "48000",
        "-ac", "2",
        "-movflags", "+faststart",
        "-y", outPath,
      ];
  try {
    await execFileAsync("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], { maxBuffer: 16 * 1024 * 1024 });
    const stat = await fs.promises.stat(outPath).catch(() => null);
    if (!stat || stat.size === 0) throw new Error("empty output");
    return outPath;
  } catch (err: any) {
    console.warn("[media] could not keep the video's sound copy:", err?.message || err);
    await fs.promises.rm(outPath, { force: true }).catch(() => {});
    return null;
  }
}

/**
 * Compresses and resizes a portrait fashion video using FFmpeg.
 * - Portrait 1080×1920 (9:16) → 720×1280 (smaller, loads faster)
 * - H.264 with CRF 26 — sharp quality, half the file size
 * - The site file is SILENT: the shop never plays sound
 * - When the upload has sound, a second copy WITH the sound is kept for social posting
 * - Also generates a poster thumbnail (first frame, saved as WebP)
 * Returns { videoPath, posterPath, socialPath? } — all beside the upload
 */
export interface OptimizeVideoOptions {
  /** Widest the stored video may be. Default 720 (uploaded phone videos). */
  maxWidth?: number;
  /** H.264 quality: lower is better. Default 26. */
  crf?: number;
  /**
   * The file is already a finished, web-ready H.264 MP4 (AI studio clips are encoded once, at
   * high quality). It is stored as it is — encoding it a second time would only lose quality.
   */
  passthrough?: boolean;
  /** Keep a copy with the video's own sound for social posting. Default true. */
  keepSound?: boolean;
}

export async function optimizeVideo(
  filePath: string,
  options: OptimizeVideoOptions = {},
): Promise<{ videoPath: string; posterPath: string; socialPath?: string }> {
  const maxWidth = Math.max(240, Math.min(2160, Math.round(options.maxWidth || 720)));
  const crf = Math.max(14, Math.min(34, Math.round(options.crf || 26)));
  const dir = path.dirname(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath, ext);
  const outVideo = path.join(dir, `${base}_opt.mp4`);
  const outPoster = path.join(dir, `${base}_poster.webp`);
  const outSocial = path.join(dir, `${base}_social.mp4`);

  // Step 0: the uploaded sound is kept in its own copy, for posting to Instagram and the
  // other apps. Made before anything else, while the untouched upload is still here.
  let socialPath: string | undefined;
  if (!options.passthrough && options.keepSound !== false) {
    socialPath = (await makeSocialCopy(filePath, outSocial)) || undefined;
  }

  // Step 1: Compress + resize the video
  // -vf scale: resize to max 720px wide, keep aspect ratio, divisible by 2 (codec req)
  // -crf 26: good quality, roughly half the bitrate of default
  // -preset fast: fast encode, reasonable compression
  // -movflags +faststart: put index at front so video starts playing immediately
  // -an: the site copy has no sound — the shop never plays it (the sound lives in socialPath)
  try {
    if (options.passthrough) {
      await fs.promises.copyFile(filePath, outVideo);
    } else {
      await execFileAsync("ffmpeg", [
        "-i", filePath,
        "-vf", `scale='min(${maxWidth},iw)':-2`,
        "-c:v", "libx264",
        "-crf", String(crf),
        "-preset", "fast",
        "-profile:v", "main",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-an",
        "-y",
        outVideo,
      ]);
    }

    // Step 2: Extract poster frame (frame at 0.5s for a non-black first frame)
    await execFileAsync("ffmpeg", [
      "-i", outVideo,
      "-ss", "0.5",
      "-frames:v", "1",
      "-vf", `scale='min(${options.passthrough ? 1080 : maxWidth},iw)':-2`,
      "-y",
      outPoster,
    ]);
  } catch (err) {
    // The upload failed: do not leave its sound copy behind on its own.
    if (socialPath) await fs.promises.rm(socialPath, { force: true }).catch(() => {});
    throw err;
  }

  // Remove original large file
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

  return { videoPath: outVideo, posterPath: outPoster, socialPath };
}
