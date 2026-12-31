#!/usr/bin/env python3
"""Google Play phone screenshots, 1080 x 1920, from REAL captures of the staging app (Aux, 16 Dec).

    python3 compose_screenshots.py OUT_DIR capture1.png capture2.png ...

Each capture is a full-screen screenshot from the Galaxy A17 or an iPhone, taken on the staging app with the
sample-free pilot data. The script only crops and scales, and never draws on the app:
  - removes the status bar (clock, battery, carrier: device and personal information) from the top;
  - scales to 1080 px wide, then centre-crops or pads (brand green) to exactly 1920 px high;
  - refuses captures narrower than 720 px, so nothing is upscaled into a blurry image.
Check every result by eye before upload: no names, phone numbers or e-mails other than the demo accounts', and no
"staging" or test banners.
"""
import sys
from pathlib import Path
from PIL import Image

W, H = 1080, 1920
BRAND = (0, 42, 25)            # the approved MatchSlot green (website banner background)
STATUS_BAR = 0.035             # share of the screen height taken by the status bar on both test phones

def compose(src: Path, out: Path) -> None:
    im = Image.open(src).convert("RGB")
    if im.width < 720:
        raise SystemExit(f"{src}: {im.width} px wide; capture at full resolution")
    im = im.crop((0, round(im.height * STATUS_BAR), im.width, im.height))
    im = im.resize((W, round(im.height * W / im.width)), Image.LANCZOS)
    canvas = Image.new("RGB", (W, H), BRAND)
    if im.height >= H:
        top = (im.height - H) // 2
        canvas.paste(im.crop((0, top, W, top + H)), (0, 0))
    else:
        canvas.paste(im, (0, (H - im.height) // 2))
    canvas.save(out, "PNG")

if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    out_dir = Path(sys.argv[1]); out_dir.mkdir(parents=True, exist_ok=True)
    for i, p in enumerate(sys.argv[2:], 1):
        compose(Path(p), out_dir / f"matchslot_play_{i:02d}.png")
        print(out_dir / f"matchslot_play_{i:02d}.png")
