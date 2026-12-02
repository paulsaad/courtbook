import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { SHRINK_TO, type Prepared } from "./playerPhoto";

/**
 * B3: the system photo picker only (no camera, no library permission: iOS 14+ and Android 13+ need none for it), one
 * image, square crop. Then shrunk on the phone to at most 1024 px as JPEG, which also drops the original's metadata;
 * the server re-encodes again anyway. Returns null when the person cancels.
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
  const ctx = ImageManipulator.manipulate(a.uri);
  if ((a.width ?? 0) > SHRINK_TO || (a.height ?? 0) > SHRINK_TO) ctx.resize(a.width >= a.height ? { width: SHRINK_TO } : { height: SHRINK_TO });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  return { uri: out.uri, type: "image/jpeg", size: null };
}
