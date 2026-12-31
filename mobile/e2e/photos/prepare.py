# Stand-in for the image library's work on a real file: crop, resize, JPEG at the given quality.
import sys, json
from PIL import Image
src, out, ops, q = sys.argv[1], sys.argv[2], json.loads(sys.argv[3]), float(sys.argv[4])
im = Image.open(src); im.seek(0); im = im.convert("RGB")
c = ops.get("crop")
if c: im = im.crop((c["originX"], c["originY"], c["originX"] + c["width"], c["originY"] + c["height"]))
r = ops.get("resize")
if r: im = im.resize((r["width"], r["height"]))
im.save(out, "JPEG", quality=int(q * 100))
