/**
 * 18 Dec (WS2): the geometry of the photo crop screen, kept apart from the gestures so it can be tested exactly.
 * A square viewport of side V shows the image scaled to COVER it (scale 1 = the short side fills V), zoomed by z (1–MAX_ZOOM)
 * and moved by (tx, ty) from the centre. The image always covers the viewport: no empty edge can be chosen.
 */
import type { CropRect } from "./photoPicker";

export const MAX_ZOOM = 4;
/** 18 Dec (photo UX): the stored photo is 256 px. Zooming never cuts a square smaller than that from the working copy,
 *  so a strong zoom cannot make the saved photo blurry (a photo whose short side is under 256 px cannot zoom at all). */
export const MIN_CUT = 256;
export const maxZoomFor = (w: number, h: number) => Math.min(MAX_ZOOM, Math.max(1, Math.min(w, h) / MIN_CUT));
export type View = { z: number; tx: number; ty: number };

/** Pixels on screen per image pixel at zoom z. */
export const scaleOf = (V: number, w: number, h: number, z: number) => (V / Math.min(w, h)) * z;

export function clampView(v: View, V: number, w: number, h: number): View {
  const z = Math.min(maxZoomFor(w, h), Math.max(1, Number.isFinite(v.z) ? v.z : 1));
  const s = scaleOf(V, w, h, z);
  const mx = Math.max(0, (w * s - V) / 2), my = Math.max(0, (h * s - V) / 2);
  const c = (t: number, m: number) => Math.min(m, Math.max(-m, Number.isFinite(t) ? t : 0));
  return { z, tx: c(v.tx, mx), ty: c(v.ty, my) };
}

/** The square of the image under the viewport, in image pixels. */
export function rectOf(v: View, V: number, w: number, h: number): CropRect {
  const { z, tx, ty } = clampView(v, V, w, h);
  const s = scaleOf(V, w, h, z);
  const side = V / s;
  return { originX: w / 2 - tx / s - side / 2, originY: h / 2 - ty / s - side / 2, width: side, height: side };
}

/** Pinch about the viewport centre: the zoom changes by `ratio`, and the point under the centre stays under it. */
export function zoomBy(v: View, ratio: number, V: number, w: number, h: number): View {
  const next = clampView({ ...v, z: v.z * ratio }, V, w, h);
  const k = next.z / v.z;
  return clampView({ z: next.z, tx: v.tx * k, ty: v.ty * k }, V, w, h);
}
