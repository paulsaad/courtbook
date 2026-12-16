#!/usr/bin/env python3
"""Store screenshots from REAL captures of the MatchSlot app (Aux, 16 Dec night; replaces 090-expanded/play's version).

    python3 compose_screenshots.py play     OUT_DIR capture1.png capture2.png ...   # Google Play phone, 1080 x 2160
    python3 compose_screenshots.py appstore OUT_DIR capture1.png capture2.png ...   # App Store iPhone slot, 1206 x 2622

The script never draws on the app and never cuts the app's own content:
  - it removes only the phone's status bar at the top (clock, battery, carrier);
  - it fits the rest inside the target size, unchanged in proportion, and fills any margin with the brand green;
  - it refuses a capture narrower than 720 px (a shrunk or messaging-app copy) and anything with transparency.
Why these sizes (checked 16 Dec):
  - Google Play phone screenshots: PNG or JPEG, sides 320-3840 px, the long side at most twice the short one. The A17's
    full screen (1080 x 2340) is longer than 2:1, so it cannot be uploaded as it is; 1080 x 2160 is exactly 2:1.
  - App Store: the one required iPhone slot is "iPhone with Dynamic Island (medium display)", 1179 x 2556 or
    1206 x 2622. An iPhone 11 capture (828 x 1792) fits no slot as it is; fitted (scale 1.46) into 1206 x 2622.
Check every result by eye before upload (see STORE-LISTING-090.md, "Before upload").
"""
import sys
from pathlib import Path
from PIL import Image

TARGET = {"play": (1080, 2160), "appstore": (1206, 2622)}
BRAND = (0, 42, 25)            # the approved MatchSlot green (feature graphic background)
STATUS_BAR = {(1080, 2340): 0.034, (828, 1792): 0.025}   # A17 and iPhone 11 at full resolution; else 3.5 %


def compose(src: Path, out: Path, size: tuple[int, int]) -> tuple[int, int]:
    im = Image.open(src)
    if im.mode in ("RGBA", "LA", "P") and "transparency" in im.info or im.mode in ("RGBA", "LA"):
        if im.getextrema()[-1][0] < 255:
            raise SystemExit(f"{src}: has transparent pixels; use the phone's own screenshot file")
    im = im.convert("RGB")
    if im.width < 720:
        raise SystemExit(f"{src}: {im.width} px wide; send the original screenshot, not a shrunk copy")
    cut = round(im.height * STATUS_BAR.get(im.size, 0.035))
    im = im.crop((0, cut, im.width, im.height))
    W, H = size
    scale = min(W / im.width, H / im.height)
    im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    canvas = Image.new("RGB", (W, H), BRAND)
    canvas.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
    canvas.save(out, "PNG")
    return im.size


if __name__ == "__main__":
    if len(sys.argv) < 4 or sys.argv[1] not in TARGET:
        raise SystemExit(__doc__)
    kind, out_dir = sys.argv[1], Path(sys.argv[2])
    out_dir.mkdir(parents=True, exist_ok=True)
    for i, p in enumerate(sys.argv[3:], 1):
        out = out_dir / f"matchslot_{kind}_{i:02d}.png"
        w, h = compose(Path(p), out, TARGET[kind])
        print(f"{out}  (app area {w} x {h} inside {TARGET[kind][0]} x {TARGET[kind][1]})")
