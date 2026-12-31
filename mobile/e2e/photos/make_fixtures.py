#!/usr/bin/env python3
"""Synthetic, non-personal image fixtures for photo tests (simple shapes, a racket-and-ball sketch; no people).
    python3 e2e/photos/make_fixtures.py [outdir]     (default /tmp/matchslot-photo-fixtures; nothing is committed but this script)
Writes manifest.json: file, format, width, height, bytes, and what the app must do with it."""
import json, os, sys
from PIL import Image, ImageDraw

out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/matchslot-photo-fixtures"
os.makedirs(out, exist_ok=True)

def sketch(w, h, mode="RGB", bg=(0, 57, 34)):
    im = Image.new(mode, (w, h), bg if mode == "RGB" else (0, 0, 0, 0))
    d = ImageDraw.Draw(im); s = min(w, h)
    d.ellipse([w * .3, h * .25, w * .3 + s * .35, h * .25 + s * .35], outline=(255, 255, 255, 255), width=max(2, s // 60))  # racket head
    d.line([w * .3 + s * .17, h * .25 + s * .35, w * .3 + s * .17, h * .25 + s * .6], fill=(255, 255, 255, 255), width=max(3, s // 40))  # handle
    d.ellipse([w * .7, h * .6, w * .7 + s * .08, h * .6 + s * .08], fill=(220, 40, 40, 255))  # ball
    return im

items = []
def save(name, im, fmt, expect, **kw):
    p = os.path.join(out, name); im.save(p, fmt, **kw)
    items.append({"file": name, "format": fmt, "width": im.width, "height": im.height, "bytes": os.path.getsize(p), "expect": expect})

save("normal.jpg", sketch(1200, 1200), "JPEG", "accepted: square, shrunk to 1024", quality=90)
save("png.png", sketch(800, 800), "PNG", "accepted: square, not enlarged")
save("webp.webp", sketch(900, 900), "WEBP", "accepted where the platform decodes WebP", quality=85)
save("portrait.jpg", sketch(900, 1600), "JPEG", "accepted: centre square cropped", quality=90)
save("landscape.jpg", sketch(1600, 900), "JPEG", "accepted: centre square cropped", quality=90)
save("square.jpg", sketch(1024, 1024), "JPEG", "accepted: unchanged size", quality=90)
save("huge.jpg", sketch(6000, 6000), "JPEG", "accepted after shrinking to 1024 (prepared size under the limit)", quality=95)
noise = Image.effect_noise((3000, 3000), 120).convert("RGB")
save("oversized-raw.png", noise, "PNG", "too large as picked; the phone shrinks and re-encodes to JPEG before sending")
save("transparent.png", sketch(800, 800, "RGBA"), "PNG", "accepted: flattened on re-encode to JPEG")
frames = [sketch(400, 400, bg=(i * 40, 57, 34)) for i in range(4)]
p = os.path.join(out, "animated.gif"); frames[0].save(p, "GIF", save_all=True, append_images=frames[1:], duration=200, loop=0)
items.append({"file": "animated.gif", "format": "GIF", "width": 400, "height": 400, "bytes": os.path.getsize(p), "expect": "first frame only after re-encode, or refused by the server"})
with open(os.path.join(out, "corrupt.jpg"), "wb") as f: f.write(b"\xff\xd8\xff\xe0" + os.urandom(2048))
items.append({"file": "corrupt.jpg", "format": "JPEG (corrupt)", "width": None, "height": None, "bytes": 2052, "expect": "cannot be prepared: its own message, nothing sent"})
src = os.path.join(out, "png.png"); dst = os.path.join(out, "wrong-extension.jpg")
with open(src, "rb") as a, open(dst, "wb") as b: b.write(a.read())
items.append({"file": "wrong-extension.jpg", "format": "PNG named .jpg", "width": 800, "height": 800, "bytes": os.path.getsize(dst), "expect": "decoded by content, re-encoded to JPEG"})
json.dump(items, open(os.path.join(out, "manifest.json"), "w"), indent=2)
print(f"{len(items)} fixtures in {out}")
