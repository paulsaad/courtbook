import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { File, Paths } from "expo-file-system";
import { SHRINK_TO, type Prepared } from "./playerPhoto";

/**
 * B3: the system photo picker only (no camera, no library permission: iOS 14+ and Android 13+ need none for it), one
 * image, square crop. Then shrunk on the phone to at most 1024 px as JPEG, which also drops the original's metadata;
 * the server re-encodes again anyway. Returns null when the person cancels.
 *
 * Two temporary files are made in the app's cache: the picker's copy of the chosen image and the shrunk JPEG. Both are
 * listed in `temp` and deleted with deleteTemp() once the upload is over (sent, refused, abandoned or failed). The
 * in-memory-only avatar cache (cachePolicy "memory") is about displayed pictures; it does not cover these files.
 */
export async function pickSquarePhoto(): Promise<Prepared | null> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
    allowsMultipleSelection: false,
    exif: false,
    quality: 1,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const temp = [a.uri];
  try {
    const ctx = ImageManipulator.manipulate(a.uri);
    if ((a.width ?? 0) > SHRINK_TO || (a.height ?? 0) > SHRINK_TO) ctx.resize(a.width >= a.height ? { width: SHRINK_TO } : { height: SHRINK_TO });
    const img = await ctx.renderAsync();
    const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    temp.push(out.uri);
    return { uri: out.uri, type: "image/jpeg", size: null, temp };
  } catch (e) {
    deleteTemp(temp);
    throw e;
  }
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
