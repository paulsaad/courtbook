/**
 * The square crop the player chooses before saving (photo UX, 18 Dec): pure geometry, then one browser encode.
 *
 * The view is a square window over the photo. At zoom 1 the photo just covers the window (its shorter side fits); zoom
 * up to ZOOM_MAX shows less of it. The chosen square, in the photo's own pixels, is what gets encoded and sent: the
 * server's centred square crop of a square is the square itself, so the stored picture (256 px) and the copy that is
 * screened (at most 640 px) are exactly what the player saw.
 *
 * Sending OUT_MAX px (not the 1024 px long side sent before) cuts the upload to roughly a quarter and still gives the
 * screening its full 640 px. This is a transport and framing step only: the server decodes and re-encodes whatever
 * arrives, so a client that skips or fakes it changes nothing about what is stored or how it is checked.
 */
export const OUT_MAX = 640;
export const ZOOM_MAX = 4;
/** The app's upload quality (aux/093-photo-ux: 0.90 at 640 px; no visible difference from 1024 px at the stored 256). */
export const JPEG_QUALITY = 0.9;
/** Never zoom in so far that the chosen square is smaller than the stored picture (256 px), when the photo allows it. */
export const MIN_SIDE = 256;

export type View = { zoom: number; cx: number; cy: number };   // cx, cy: the window's centre in photo pixels
export type Square = { sx: number; sy: number; side: number };

export function maxZoom(w: number, h: number): number {
  return Math.max(1, Math.min(ZOOM_MAX, Math.min(w, h) / MIN_SIDE));
}

export function initialView(w: number, h: number): View {
  return { zoom: 1, cx: w / 2, cy: h / 2 };
}

/** The visible square, kept inside the photo. */
export function square(w: number, h: number, v: View): Square {
  const side = Math.min(w, h) / v.zoom;
  const cx = Math.min(Math.max(v.cx, side / 2), w - side / 2);
  const cy = Math.min(Math.max(v.cy, side / 2), h - side / 2);
  return { sx: cx - side / 2, sy: cy - side / 2, side };
}

/** The same view, with its centre moved back inside the photo (after a drag or a zoom out). */
export function clampView(w: number, h: number, v: View): View {
  const zoom = Math.min(Math.max(v.zoom, 1), maxZoom(w, h));
  const s = square(w, h, { ...v, zoom });
  return { zoom, cx: s.sx + s.side / 2, cy: s.sy + s.side / 2 };
}

/** A drag of (dx, dy) screen pixels on a window `size` px wide: the photo follows the finger. */
export function drag(w: number, h: number, v: View, dx: number, dy: number, size: number): View {
  const perPx = square(w, h, v).side / size;   // photo pixels per screen pixel
  return clampView(w, h, { ...v, cx: v.cx - dx * perPx, cy: v.cy - dy * perPx });
}

export function zoomTo(w: number, h: number, v: View, zoom: number): View {
  return clampView(w, h, { ...v, zoom });
}

/** The size the chosen square is sent at: OUT_MAX, or the square's own size when smaller (no upscaling). */
export function outSide(s: Square): number {
  return Math.max(1, Math.min(OUT_MAX, Math.round(s.side)));
}

export type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void };

/**
 * Types a chosen file may have that can hold an animation. createImageBitmap takes ONE still from such a file (the HTML
 * standard: the format's default image, else its first frame; for a GIF, its first frame), so what the crop shows, what
 * is encoded and sent, and therefore what is screened and published are the same still. An <img> element does not
 * promise that: drawing an animated image draws whichever frame is current. So these types are read only through
 * createImageBitmap; a browser that cannot do that says it cannot read the file (19 Dec, Paul: GIF → its first frame).
 */
/** What the website's picker offers (19 Dec, Paul): the formats the server takes, plus GIF and HEIC/HEIF, which the
 *  browser decodes and re-encodes here as a still JPEG. The server itself still takes only JPEG, PNG and WebP. */
export const PICK_TYPES = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif";

const MAY_ANIMATE = /^image\/(gif|png|apng|webp|avif)$/i;

/** Decode a chosen file upright (EXIF orientation applied). null: the browser cannot read it. */
export async function decodePhoto(file: Blob): Promise<Decoded | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const b = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: b, width: b.width, height: b.height, close: () => b.close() };
    } catch { /* an older browser or an unusual file: try an image element, for stills only */ }
  }
  if (MAY_ANIMATE.test(file.type) || /\.(gif|png|apng|webp|avif)$/i.test((file as File).name ?? "")) return null;
  if (typeof Image === "undefined" || typeof URL?.createObjectURL !== "function") return null;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) return null;
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Encode the chosen square as a JPEG (JPEG_QUALITY, the app's 0.90). null: the browser could not encode it. */
export async function encodeSquare(d: Decoded, s: Square): Promise<Blob | null> {
  const out = outSide(s);
  const canvas = document.createElement("canvas");
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(d.source, s.sx, s.sy, s.side, s.side, 0, 0, out, out);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", JPEG_QUALITY));
  // a browser that cannot make a JPEG returns PNG (much larger): refuse that rather than send it
  return blob && blob.type === "image/jpeg" ? blob : null;
}
