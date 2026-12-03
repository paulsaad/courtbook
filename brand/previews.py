#!/usr/bin/env python3
"""
Platform SIMULATIONS of the native artwork (not screenshots from a device). Writes brand/previews/*.png.
  - Android adaptive icon: foreground composited on the background colour (108 dp canvas), the 72 dp visible area,
    then each launcher mask: circle, rounded square, squircle, teardrop; plus the 66 dp safe-zone overlay.
  - iOS icon: the 1024 icon under the iOS corner mask (continuous-corner approximation).
  - Splash: iOS (storyboard: image centred at imageWidth pt on the background colour) at three phone sizes;
    Android 12+ (SplashScreen API: the image in a 288 dp box, visible inside a 192 dp circle) at three sizes.
  - Staging vs production icons side by side.
Run from the repository root: python3 brand/previews.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "brand/previews"
A = ROOT / "mobile/assets"
SS = 4  # supersampling for smooth mask edges


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def font(size):
    for f in ["/home/claude/b2-brand/mobile/assets/fonts/Inter_600SemiBold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]:
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


def mask(shape, n):
    m = Image.new("L", (n * SS, n * SS), 0)
    d = ImageDraw.Draw(m)
    N = n * SS
    if shape == "circle":
        d.ellipse((0, 0, N - 1, N - 1), fill=255)
    elif shape == "rounded square":
        d.rounded_rectangle((0, 0, N - 1, N - 1), radius=int(N * 0.18), fill=255)
    elif shape == "squircle":
        y, x = np.mgrid[0:N, 0:N]
        u, v = (2 * x / (N - 1) - 1), (2 * y / (N - 1) - 1)
        m = Image.fromarray(((np.abs(u) ** 5 + np.abs(v) ** 5) <= 1).astype(np.uint8) * 255, "L")
    elif shape == "teardrop":
        d.ellipse((0, 0, N - 1, N - 1), fill=255)
        d.rectangle((N // 2, N // 2, N - 1, N - 1), fill=255)
    elif shape == "ios":
        d.rounded_rectangle((0, 0, N - 1, N - 1), radius=int(N * 0.2237), fill=255)
    return m.resize((n, n), Image.LANCZOS)


def label(im, text, pad=40, bg=(244, 244, 242)):
    w, h = im.size
    c = Image.new("RGB", (w, h + pad), bg)
    c.paste(im, (0, 0), im if im.mode == "RGBA" else None)
    ImageDraw.Draw(c).text((w // 2, h + pad // 2), text, fill=(20, 20, 20), font=font(18), anchor="mm")
    return c


def adaptive_full(fg_path, bg, shift=(0, 0)):
    """bg: a colour (#RRGGBB) or a background-layer image path. shift: the foreground moved against the background,
    as a launcher's parallax or pulse effect may do (the reason for the 18 dp margins)."""
    fg = Image.open(fg_path).convert("RGBA")
    if str(bg).startswith("#"):
        full = Image.new("RGBA", fg.size, hexrgb(bg) + (255,))
    else:
        full = Image.open(bg).convert("RGBA").resize(fg.size, Image.LANCZOS)
    dx, dy = shift
    n = fg.width
    full.alpha_composite(fg.crop((max(0, -dx), max(0, -dy), n - max(0, dx), n - max(0, dy))), dest=(max(0, dx), max(0, dy)))
    return full


def adaptive_previews(fg_path, bg_hex, name):
    full = adaptive_full(fg_path, bg_hex)
    n = full.width
    vis = full.crop((n // 6, n // 6, n - n // 6, n - n // 6))      # 72 dp of 108: what any launcher may show
    tiles = []
    # the full 108 dp layer with the visible area and the 66 dp safe zone drawn on it
    g = full.copy().convert("RGB")
    d = ImageDraw.Draw(g)
    d.rectangle((n // 6, n // 6, n - n // 6, n - n // 6), outline=(255, 214, 0), width=6)
    r = n * 33 / 108
    d.ellipse((n / 2 - r, n / 2 - r, n / 2 + r, n / 2 + r), outline=(0, 200, 255), width=6)
    tiles.append(label(g.resize((300, 300), Image.LANCZOS), "layer: 72 dp (yellow), 66 dp safe (blue)"))
    for shape in ["circle", "rounded square", "squircle", "teardrop"]:
        v = vis.resize((300, 300), Image.LANCZOS)
        v.putalpha(mask(shape, 300))
        tiles.append(label(v, shape))
    W = sum(t.width for t in tiles) + 20 * (len(tiles) + 1)
    H = max(t.height for t in tiles) + 80
    sheet = Image.new("RGB", (W, H), (244, 244, 242))
    ImageDraw.Draw(sheet).text((20, 20), f"{name} — Android adaptive icon, PLATFORM SIMULATION (not a device screenshot)", fill=(0, 0, 0), font=font(20))
    x = 20
    for t in tiles:
        sheet.paste(t, (x, 60))
        x += t.width + 20
    return sheet


def ios_icon(path, title):
    im = Image.open(path).convert("RGB").resize((300, 300), Image.LANCZOS).convert("RGBA")
    im.putalpha(mask("ios", 300))
    return label(im, title)


def phone(w_pt, h_pt, bg_hex, img, img_w_pt, scale=1.5):
    W, H = int(w_pt * scale), int(h_pt * scale)
    c = Image.new("RGB", (W, H), hexrgb(bg_hex))
    iw = int(img_w_pt * scale)
    ih = int(img.height * iw / img.width)
    c.paste(img.resize((iw, ih), Image.LANCZOS), ((W - iw) // 2, (H - ih) // 2))
    return c


def android_splash(w_dp, h_dp, bg_hex, img, scale=1.5):
    W, H = int(w_dp * scale), int(h_dp * scale)
    c = Image.new("RGB", (W, H), hexrgb(bg_hex))
    box = int(288 * scale)
    icon = img.resize((box, box), Image.LANCZOS).convert("RGBA")
    circ = Image.new("L", (box, box), 0)
    rr = box / 3
    ImageDraw.Draw(circ).ellipse((box / 2 - rr, box / 2 - rr, box / 2 + rr, box / 2 + rr), fill=255)
    icon.putalpha(circ)
    c.paste(icon, ((W - box) // 2, (H - box) // 2), icon)
    return c


def row(tiles, title):
    W = sum(t.width for t in tiles) + 20 * (len(tiles) + 1)
    H = max(t.height for t in tiles) + 80
    s = Image.new("RGB", (W, H), (244, 244, 242))
    ImageDraw.Draw(s).text((20, 20), title, fill=(0, 0, 0), font=font(20))
    x = 20
    for t in tiles:
        s.paste(t, (x, 60))
        x += t.width + 20
    return s


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    adaptive_previews(A / "android-icon-foreground.png", A / "android-adaptive-background.png", "Live (MatchSlot)").save(OUT / "android-adaptive-live.png")
    adaptive_previews(A / "staging/android-icon-foreground.png", "#1F2328", "Staging (approved STG, unchanged)").save(OUT / "android-adaptive-staging.png")
    row([ios_icon(A / "icon.png", "iOS live: MatchSlot"), ios_icon(A / "staging/icon.png", "iOS staging: STG (unchanged)"),
         label(Image.open(ROOT / "brand/exports/google-play-icon-512.png").resize((300, 300), Image.LANCZOS), "Google Play 512 (store masks it)")],
        "iOS icon and store icon — PLATFORM SIMULATION (corner mask approximated)").save(OUT / "ios-and-play-icons.png")
    ios_img = Image.open(A / "splash-matchslot.png").convert("RGB")
    and_img = Image.open(A / "splash-matchslot-android.png").convert("RGB")
    tiles = [label(phone(w, h, "#002A1A", ios_img, 300), f"iOS {w}×{h} pt") for (w, h) in [(375, 667), (393, 852), (430, 932)]]
    tiles += [label(android_splash(w, h, "#002A1A", and_img), f"Android 12+ {w}×{h} dp") for (w, h) in [(360, 640), (360, 800), (412, 915)]]
    row(tiles, "Splash screens — PLATFORM SIMULATION from the expo-splash-screen settings (not device captures)").save(OUT / "splash.png")
    ref = Image.open(ROOT / "brand/approved/MatchSlot_Approved_Brand_Complete/05_Splash/MatchSlot_Splash.png").convert("RGB")
    row([label(ref.resize((int(1080 * 0.4), int(2400 * 0.4)), Image.LANCZOS), "approved splash (reference)"),
         label(phone(360, 800, "#002A1A", ios_img, 300, scale=1.2), "iOS implementation, 360×800"),
         label(android_splash(360, 800, "#002A1A", and_img, scale=1.2), "Android 12+ implementation, 360×800")],
        "Approved splash vs native implementations — PLATFORM SIMULATION").save(OUT / "splash-vs-approved.png")


if __name__ == "__main__":
    main()


def approved_comparison():
    """The approved Android previews beside the adaptive icon as it was (flat #003922 background, feathered foreground)
    and as it is now (the icon's own gradient as the background layer, the artwork unmixed from it), both at 0.536.
    Same pixel size, same light ground; the artwork-to-mask ratio is measured on each. Last column: the new layers with
    the foreground moved 18 dp-equivalent against the background (parallax), to show there is no seam or ghost."""
    import subprocess, tempfile
    from measure_icon import measure
    B = ROOT / "brand/approved/MatchSlot_Approved_Brand_Complete/04_Android"
    old_fg = Path(tempfile.mkdtemp()) / "old-fg.png"
    old_fg.write_bytes(subprocess.run(["git", "show", "6cb0c08f:mobile/assets/android-icon-foreground.png"], cwd=ROOT,
                                      capture_output=True, check=True).stdout)
    def view(fg, bg, shape, size, shift=(0, 0)):
        full = adaptive_full(fg, bg, shift)
        n = full.width
        v = full.crop((n // 6, n // 6, n - n // 6, n - n // 6)).resize((size, size), Image.LANCZOS)
        v.putalpha(mask(shape, size))
        g = Image.new("RGB", (size, size), (241, 242, 244))
        g.paste(v, (0, 0), v)
        return g
    rows = []
    shapes = [("circle", "MatchSlot_Circle_Preview.png"), ("rounded square", "MatchSlot_Rounded_Square_Preview.png"),
              ("squircle", None), ("teardrop", None)]
    for shape, ref in shapes:
        size = 434
        tiles = []
        if ref:
            a = Image.open(B / ref).convert("RGB")
            size = a.width
            tiles.append(label(a, f"approved {shape}: artwork {measure(a)['w_ratio']:.0%} of width"))
        o = view(old_fg, "#003922", shape, size)
        tiles.append(label(o, f"before: flat background, {measure(o)['w_ratio']:.0%}"))
        nw = view(A / "android-icon-foreground.png", A / "android-adaptive-background.png", shape, size)
        tiles.append(label(nw, f"now: own gradient layer, {measure(nw)['w_ratio']:.0%}"))
        sh = view(A / "android-icon-foreground.png", A / "android-adaptive-background.png", shape, size, shift=(-171, 120))
        tiles.append(label(sh, "now, layers shifted (parallax test)"))
        rows.append(row(tiles, f"Android {shape} (scale 0.536) — PLATFORM SIMULATION"))
    W = max(r.width for r in rows)
    s = Image.new("RGB", (W, sum(r.height for r in rows)), (244, 244, 242))
    y = 0
    for r in rows:
        s.paste(r, (0, y))
        y += r.height
    return s


def tagline_detail():
    """The area around FIND • BOOK • PLAY at 2× in the 72 dp view: before (a darker patch of the original background
    travelled with the foreground) and now (only the lettering's own shadow)."""
    import subprocess, tempfile
    old_fg = Path(tempfile.mkdtemp()) / "old-fg.png"
    old_fg.write_bytes(subprocess.run(["git", "show", "6cb0c08f:mobile/assets/android-icon-foreground.png"], cwd=ROOT,
                                      capture_output=True, check=True).stdout)
    box = (200, 560, 824, 800)
    a = adaptive_full(old_fg, "#003922").convert("RGB").crop(box)
    b = adaptive_full(A / "android-icon-foreground.png", A / "android-adaptive-background.png").convert("RGB").crop(box)
    w, h = a.width * 2, a.height * 2
    return row([label(a.resize((w, h), Image.LANCZOS), "before"), label(b.resize((w, h), Image.LANCZOS), "now")],
               "Tagline area, 2× — PLATFORM SIMULATION")


if __name__ == "__main__" and len(__import__("sys").argv) > 1 and __import__("sys").argv[1] == "--compare":
    __import__("sys").path.insert(0, str(ROOT / "brand"))
    approved_comparison().save(OUT / "android-vs-approved.png", optimize=True)
    tagline_detail().save(OUT / "android-tagline-detail.png", optimize=True)
