"""Neutral illustrated avatars (not photographs of anyone) for the store PREVIEWS only. Writes avatars.json:
{name: "\\x<hex>"} in PostgREST's bytea shape, as player_photo answers."""
import io, json, sys
from PIL import Image, ImageDraw
PAL = {"u-rami": ((15, 92, 74), (236, 200, 160)), "u-lea": ((178, 98, 52), (214, 170, 130)),
       "u-me": ((40, 70, 120), (230, 190, 150)), "u-karim": ((90, 60, 120), (196, 150, 110)), "u-nour": ((120, 120, 40), (240, 205, 170))}
out = {}
for who, (bg, skin) in PAL.items():
    S = 512; im = Image.new("RGB", (S, S), bg); d = ImageDraw.Draw(im)
    for i in range(S):   # soft vertical light
        a = int(40 * i / S); d.line([(0, i), (S, i)], fill=tuple(min(255, c + 40 - a) for c in bg))
    d.ellipse([S*0.18, S*0.62, S*0.82, S*1.25], fill=tuple(max(0, c - 30) for c in bg))   # shoulders
    d.ellipse([S*0.33, S*0.22, S*0.67, S*0.60], fill=skin)                                  # head
    b = io.BytesIO(); im.save(b, "WEBP", quality=82); out[who] = "\\x" + b.getvalue().hex()
json.dump(out, open(sys.argv[1] if len(sys.argv) > 1 else "avatars.json", "w"))
