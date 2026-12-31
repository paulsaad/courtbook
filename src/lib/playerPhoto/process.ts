import "server-only";
import sharp from "sharp";
import { PHOTO } from "./shared";

/** Refuse to decode anything larger than this many pixels (a small file can declare a huge image). */
export const MAX_INPUT_PIXELS = 40_000_000;
/**
 * The only formats decoded, judged from the file's own bytes (never its name or declared type). Phones and browsers
 * deliver photos as JPEG, PNG or WebP (an iPhone converts HEIC when a photo is picked for upload). Everything else
 * the image library could read is refused before decoding: SVG (a script-like format with external references and
 * expensive filters), TIFF, GIF, PDF, AVIF/HEIF and the rest are not needed and only widen what reaches the decoder.
 */
export const ACCEPTED_FORMATS = ["jpeg", "png", "webp"] as const;

export type Processed =
  | { ok: true; webp: Buffer; width: number; height: number }
  | { ok: false; reason: "not_image" | "too_large" };

/**
 * Decode what was uploaded (JPEG, PNG or WebP only, read from its bytes) and re-encode it as a small square WebP; an
 * animated image keeps its first frame only. Decoding proves it is an image whatever its
 * name or declared type; re-encoding carries no metadata across, so EXIF — including a phone's GPS position — is gone;
 * the EXIF orientation is applied first so the photo is not stored sideways. Quality steps down until it fits.
 */
export async function processPhoto(input: Buffer): Promise<Processed> {
  if (input.byteLength > PHOTO.maxInput) return { ok: false, reason: "too_large" };
  try {
    const kind = (await sharp(input, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
    if (!(ACCEPTED_FORMATS as readonly string[]).includes(kind ?? "")) return { ok: false, reason: "not_image" };
    for (const quality of [80, 65, 50]) {
      const webp = await sharp(input, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize(PHOTO.size, PHOTO.size, { fit: "cover", position: "centre" })
        .webp({ quality })
        .toBuffer();
      if (webp.byteLength <= PHOTO.maxOutput) {
        const meta = await sharp(webp).metadata();
        return { ok: true, webp, width: meta.width ?? PHOTO.size, height: meta.height ?? PHOTO.size };
      }
    }
    return { ok: false, reason: "too_large" };
  } catch {
    return { ok: false, reason: "not_image" };
  }
}
