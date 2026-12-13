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
             ("club-info", "nophoto"), ("profile", "long"), ("chat", "keyboard")]:
  emit(k, v, devices=("iphone11",))
# profile photos are paused today: every default screen shows initials; this variant shows the same screens with photos on
import kit, screens
kit.PLAYER_PHOTOS = True
for k in ["game", "profile", "chat"]: emit(k, "photos", devices=("iphone11",))
kit.PLAYER_PHOTOS = False
# MatchSlot is English-only and stays left-to-right on Arabic-language phones (Aux, aux/090-arabic-ltr): what Arabic
# changes is the content players and clubs type, rendered in isolation inside the English layout
_names = [c["name"] for c in screens.CLUBS]
screens.CLUBS[2]["name"] = "<span dir='rtl' lang='ar' style='unicode-bidi:isolate'>مركز طرابلس للتنس</span>"
screens.CLUBS[3]["name"] = "<span dir='rtl' lang='ar' style='unicode-bidi:isolate'>ملاعب الميناء</span>"
for k in ["courts", "my-bookings", "chat"]: emit(k, "arcontent", devices=("iphone11",))
for c, n in zip(screens.CLUBS, _names): c["name"] = n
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
