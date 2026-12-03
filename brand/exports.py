#!/usr/bin/env python3
"""
MatchSlot native artwork exports (B2, 3 Dec 2026). Reproducible: every derived file is made here from an approved
original in brand/approved/MatchSlot_Approved_Brand_Complete, by technical operations only. Nothing is redrawn,
retouched, traced or regenerated. Run from the repository root:

    python3 brand/exports.py            # writes the files below
    python3 brand/exports.py --check    # verifies the committed files are what this script makes: copies byte for
                                        # byte, generated images pixel for pixel (PNG compression differs between
                                        # zlib builds, so encoded bytes are not compared for generated files)

Operations used, and nothing else:
  copy      byte-for-byte copy of the original
  crop      a rectangle of the original's own pixels, at its own scale
  pad       the canvas extended with one flat colour sampled from the original's own background
  resize    Lanczos resampling, same aspect ratio (no stretching)
  feather   background pixels AROUND the artwork faded to transparent with distance from it, so the icon's own background
            gradient blends into the flat adaptive-icon background colour without a square seam. The opacity of every
            artwork pixel (clock, sector, flame, athletes, arc, lettering, and HALO_PX of background around them) is
            unchanged; only plain background farther out becomes transparent.

Derived files:
  mobile/assets/icon.png                    copy of 02_iOS/MatchSlot_iOS.png (1024 RGB, no alpha: App Store icon)
  mobile/assets/favicon.png                 copy of 08_Favicon/MatchSlot_Favicon_A_48.png (the app's web build only)
  mobile/assets/android-icon-foreground.png 02_iOS icon with its background feathered (above), resized to 549 px (0.536),
                                            centred on a transparent 1024 canvas. Every artwork pixel lies within the
                                            66 dp safe zone (radius 313 px of 1024).
  (adaptive background)                     flat colour ADAPTIVE_BG, sampled from the iOS icon's outer 20 px ring
  mobile/assets/splash-matchslot.png        crop of 05_Splash/MatchSlot_Splash.png around the composition (iOS)
  mobile/assets/splash-matchslot-android.png the same composition at native scale, padded with the splash's own
                                            background to a square whose inscribed 2/3 circle contains it (Android 12+
                                            shows the splash image inside a circle of 2/3 of its box)
  brand/exports/google-play-icon-512.png    03_Google_Play visual resized 1254 → 512 (Play Console icon)
  mobile/assets/brand/website-logo.png      copy of 06_Website/MatchSlot_Website_A.png (Home header, on its own dark tile)
  mobile/assets/brand/logo-light.png        09_Transparent/MatchSlot_Emerald_B.png (Transparent B, light surfaces) resized
                                            1254 → 512 with its alpha (sign-in screen, shown at most 160 dp)
"""
import hashlib
import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "brand/approved/MatchSlot_Approved_Brand_Complete"
IOS = SRC / "02_iOS/MatchSlot_iOS.png"
PLAY = SRC / "03_Google_Play/MatchSlot_Google_Play_Visual.png"
SPLASH = SRC / "05_Splash/MatchSlot_Splash.png"

ADAPTIVE_BG = "#003922"      # mean of the iOS icon's outer 20 px ring, (0.4, 56.7, 34.3) → #003922
SPLASH_BG = "#002A1A"        # the splash's own background: median pixel (0, 42, 26)
ADAPTIVE_SCALE = 549 / 1024  # 0.536: the farthest content pixel (584 px from centre) lands at 313 px = 33 dp of 108
CONTENT_THRESHOLD = 90       # summed RGB difference from ADAPTIVE_BG that counts as artwork (the background gradient stays below)
HALO_PX = 24                 # fully opaque background kept around the artwork (original 1024 px scale)
FADE_PX = 90                 # then fading to transparent over this distance (original scale)
SPLASH_MARGIN = 48           # px of the splash's own background kept around the composition (iOS crop)
SPLASH_THRESHOLD = 30        # summed RGB difference from the background that counts as composition


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def png(im):
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True)
    return b.getvalue()


def check_ring(path, ring=20):
    a = np.asarray(Image.open(path).convert("RGB")).astype(float)
    r = np.concatenate([a[:ring].reshape(-1, 3), a[-ring:].reshape(-1, 3), a[:, :ring].reshape(-1, 3), a[:, -ring:].reshape(-1, 3)])
    return "#%02X%02X%02X" % tuple(int(round(x)) for x in r.mean(0))


