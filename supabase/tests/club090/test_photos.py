"""Synthetic club photos for the local browser run (portal.sh): simple drawn courts, never real venues.
Written to public/test-media/ for the run and removed afterwards (portal.sh); never committed.
    python3 -I supabase/tests/club090/test_photos.py <out-dir>"""
import os
import sys
from PIL import Image, ImageDraw

W, H = 1200, 750


def sky(d, top, bottom, h):
    for y in range(h):
        t = y / h
        d.line([(0, y), (W, y)], fill=tuple(int(top[i] * (1 - t) + bottom[i] * t) for i in range(3)))


def court(d, colour, line, y0, y1, inset_top, inset_bottom):
    poly = [(inset_top, y0), (W - inset_top, y0), (W - inset_bottom, y1), (inset_bottom, y1)]
    d.polygon(poly, fill=colour)
    d.line(poly + [poly[0]], fill=line, width=6)
    mid = (y0 + y1) // 2
    xl = inset_top + (inset_bottom - inset_top) * (mid - y0) / (y1 - y0)
    d.line([(xl, mid), (W - xl, mid)], fill=line, width=5)
    d.line([(W // 2, y0), (W // 2, y1)], fill=line, width=4)
    return mid, xl


def padel(path):
    im = Image.new("RGB", (W, H)); d = ImageDraw.Draw(im)
    sky(d, (176, 214, 240), (230, 240, 246), 330)
    d.rectangle([0, 330, W, H], fill=(70, 78, 86))
    mid, xl = court(d, (32, 92, 168), (245, 245, 245), 380, 720, 260, 40)
    d.rectangle([xl, mid - 40, W - xl, mid], outline=(30, 30, 30), width=3)          # net
    for x in range(250, W - 240, 70):                                               # glass and mesh
        d.line([(x, 250), (x, 380)], fill=(200, 210, 215), width=3)
    d.rectangle([250, 250, W - 250, 380], outline=(200, 210, 215), width=4)
    for x in (120, W - 120):                                                        # floodlights
        d.line([(x, 120), (x, 400)], fill=(90, 90, 90), width=8); d.rectangle([x - 30, 100, x + 30, 125], fill=(250, 245, 200))
    im.save(path, quality=82)


def clay(path):
    im = Image.new("RGB", (W, H)); d = ImageDraw.Draw(im)
    sky(d, (150, 200, 235), (220, 235, 240), 300)
    d.rectangle([0, 300, W, H], fill=(52, 110, 64))
    mid, xl = court(d, (196, 104, 58), (250, 244, 236), 340, 730, 300, 30)
    d.line([(xl, mid - 36), (W - xl, mid - 36)], fill=(30, 30, 30), width=4)
    for i in range(14):                                                             # trees behind
        x = 40 + i * 85; d.ellipse([x, 190, x + 110, 320], fill=(38, 92, 50))
    im.save(path, quality=82)


def clubhouse(path):
    im = Image.new("RGB", (W, H)); d = ImageDraw.Draw(im)
    sky(d, (245, 196, 140), (250, 230, 200), 420)
    d.rectangle([0, 420, W, H], fill=(120, 120, 112))
    d.rectangle([180, 230, 1020, 560], fill=(236, 230, 218), outline=(120, 110, 100), width=4)
    d.polygon([(150, 240), (600, 120), (1050, 240)], fill=(150, 70, 52))
    for x in range(230, 980, 150):
        d.rectangle([x, 300, x + 90, 400], fill=(80, 120, 150), outline=(70, 70, 70), width=3)
    d.rectangle([560, 440, 640, 560], fill=(90, 60, 40))
    for x in (60, 1100):
        d.ellipse([x - 50, 330, x + 50, 470], fill=(46, 104, 58)); d.line([(x, 470), (x, 560)], fill=(80, 60, 40), width=10)
    im.save(path, quality=82)


out = sys.argv[1]
os.makedirs(out, exist_ok=True)
padel(os.path.join(out, "cedars-padel.jpg")); clay(os.path.join(out, "cedars-tennis.jpg")); clubhouse(os.path.join(out, "cedars-clubhouse.jpg"))
print("3 synthetic photos in", out)
