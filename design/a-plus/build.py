import os, json, sys
sys.path.insert(0, os.path.dirname(__file__))
from kit import page
from screens import SCREENS, EN, AR
OUT = "/home/claude/aplus/out/html"; os.makedirs(OUT, exist_ok=True)
jobs = []
def emit(key, variant="", lang="en", scale=1.0, devices=("iphone11", "a17")):
  fn, title = SCREENS[key]
  L = AR if lang == "ar" else EN
  html = page(f"{title} — Direction A+", fn(L, rtl=lang == "ar", variant=variant), scale=scale, rtl=lang == "ar", lang=lang)
  name = f"{key}{'-'+variant if variant else ''}{'-ar' if lang=='ar' else ''}{'-x%d' % int(scale*100) if scale != 1 else ''}"
  open(f"{OUT}/{name}.html", "w").write(html)
  for d in devices: jobs.append({"name": name, "device": d, "title": title, "variant": variant, "lang": lang, "scale": scale})
for k in SCREENS: emit(k)
for k, v in [("my-bookings", "empty"), ("home-in", "new"), ("notifications", "empty"), ("courts", "loading"), ("courts", "error"), ("courts", "long"), ("booking", "bigprice"),
             ("club-info", "nophoto"), ("profile", "nophoto"), ("profile", "long"), ("chat", "keyboard")]:
  emit(k, v, devices=("iphone11",))
for k in ["home-in", "courts", "club", "booking", "my-bookings"]: emit(k, lang="ar", devices=("iphone11",))
for k in ["home-in", "courts", "club", "booking", "coach", "notifications"]: emit(k, scale=1.35, devices=("a17",))
json.dump(jobs, open("/home/claude/aplus/out/jobs.json", "w"), indent=0)
print(len(jobs), "renders")
from web import WEB, WCSS
for k, (fn, title) in WEB.items():
  html = page(f"{title} — Direction A+", fn(), extra=WCSS)
  open(f"{OUT}/web-{k}.html", "w").write(html)
  jobs.append({"name": f"web-{k}", "device": "desktop", "title": title, "variant": "", "lang": "en", "scale": 1})
for k in ["public-home", "player-courts"]:
  fn, title = WEB[k]
  open(f"{OUT}/web-{k}-narrow.html", "w").write(page(f"{title} (narrow) — Direction A+", fn("narrow"), extra=WCSS))
  jobs.append({"name": f"web-{k}-narrow", "device": "narrow", "title": title + " (narrow)", "variant": "narrow", "lang": "en", "scale": 1})
json.dump(jobs, open("/home/claude/aplus/out/jobs.json", "w"), indent=0)
print(len(jobs), "renders incl. web")
from ds import design_system, icons_board, DSCSS
open(f"{OUT}/board-design-system.html", "w").write(page("Design system — Direction A+", design_system(), extra=DSCSS + "body{background:#fff}"))
open(f"{OUT}/board-icons.html", "w").write(page("Icons — Direction A+", icons_board(), extra=DSCSS + "body{background:#fff}"))
for n in ["board-design-system", "board-icons"]:
  jobs.append({"name": n, "device": "desktop", "title": n, "variant": "", "lang": "en", "scale": 1, "full": True})
json.dump(jobs, open("/home/claude/aplus/out/jobs.json", "w"), indent=0)
print(len(jobs), "renders incl. boards")
