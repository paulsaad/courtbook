import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { File, Paths } from "expo-file-system";
import { SHRINK_TO, type Prepared } from "./playerPhoto";

/**
 * B3: the system photo picker only (no camera, no library permission: iOS 14+ and Android 13+ need none for it), one
 * image. Then cropped to the centre square and shrunk on the phone to at most 640 px as JPEG, in one pass, which also
 * drops the original's metadata; the server re-encodes again anyway. Returns null when the person cancels.
 *
 * Speed (iPhone 11, 5 Dec: opening the picker and choosing a photo were both slow, with nothing on screen meanwhile):
 *   - allowsEditing made iOS use its older UIImagePickerController instead of the system photo picker (PHPicker,
 *     expo-image-picker ImagePickerModule.swift); it is slower to open and returns only after its own crop export.
 *     No picker editing now: the round avatar uses the centre square, cropped here.
 *   - quality 1 with the default ("automatic"/compatible) representation made iOS transcode the full-size HEIC photo to
 *     JPEG before returning it, and the shrink then decoded the full image again. "current" keeps the original file
 *     (no transcoding); the single crop-and-shrink below is the only re-encode.
 * `onPicked` is told the chosen photo as soon as the picker returns, before preparing it, so the sheet can show it
 * (marked as not saved) and say what is happening.
 *
 * Two temporary files are made in the app's cache: the picker's copy of the chosen image and the shrunk JPEG. Both are
 * listed in `temp` and deleted with deleteTemp() once the upload is over (sent, refused, abandoned or failed). The
 * in-memory-only avatar cache (cachePolicy "memory") is about displayed pictures; it does not cover these files.
 */
export async function pickSquarePhoto(onPicked?: (uri: string) => void): Promise<Prepared | null> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    allowsMultipleSelection: false,
    exif: false,
    quality: 1,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const temp = [a.uri];
  try { onPicked?.(a.uri); } catch { /* showing it is best effort */ }
  try {
    const ctx = ImageManipulator.manipulate(a.uri);
    const crop = centreSquare(a.width ?? 0, a.height ?? 0);
    if (crop) ctx.crop(crop);
    const side = crop ? crop.width : Math.min(a.width ?? 0, a.height ?? 0);
    if (side > SHRINK_TO) ctx.resize({ width: SHRINK_TO, height: SHRINK_TO });
    const img = await ctx.renderAsync();
    const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    temp.push(out.uri);
    return { uri: out.uri, type: "image/jpeg", size: null, temp };
  } catch (e) {
    deleteTemp(temp);
    throw e;
  }
}

/**
 * 18 Dec (WS2, Paul: "crop and preview"): the picked photo, upright, for the crop screen. Decoding through the image
 * manipulator applies the photo's orientation (a sideways phone photo arrives the right way up), and the working copy is
 * at most WORK_SIDE px (fast to show and to pan), JPEG without metadata. Its exact size is what the crop is measured in.
 * null when the person cancels. The picker's own copy and the working copy are both temporary (deleteTemp).
 */
export const WORK_SIDE = 1600;   // 18 Dec: the crop screen needs no more (a 4× zoom still gives ≥ 400 px for a 256 px photo)
export type Picked = { uri: string; width: number; height: number; temp: string[] };
export async function pickPhoto(onPicked?: (uri: string) => void): Promise<Picked | null> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"], allowsEditing: false, allowsMultipleSelection: false, exif: false, quality: 1,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  try { onPicked?.(a.uri); } catch { /* showing it is best effort */ }
  return uprightCopy(a.uri);
}

/**
 * The camera, only in a binary that has it (cameraInBinary). Asks the system permission first; refused: null with a
 * reason the sheet shows (and the way to the phone's Settings). Then the same upright working copy as the picker.
 */
export type CameraOutcome = { photo: Picked } | { refused: true } | null;
export async function takePhoto(): Promise<CameraOutcome> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return { refused: true };
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], allowsEditing: false, exif: false, quality: 1, cameraType: ImagePicker.CameraType.front });
  if (r.canceled || !r.assets?.[0]) return null;
  const photo = await uprightCopy(r.assets[0].uri);
  return { photo };
}

async function uprightCopy(uri: string): Promise<Picked> {
  const temp = [uri];
  try {
    // 18 Dec (photo UX): ONE decode, downsampled while decoding (expo-image-manipulator 58 load options, native in the
    // installed builds 4 and 5): a 12 MP phone photo is never decoded at full size, and the orientation is baked in by
    // the decoder (iOS ImageDownsampling.swift, Android ImageDownsampling.kt). Before: a full-size render only to read
    // the size, then a second full decode to resize.
    const img = await ImageManipulator.manipulate(uri, { maxWidth: WORK_SIDE, maxHeight: WORK_SIDE }).renderAsync();
    const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
    temp.push(out.uri);
    return { uri: out.uri, width: img.width, height: img.height, temp };
  } catch (e) { deleteTemp(temp); throw e; }
}

/** The square chosen on the crop screen, in the working copy's pixels; cut and shrunk to ≤ SHRINK_TO (640), JPEG 0.90. */
export type CropRect = { originX: number; originY: number; width: number; height: number };
export async function cropPhoto(p: Picked, rect: CropRect): Promise<Prepared> {
  const r = clampRect(rect, p.width, p.height);
  const ctx = ImageManipulator.manipulate(p.uri);
  ctx.crop(r);
  if (r.width > SHRINK_TO) ctx.resize({ width: SHRINK_TO, height: SHRINK_TO });
  const img = await ctx.renderAsync();
  // 18 Dec: JPEG 0.90 at ≤ 640 px (measured against an ideal crop: no visible difference from the former 1024 px at 0.85,
  // and still about a third smaller)
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  return { uri: out.uri, type: "image/jpeg", size: null, temp: [...p.temp, out.uri] };
}

/** A square inside the image, whole pixels: what the crop screen asks for, never beyond the image's edges. */
export function clampRect(r: CropRect, w: number, h: number): CropRect {
  const side = Math.max(1, Math.min(Math.round(r.width), w, h));
  const x = Math.min(Math.max(0, Math.round(r.originX)), w - side);
  const y = Math.min(Math.max(0, Math.round(r.originY)), h - side);
  return { originX: x, originY: y, width: side, height: side };
}

/** The centre square of a w × h image; null when it is already square or its size is unknown. */
export function centreSquare(w: number, h: number): { originX: number; originY: number; width: number; height: number } | null {
  if (!(w > 0 && h > 0) || w === h) return null;
  const side = Math.min(w, h);
  return { originX: Math.floor((w - side) / 2), originY: Math.floor((h - side) / 2), width: side, height: side };
}

/** Deletes the temporary files of a prepared photo. Only files inside the app's own cache: never anything else. */
export function deleteTemp(uris: readonly string[] | undefined, cacheUri: string = Paths.cache.uri): void {
  for (const uri of uris ?? []) {
    if (!uri.startsWith(cacheUri)) continue;
    try {
      const f = new File(uri);
      if (f.exists) f.delete();
    } catch { /* already gone, or the system cleared it: nothing to do */ }
  }
}
