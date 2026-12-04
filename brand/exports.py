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
  extract   the icon's own background gradient (its glow), estimated from its own plain-background pixels: the
            artwork and MASK_PX around it are left out and the gradient is carried across them by normalised Gaussian
            convolution at broad scales (BG_SIGMAS, blended continuously), so it holds the glow and no shape of the
            artwork. The plain background differs from it by 2 levels of 255 typically (5 at the 95th percentile).
            Nothing is drawn or added.
  unmix     colour-to-alpha against that extracted gradient: every artwork pixel stays fully opaque with its original
            colour; the artwork's own soft light and shadow around it (flame glow, the lettering's shadow) become
            partly transparent with the least opacity that reproduces them exactly over the gradient (error ≤ 4 of
            255), fading out between MATTE_PX - MATTE_TAPER and MATTE_PX from the artwork; plain background becomes
            fully transparent. So the foreground carries no patch of background.

Derived files:
  mobile/assets/icon.png                    copy of 02_iOS/MatchSlot_iOS.png (1024 RGB, no alpha: App Store icon)
  mobile/assets/favicon.png                 copy of 08_Favicon/MatchSlot_Favicon_A_48.png (the app's web build only)
  mobile/assets/android-icon-foreground.png 02_iOS icon unmixed from its background gradient (above), resized to 549 px
                                            (0.536), centred on a transparent 1024 canvas. Every artwork pixel lies
                                            within the 66 dp safe zone (radius 313 px of 1024).
  mobile/assets/android-adaptive-background.png the icon's extracted background gradient, resized so the original square
                                            fills the 72 dp visible area (683 px of 1024): every launcher mask shows
                                            the gradient as the approved Android previews show it. The 18 dp margins
                                            that only parallax or pulse effects reveal continue its edge, softened
                                            with distance (the 72 dp area itself is the gradient, untouched).
  (adaptive background colour)              ADAPTIVE_BG, the icon's outer 20 px ring: fallback only
  mobile/assets/splash-matchslot.png        crop of 05_Splash/MatchSlot_Splash.png around the composition (iOS)
  mobile/assets/splash-matchslot-android.png the same composition at native scale, padded with the splash's own
                                            background to a square whose inscribed 2/3 circle contains it (Android 12+
                                            shows the splash image inside a circle of 2/3 of its box)
  brand/exports/google-play-icon-512.png    03_Google_Play visual resized 1254 → 512 (Play Console icon)
  mobile/assets/brand/website-logo.png      copy of 06_Website/MatchSlot_Website_A.png (Home header, on its own dark tile)
  mobile/assets/brand/logo-light.png        09_Transparent/MatchSlot_Emerald_B.png (Transparent B, light surfaces) resized
                                            1254 → 512 with its alpha (sign-in screen, shown at most 160 dp)
  brand/exports/emblem-on-light.png         the standalone emblem of 09_Transparent/MatchSlot_Emerald_B.png (emerald clock
                                            ring, for light surfaces): crop of its own pixels above the lettering, at
                                            native scale (canonical, shared with the website)
  brand/exports/emblem-on-dark.png          the same from 09_Transparent/MatchSlot_White_A.png (white ring, dark surfaces)
  mobile/assets/brand/emblem-on-light.png   emblem-on-light resized to 512 px on its longest side (Home header, 120 dp)
  mobile/assets/brand/emblem-on-dark.png    emblem-on-dark resized the same (dark bands, 128 dp)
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
MASK_PX = 60                 # background this close to the artwork is not used to estimate the gradient (its shadows)
MATTE_PX = 114               # the artwork's own light and shadow is looked for only this close to it (original scale)
NOISE = 4                    # a difference from the gradient below this many levels is plain background (its grain)
BG_SIGMAS = (96, 192, 384)   # Gaussian scales of the extracted gradient: the broad glow only, no shape of the artwork
MATTE_TAPER = 40             # px over which the artwork's own light and shadow fades out before MATTE_PX
EDGE_BAND = 24               # softening (px) of the background layer's margins beyond the visible 72 dp
SPLASH_MARGIN = 48           # px of the splash's own background kept around the composition (iOS crop)
SPLASH_THRESHOLD = 30        # summed RGB difference from the background that counts as composition
EMBLEM_ALPHA = 8             # alpha above which a transparent master's pixel is part of the emblem (its edge fringe below)
EMBLEM_APP_PX = 512          # longest side of the app copies (shown at most 128 dp: 384 px at 3x)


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


def normconv(img, known, sigmas):
    """Each pixel: the Gaussian-weighted mean of the KNOWN pixels around it. Coarsest scale first, then each finer
    scale blended in by how much known support it has there (a continuous weight: no contour where scales meet)."""
    from scipy.ndimage import gaussian_filter
    out = None
    for s in sorted(sigmas, reverse=True):
        num = np.dstack([gaussian_filter(img[..., c] * known, s, mode="nearest") for c in range(3)])
        den = gaussian_filter(known.astype(float), s, mode="nearest")
        est = num / np.maximum(den, 1e-12)[..., None]
        if out is None:
            assert den.min() > 1e-12
            out = est
        else:
            w = np.clip((den - 0.1) / 0.4, 0, 1)
            w = (w * w * (3 - 2 * w))[..., None]
            out = w * est + (1 - w) * out
    return out


@__import__("functools").lru_cache(maxsize=1)
def icon_layers():
    """The iOS icon split into its background gradient (RGB, float) and its artwork (RGB colour, alpha 0..1)."""
    from scipy.ndimage import distance_transform_edt
    icon = Image.open(IOS).convert("RGB")
    assert icon.size == (1024, 1024)
    assert check_ring(IOS) == ADAPTIVE_BG, check_ring(IOS)
    a = np.asarray(icon).astype(float)
    art = np.abs(a - np.array(hexrgb(ADAPTIVE_BG))).sum(2) > CONTENT_THRESHOLD
    dist = distance_transform_edt(~art)                       # px from the nearest artwork pixel (0 on the artwork)
    bg = normconv(a, dist > MASK_PX, list(BG_SIGMAS))
    d = a - bg
    up = np.where(d > 0, d / np.maximum(255 - bg, 1), 0)      # least opacity that reaches a lighter pixel
    dn = np.where(d < 0, -d / np.maximum(bg, 1), 0)           # ... or a darker one
    alpha = np.maximum(up, dn).max(2)
    alpha = np.where(np.abs(d).max(2) < NOISE, 0, alpha)
    taper = np.clip((MATTE_PX - dist) / MATTE_TAPER, 0, 1)        # the artwork's own light and shadow fades out
    alpha = alpha * taper * taper * (3 - 2 * taper)                # smoothly by MATTE_PX: no contour where it ends
    alpha = np.clip(np.where(art, 1, alpha), 0, 1)
    rgb = np.where(alpha[..., None] > 0, bg + d / np.maximum(alpha, 1e-6)[..., None], 0).clip(0, 255)
    assert (alpha[art] == 1).all() and (rgb[art] == a[art]).all(), "an artwork pixel would change"
    near = dist <= MATTE_PX - MATTE_TAPER
    assert np.abs(alpha[..., None] * rgb + (1 - alpha[..., None]) * bg - a)[near].max() <= 4.5, "not reproduced over its gradient"
    return bg, rgb, alpha


def adaptive_foreground():
    _, rgb, alpha = icon_layers()
    rgba = np.dstack([rgb, alpha * 255]).round().clip(0, 255).astype(np.uint8)
    side = round(1024 * ADAPTIVE_SCALE)
    small = Image.fromarray(rgba, "RGBA").resize((side, side), Image.LANCZOS)
    canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    off = (1024 - side) // 2
    canvas.paste(small, (off, off), small)
    return canvas


def adaptive_background():
    from scipy.ndimage import distance_transform_edt
    bg, _, _ = icon_layers()
    side = round(1024 * 72 / 108)                             # the original square fills the 72 dp visible area
    off = (1024 - side) // 2
    small = np.asarray(Image.fromarray(bg.round().clip(0, 255).astype(np.uint8)).resize((side, side), Image.LANCZOS)).astype(float)
    layer = np.zeros((1024, 1024, 3))
    inside = np.zeros((1024, 1024), bool)
    layer[off:off + side, off:off + side] = small
    inside[off:off + side, off:off + side] = True
    # the margins (outside the visible 72 dp; only a parallax or pulse effect shows them): each pixel continues the
    # nearest edge pixel of the gradient, softened with distance from the edge. The 72 dp area itself is not touched.
    from scipy.ndimage import gaussian_filter
    dout, (iy, ix) = distance_transform_edt(~inside, return_indices=True)
    ext = layer[iy, ix]
    soft = np.dstack([gaussian_filter(ext[..., c], EDGE_BAND, mode="nearest") for c in range(3)])
    k = np.clip(dout / (2 * EDGE_BAND), 0, 1)
    k = (k * k * (3 - 2 * k))[..., None]
    out = np.where(inside[..., None], layer, (1 - k) * ext + k * soft)
    return Image.fromarray(out.round().clip(0, 255).astype(np.uint8), "RGB")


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
        "mobile/assets/android-adaptive-background.png": png(adaptive_background()),
        "mobile/assets/splash-matchslot.png": png(splash_ios()),
        "mobile/assets/splash-matchslot-android.png": png(splash_android()),
        "brand/exports/google-play-icon-512.png": png(play_icon()),
        # in-app branding (components/Brand.tsx)
        "mobile/assets/brand/website-logo.png": (SRC / "06_Website/MatchSlot_Website_A.png").read_bytes(),
        "mobile/assets/brand/logo-light.png": png(Image.open(SRC / "09_Transparent/MatchSlot_Emerald_B.png").convert("RGBA").resize((512, 512), Image.LANCZOS)),
        # the canonical standalone emblem pair, shared by the website and the apps (Paul, 4 Dec)
        "brand/exports/emblem-on-light.png": png(emblem("MatchSlot_Emerald_B.png")),
        "brand/exports/emblem-on-dark.png": png(emblem("MatchSlot_White_A.png")),
        "mobile/assets/brand/emblem-on-light.png": png(app_size(emblem("MatchSlot_Emerald_B.png"))),
        "mobile/assets/brand/emblem-on-dark.png": png(app_size(emblem("MatchSlot_White_A.png"))),
    }


def emblem(name):
    """The standalone emblem of a transparent master (09_Transparent): crop of the master's own pixels above the
    wordmark, cut at the first fully transparent row band below the emblem, then trimmed to the emblem's visible
    pixels (alpha > EMBLEM_ALPHA). Nothing is resized, recoloured or retouched."""
    m = Image.open(SRC / "09_Transparent" / name).convert("RGBA")
    assert m.size == (1254, 1254)
    a = np.asarray(m)[:, :, 3]
    rows = (a > EMBLEM_ALPHA).sum(axis=1)
    cut = next(y for y in range(800, 1100) if rows[y] == 0)          # the empty band between emblem and lettering
    ys, xs = np.nonzero(a[:cut] > EMBLEM_ALPHA)
    return m.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def app_size(im, longest=EMBLEM_APP_PX):
    w, h = im.size
    k = longest / max(w, h)
    return im.resize((round(w * k), round(h * k)), Image.LANCZOS)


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
