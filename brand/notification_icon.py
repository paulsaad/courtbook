#!/usr/bin/env python3
"""Android status-bar notification icon, PROPOSED (not approved): a mechanical derivation of the approved emblem
(mobile/assets/brand/emblem-on-dark.png, itself an export of 07_Compact): its opaque area (alpha > 50 %) in white on
transparent, centred in a square, 96 x 96 px (24 dp at xxxhdpi; expo-notifications scales the other densities).
Android draws the status-bar icon from the alpha channel only, so colour carries nothing there.
No new drawing, no new element.
    python3 brand/notification_icon.py          # writes mobile/assets/notification-icon.png and a preview
    python3 brand/notification_icon.py --check  # exit 1 if the committed file differs from a fresh derivation
"""
import hashlib, io, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "mobile/assets/brand/emblem-on-dark.png"
OUT = ROOT / "mobile/assets/notification-icon.png"
PREVIEW = ROOT / "brand/previews/notification-icon.png"

def derive() -> bytes:
    src = Image.open(SRC).convert("RGBA")
    w, h = src.size; side = max(w, h)
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0)); sq.alpha_composite(src, ((side - w) // 2, (side - h) // 2))
    mask = sq.split()[3].point(lambda v: 255 if v > 128 else 0)
    white = Image.new("RGBA", (side, side), (255, 255, 255, 0)); white.putalpha(mask)
    buf = io.BytesIO(); white.resize((96, 96), Image.LANCZOS).save(buf, "PNG", optimize=True)
    return buf.getvalue()

def preview(png: bytes) -> None:
    icon = Image.open(io.BytesIO(png))
    pv = Image.new("RGB", (560, 120), (255, 255, 255)); x = 10
    for bg, fg in (((32, 33, 36), 255), ((240, 240, 240), 60)):
        for s in (24, 36, 48, 72):
            tile = Image.new("RGBA", (s + 16, s + 16), bg + (255,))
            ic = icon.resize((s, s), Image.LANCZOS); r, g, b, a = ic.split()
            ic = Image.merge("RGBA", (r.point(lambda v: fg), g.point(lambda v: fg), b.point(lambda v: fg), a))
            tile.alpha_composite(ic, (8, 8)); pv.paste(tile.convert("RGB"), (x, 20)); x += s + 26
    PREVIEW.parent.mkdir(parents=True, exist_ok=True); pv.save(PREVIEW)

if __name__ == "__main__":
    png = derive()
    if "--check" in sys.argv:
        ok = OUT.exists() and OUT.read_bytes() == png
        print(("ok    " if ok else "FAIL  ") + f"{OUT.relative_to(ROOT)} {hashlib.sha256(png).hexdigest()}")
        sys.exit(0 if ok else 1)
    OUT.write_bytes(png); preview(png)
    print(f"wrote {OUT.relative_to(ROOT)} sha256 {hashlib.sha256(png).hexdigest()} and {PREVIEW.relative_to(ROOT)}")