def adaptive_foreground():
    from scipy.ndimage import distance_transform_edt
    icon = Image.open(IOS).convert("RGB")
    assert icon.size == (1024, 1024)
    assert check_ring(IOS) == ADAPTIVE_BG, check_ring(IOS)
    a = np.asarray(icon).astype(int)
    art = np.abs(a - np.array(hexrgb(ADAPTIVE_BG))).sum(2) > CONTENT_THRESHOLD
    dist = distance_transform_edt(~art)                       # px from the nearest artwork pixel (0 on the artwork)
    t = np.clip((dist - HALO_PX) / FADE_PX, 0, 1)
    alpha = 1 - t * t * (3 - 2 * t)                           # smoothstep: 1 on and near the artwork, 0 far from it
    # and nothing reaches the icon's own square edge (no hard edge even where the artwork is close to it)
    y, x = np.mgrid[0:1024, 0:1024]
    edge = np.minimum.reduce([x, y, 1023 - x, 1023 - y]).astype(float)
    alpha = np.minimum(alpha, np.clip(edge / 40, 0, 1))
    assert alpha[art].min() > 0.99, "an artwork pixel would lose opacity"
    rgba = np.dstack([a.astype(np.uint8), (alpha * 255).round().astype(np.uint8)])
    side = round(1024 * ADAPTIVE_SCALE)
    small = Image.fromarray(rgba, "RGBA").resize((side, side), Image.LANCZOS)
    canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    off = (1024 - side) // 2
    canvas.paste(small, (off, off), small)
    return canvas


def splash_box():
    s = np.asarray(Image.open(SPLASH).convert("RGB")).astype(int)
    d = np.abs(s - np.array(hexrgb(SPLASH_BG))).sum(2) > SPLASH_THRESHOLD
    ys, xs = np.where(d)
    return xs.min(), ys.min(), xs.max(), ys.max(), xs, ys


def splash_ios():
    im = Image.open(SPLASH).convert("RGB")
    x0, y0, x1, y1, _, _ = splash_box()
    w, h = im.size
    box = (max(0, x0 - SPLASH_MARGIN), max(0, y0 - SPLASH_MARGIN), min(w, x1 + 1 + SPLASH_MARGIN), min(h, y1 + 1 + SPLASH_MARGIN))
    return im.crop(box)


def splash_android():
    im = Image.open(SPLASH).convert("RGB")
    x0, y0, x1, y1, xs, ys = splash_box()
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    r = float(np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2).max())
    side = int(np.ceil(3 * r)) + 2                     # the composition lies inside the inscribed circle of radius side/3
    side += side % 2
    canvas = Image.new("RGB", (side, side), hexrgb(SPLASH_BG))
    left, top = int(round(cx - side / 2)), int(round(cy - side / 2))
    # paste the original's own pixels at native scale; outside the original, the flat background
    src_box = (max(0, left), max(0, top), min(im.width, left + side), min(im.height, top + side))
    canvas.paste(im.crop(src_box), (src_box[0] - left, src_box[1] - top))
    return canvas


def play_icon():
    v = Image.open(PLAY).convert("RGB")
    assert v.size == (1254, 1254)
    return v.resize((512, 512), Image.LANCZOS)


def outputs():
    return {
        "mobile/assets/icon.png": IOS.read_bytes(),
        "mobile/assets/favicon.png": (SRC / "08_Favicon/MatchSlot_Favicon_A_48.png").read_bytes(),   # app's web build only
        "mobile/assets/android-icon-foreground.png": png(adaptive_foreground()),
        "mobile/assets/splash-matchslot.png": png(splash_ios()),
        "mobile/assets/splash-matchslot-android.png": png(splash_android()),
        "brand/exports/google-play-icon-512.png": png(play_icon()),
        # in-app branding (components/Brand.tsx)
        "mobile/assets/brand/website-logo.png": (SRC / "06_Website/MatchSlot_Website_A.png").read_bytes(),
        "mobile/assets/brand/logo-light.png": png(Image.open(SRC / "09_Transparent/MatchSlot_Emerald_B.png").convert("RGBA").resize((512, 512), Image.LANCZOS)),
    }


def same_pixels(a, b):
    x, y = Image.open(io.BytesIO(a)), Image.open(io.BytesIO(b))
    return x.format == y.format == "PNG" and x.mode == y.mode and x.size == y.size and x.tobytes() == y.tobytes()


def main():
    check = "--check" in sys.argv
    bad = 0
    for rel, data in outputs().items():
        p = ROOT / rel
        if check:
            same = p.exists() and (p.read_bytes() == data or same_pixels(p.read_bytes(), data))
            print(("ok   " if same else "DIFF ") + rel)
            bad |= not same
        else:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
            print(rel, hashlib.sha256(data).hexdigest())
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
