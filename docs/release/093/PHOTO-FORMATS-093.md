# Photo formats — app qualification (Paul 19 Dec, option A final)

**Policy (both clients, same as Main's website):** every image the device's picker offers is accepted (JPEG, PNG, HEIC,
WebP, GIF), converted on the device to one still JPEG and uploaded. A GIF becomes a still: its first frame. The server
keeps its strict type rule (jpeg|png|webp by bytes; a GIF posted directly to `/api/player-photo` is refused) — Main's
tests. Screening and publication both derive from the uploaded bytes (route.ts; Main's same-picture route test).

## App pipeline (unchanged code; native modules from mobile/package-lock.json)

| Step | iOS | Android |
|---|---|---|
| Pick (`pickPhoto`, images only, no permission) | expo-image-picker 58.0.10: a GIF is re-exported **with all its frames** to a cache `.gif` (`ImageUtils.processGifData`) | system picker → cache copy of the original file |
| Decode to the working copy (`uprightCopy`, ≤1600 px, JPEG 0.90) | expo-image-manipulator 58.0.16: larger than 1600 → `CGImageSourceCreateThumbnailAtIndex(source, 0, …)` (**index 0** = first frame); otherwise `UIImage(data:)` (UIKit makes a single still image from GIF data — its first frame) | expo-image-loader 58.0.3 → Glide 5.0.5 `asBitmap()` (a still bitmap; Glide's bitmap decoders read a GIF's first frame) |
| Crop screen | shows the working JPEG only (test `photoCropPreview`) | same |
| Upload | the cropped JPEG of that working copy, nothing in between (test `photoFormats`) | same |

**Evidence status:** the first-frame result rests on the native source above (iOS: explicit index 0 for large images;
UIKit's documented still decode for small ones; Android: Glide's bitmap path). Unit tests cannot observe a native decoder.
**Not claimed as verified until device check 1.10 passes on both phones.** If a phone shows another frame, record which
(the frame shown on the crop screen) and report it: the picture shown, cut and uploaded are still the same one (tests),
so any discrepancy is only *which* still, not a mismatch between what is screened and what is published.

## Tests (mobile)
- `photoFormats.test.ts` (7): each of JPEG/PNG/HEIC/WebP/GIF accepted, decoded on the phone, saved as JPEG; picker images
  only; the upload is exactly the crop screen's file (`file` = the cropped JPEG, `image/jpeg`).
- `photoCropPreview.test.tsx` (1): the crop frame and preview show the working copy only, never the picked file.
- Already covered (unchanged): cancel on the crop screen (`photoCrop`), failed upload keeps the old photo, refused
  replacement, removal and failed removal, no answer (`playerPhoto`, `profilePhotoHeader`), camera refused (`photoCrop`),
  temporary files deleted (`photoTempFiles`).
