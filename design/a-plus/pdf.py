# Assemble the Direction A+ comparison PDF (HTML pages printed by Chrome) and the screenshot ZIP.
import os, json, zipfile
from PIL import Image
O = "/home/claude/aplus/out"; J = f"{O}/jpg"; os.makedirs(J, exist_ok=True)

def jpg(src, name=None, maxw=900):
  name = name or (os.path.basename(os.path.dirname(src)) + "-" + os.path.basename(src).rsplit(".", 1)[0])
  out = f"{J}/{name}.jpg"
  if not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(src):
    im = Image.open(src).convert("RGB")
    if im.width > maxw: im = im.resize((maxw, int(im.height * maxw / im.width)), Image.LANCZOS)
    im.save(out, quality=86, optimize=False)
  return f"jpg/{name}.jpg"

KIND = {"C": ("Current website", "screenshot of the local build of the integrated 0.9.0 tree, synthetic data", "#4B5752"),
        "P": ("Direction A+", "browser-rendered HTML prototype, not app code", "#063D30"),
        "R": ("MATCHi reference", "Paul's device screenshot; quality reference only", "#8A5A00")}

def fig(src, kind, cap, h=700, maxw=900):
  if src is None:
    return f'<figure style="width:{h*0.462:.0f}px"><div class="none" style="height:{h}px">No current screen of this kind</div><figcaption><b style="color:{KIND[kind][2]}">{KIND[kind][0]}</b> · {cap}</figcaption></figure>'
  path = jpg(src, maxw=maxw)
  return f'<figure><img src="{path}" style="height:{h}px"><figcaption><b style="color:{KIND[kind][2]}">{KIND[kind][0]}</b> · {cap}</figcaption></figure>'

CSS = """@page{size:1600px 1000px;margin:0}
*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif;color:#141E19;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg{width:1600px;height:1000px;padding:44px 52px;page-break-after:always;overflow:hidden;position:relative;background:#fff}
.pg h1{font-size:30px;font-weight:600;letter-spacing:-.02em;margin:0}.pg h2{font-size:22px;font-weight:600;margin:0}
.sub{font-size:14px;color:#4B5752;margin-top:6px}
.row{display:flex;gap:22px;align-items:flex-start;margin-top:22px}
figure{margin:0;display:flex;flex-direction:column;gap:8px}figure img{border-radius:18px;border:1px solid #D9E0DD;display:block;width:auto}
figcaption{font-size:12px;color:#4B5752;max-width:380px;line-height:1.35}
.none{border:1.5px dashed #CFD8D4;border-radius:18px;display:flex;align-items:center;justify-content:center;color:#626E69;font-size:13px;text-align:center;padding:20px}
.foot{position:absolute;bottom:22px;left:52px;right:52px;display:flex;justify-content:space-between;font-size:11px;color:#626E69}
.notes{font-size:13.5px;line-height:1.5;color:#2A3530;max-width:360px}.notes li{margin-bottom:6px}
.legend span{display:inline-block;margin-right:18px;font-size:13px}
"""

pages = []; n = [0]
def pg(inner):
  n[0] += 1
  pages.append(f'<section class="pg">{inner}<div class="foot"><span>MatchSlot 0.9.0 · Direction A+ visual proposal, revision 2 · 13 Dec 2026 · not integrated; awaiting Paul\'s approval</span><span>{n[0]}</span></div></section>')

P = lambda name, dev="iphone11": f"{O}/png/{name}__{dev}.png"
C = lambda name, dev="iphone11": (f"{O}/current/{name}__{dev}.png" if os.path.exists(f"{O}/current/{name}__{dev}.png") else None)
R = lambda name: f"{O}/ref/matchi-{name}.png"

# 1 cover
pg(f'''<div style="display:flex;height:100%;gap:60px;align-items:center"><div style="flex:1">
<img src="../assets/logo-emerald.png" style="height:150px"><h1 style="font-size:52px;margin-top:40px;line-height:1.05">Direction A+ · revision 2<br><span style="color:#626E69;font-weight:500">the corrected screens for approval</span></h1>
<p class="sub" style="font-size:18px;max-width:640px;line-height:1.5;margin-top:22px">Simple, classy, elegant, premium and original: the approved emerald and red identity and the original logo, refined with consistent radii, quiet typography, subtle depth and equipment sports icons. MATCHi was studied as a quality reference only; nothing of its layout, components or colours is reproduced.</p>
<div class="legend" style="margin-top:28px">{"".join(f'<span><b style="color:{v[2]}">{v[0]}</b> — {v[1]}</span><br>' for v in KIND.values())}</div>
<p class="sub" style="margin-top:22px">Screen sizes: iPhone 11 (414 × 896) and Samsung Galaxy A17 (412 × 915) in CSS pixels; website at 768 and 1440 wide. Large text (135 %), Arabic content and edge states included. All data synthetic; no real person, photo or club. Player photos are off (uploads paused), so players show initials; one page shows the same screens with photos on.</p></div>
<div style="width:520px"><img src="{jpg(P('home-in'))}" style="height:820px;border-radius:24px;border:1px solid #D9E0DD;box-shadow:0 20px 60px rgba(20,30,25,.12)"></div></div>''')

# 2 what changes
pg('''<h1>What changes, and what does not</h1><div style="display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:26px;font-size:15px;line-height:1.55">
<div><h2 style="font-size:18px">Changes (visual only)</h2><ul>
<li>Cool neutral page, white cards with a hairline and a soft shadow; one radius per role (18 / 14 / 12 / 10).</li>
<li>Typography: Inter 400 / 500 / 600 only; 600 for titles and the one key number per card (time, total).</li>
<li>Compact header identity: the canonical emblem (64), MatchSlot (24) and the official FIND • BOOK • PLAY slogan at the standard's 12 px; the big brand block leaves the first screen (limited amendment, page 4).</li>
<li>Booking ticket (emerald date stub, perforation) for the next booking, confirmation and My bookings.</li>
<li>Slot tiles show time and price; booked times stay visible (dashed, struck through, "Booked").</li>
<li>Date strip: emerald rounded square for the chosen day, red tick for today.</li>
<li>Phosphor interface icons (outline; the active tab filled emerald, no red bar) and in-house equipment sports icons.</li><li>No interface text below 12 px (badge numbers 11 px, as in standards v1.2).</li>
<li>Separate notification and message buttons with red numeric badges; red reserved for unread, today, last spot and destructive actions.</li>
<li>Static information (club info, profile settings, notifications) in divider lists instead of nested cards.</li></ul></div>
<div><h2 style="font-size:18px">Unchanged</h2><ul>
<li>Five tabs: Home, Courts, Games, Bookings, Profile (signed out: Home, Courts, Games, Sign in).</li>
<li>Every booking duration (60–180 min in 30-min steps), date selection, prices, rules and cancellation wording.</li>
<li>Booking quote and price-acceptance contracts; payment at the club with no MatchSlot fee while online payment is paused; no coach booking or payment.</li>
<li>Authorization, fees, cancellation rules and who sees what. Demo clubs keep their "Fictional demo club" label.</li>
<li>Report a game, report a coach (now a flag button and a full row), block a player; game chats separate from notifications.</li><li>The light appearance (no dark mode); English, left to right.</li>
<li>Club administration workflows and controls (calendar, desk, courts and hours, coaches, money, settings).</li></ul>
<h2 style="font-size:18px;margin-top:24px">Integration</h2><p>Not in any release tree. After Paul approves these screenshots: tokens and components on the website (Main) and in the app (Aux) from one specification, then a screenshot pass on both. Estimate: about 4 days per platform, in parallel.</p></div></div>''')

# 2b corrections in revision 2 and the limited amendment (revision 2, 13 Dec)
pg('''<h1>Corrections in revision 2</h1><div style="display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:22px;font-size:15px;line-height:1.55">
<div><ul>
<li><b>Prices follow the active contract.</b> Revision 1 showed Court $45 + Service fee $3 = $48. Every pilot club is "pay at the club" (payment_mode at_desk): the quote answers a booking fee of 0 and a total equal to the court price. The review now reads Court, 90 min $45 · Booking fee None · Total $45, the button "Reserve: you pay at the club" and the footnote the website uses today. The $1 platform fee applies only once online payment is activated; nothing in the pricing backend was changed.</li>
<li><b>Logo and slogan legible on real phones.</b> Revision 1 set the slogan at 8 px. Now: emblem 64, MatchSlot 24 (Bold), FIND • BOOK • PLAY at 12 px, the size standards v1.2 already requires.</li>
<li><b>No small secondary text.</b> 12 px floor for captions, tab labels, slot prices, ticket and date labels; badge numbers 11 px Bold.</li>
<li><b>Active tab:</b> filled emerald icon and emerald label, no red bar.</li></ul></div>
<div><ul>
<li><b>Report game and Report coach are easy to find:</b> a flag button in the header and a full row with the reasons (spam, abuse, inappropriate content, a threat), instead of a grey caption.</li>
<li><b>Player photos off by default.</b> Uploads are paused, so screens show initials; the photo variant is shown separately for the pending photo decision.</li>
<li><b>Arabic corrected.</b> Revision 1 showed a translated, mirrored interface that MatchSlot does not have. MatchSlot is English-only and stays left to right on Arabic-language phones (Aux's correction, awaiting your approval); the Arabic page now shows Arabic names and messages inside the English layout.</li>
<li><b>Coach availability</b> uses the existing wording ("Next 7 days at …").</li>
<li>Unchanged from revision 1: cool neutral background, clean cards, emerald identity and booking ticket, refined notification red, Phosphor and equipment sports icons, separate notifications and messages, five tabs, every workflow.</li></ul></div></div>''')

AMEND = [
 ("Page background", "#F7F8F5 (warm)", "#F0F3F2 (cool neutral)", "white cards separate cleanly; calmer"),
 ("Card edge", "lines for dividers only, no card borders", "1 px hairline #E1E7E4 + soft shadow", "a card stays visible on the lighter ground (hairline alone 1.1:1)"),
 ("Notification red", "#CC0000 for badges, unread dots, urgency text", "#D9252A; #FF0000 kept for slogan separators and brand graphics", "less harsh next to emerald; white on it 4.9:1; red text only on white surfaces (4.9:1), never on the page ground (4.4:1)"),
 ("Active navigation", "red indicator in the tab bar and desktop underline", "filled emerald icon + emerald label; no red bar", "your preference; selection shown by shape and colour"),
 ("Heading weight", "Bold", "600 (the name MatchSlot stays Bold)", "quieter, more premium"),
 ("Header identity size", "phone Home emblem 100, name 30; desktop emblem 78", "phone Home emblem 64, name 24; desktop emblem 64; slogan 12 unchanged", "the first screen goes to booking; the slogan stays legible")]
TD = 'style="padding:10px 12px;border-bottom:1px solid #E1E7E4;vertical-align:top"'
rows = "".join(f'<tr><td {TD}><b>{i}</b></td><td {TD}><b>{a}</b></td><td {TD}>{b}</td><td {TD}>{c}</td><td {TD}>{w}</td></tr>' for i, (a, b, c, w) in enumerate(AMEND, 1))
pg('<h1>Limited amendment to design standards v1.2 (for approval)</h1><div class="sub">Only these six points change. Everything else in v1.2 stays, including the slogan, its size and red separators, the emblem artwork, the full-logo screens and every colour role not listed.</div>'
   f'<table style="margin-top:22px;border-collapse:collapse;font-size:15px;line-height:1.45;width:100%"><tr style="text-align:left;color:#626E69;font-size:13px"><th {TD}>#</th><th {TD}>Item</th><th {TD}>v1.2 today</th><th {TD}>Amended</th><th {TD}>Why</th></tr>{rows}</table>')

# 3 matchi refs
refs = ["home", "home2", "play", "club", "bookings", "profile"]
pg('<h1>MATCHi references (quality, not template)</h1><div class="sub">What makes them polished: consistency (one radius, one shadow, one grey), restraint in colour, typographic contrast, generous spacing, aligned inner grids, cards only for tappable objects, real logos and photos.</div><div class="row" style="gap:16px">' + "".join(fig(R(r), "R", r, h=700, maxw=700) for r in refs) + '</div>')

# 4-5 boards
def board(name, title):
  im = Image.open(P(name, "desktop")); w, h = im.size; parts = []
  step = h if h <= 1500 else 1300
  for i, y in enumerate(range(0, h, step)):
    crop = im.crop((0, y, w, min(h, y + step))); fn = f"{O}/png/{name}-part{i}.png"; crop.save(fn); parts.append(fn)
  for i, fn in enumerate(parts):
    pg(f'<h1>{title}{" (continued)" if i else ""}</h1><div style="margin-top:14px;text-align:center"><img src="{jpg(fn, maxw=1440)}" style="max-width:1490px;max-height:860px;border:1px solid #E1E7E4;border-radius:12px"></div>')
board("board-design-system", "Shared visual system")
board("board-icons", "Icon system")

SCR = [("home-in", "Home, signed in", "home-in", "home"), ("home-out", "Home, signed out", "home-out", None), ("courts", "Court discovery", "courts", "play"), ("club", "Club availability", "club", "club"),
       ("club-info", "Club information", "club-info", None), ("booking", "Booking review", None, None), ("confirmed", "Booking confirmed", "booking", None),
       ("my-bookings", "My bookings", "my-bookings", "bookings"), ("games", "Games", "games", None), ("game", "Game detail (report stays reachable)", None, None),
       ("coaches", "Coach directory", "coaches", None), ("coach", "Coach profile", "coach", None), ("profile", "Player profile", "profile", "profile"),
       ("notifications", "Notifications", "notifications", None), ("messages", "Messages", "messages", None), ("chat", "Game chat", None, None)]
NOTE = {
 "home-in": "Compact logo; greeting with the date; search with area; three shortcut tiles; next booking as a ticket with payment and free-cancellation lines; your games with spots; favourite clubs.",
 "home-out": "Leads with the slogan; the three functions as rows; public club discovery; the signed-out tabs and permissions unchanged.",
 "courts": "Same capabilities: dates (14 days ahead), sports, area, search, list/map. Club identity in white; availability in a lightly tinted band; slots with prices; fully booked shown, not hidden.",
 "club": "Equipment icon per court; every duration; booked times visible; rules strip (hours, free cancellation, payment) always on screen.",
 "club-info": "Photo with logo overlap when photos exist (layout without photos on the states pages); facilities, directions, phone, opening and booking rules in divider lists.",
 "booking": "Club, court, sport, date, time and duration; Court, 90 min $45 · Booking fee None · Total $45 (the active pay-at-the-club contract); how to pay and the free-cancellation deadline; one button, Reserve: you pay at the club, with the website's own footnote. Quote and price acceptance unchanged.",
 "confirmed": "Status first, then the ticket; Open to players, Share and Cancel kept.",
 "my-bookings": "Upcoming / Past and cancelled, Courts / Games kept; next booking highlighted with the club logo, later ones compact.",
 "games": "Sport, date and time, club, level range, join mode, organizer, spots as squares, join or manage. No new categories.",
 "game": "Players (initials while photos are paused), the open spot, Ask to join, Game chat; Report this game as a flag button in the header and a full row.",
 "coaches": "Initials (photos when enabled), sports, levels, club, hourly price; coaching arranged directly, court booking separate, no coaching payment.",
 "coach": "Refined header, Next 7 days availability, clubs, the WhatsApp button above the tab bar (large-text and safe-area fix kept), Report this coach as a full row.",
 "profile": "Initials with Add a photo while uploads are paused (one photo when enabled), sport cards with the level as the key number, settings grouped; no wallet, friends or match results.",
 "notifications": "Meaningful icons, titles, descriptions, times, red unread dot, Clear all and per-row dismiss as today; separate from messages.",
 "messages": "Game identity, last message, time, red numeric unread count; one tap into the game chat.",
 "chat": "Bubbles with sender names, day separator, composer; keyboard state on the states pages (composer stays above it)."}
for key, title, cur, ref in SCR:
  figs = fig(C(cur) if cur else None, "C", "iPhone 11 width (414)") + fig(P(key), "P", "iPhone 11 (414 × 896)") + fig(P(key, "a17"), "P", "Galaxy A17 (412 × 915)")
  if ref: figs += fig(R(ref), "R", "for quality comparison", maxw=700)
  pg(f'<h1>{title}</h1><div class="sub" style="max-width:1450px;font-size:14.5px;line-height:1.5">{NOTE[key]}</div><div class="row" style="gap:26px">{figs.replace("height:740px", "height:700px")}</div>')

def grid(title, sub, items, h=740):
  pg(f'<h1>{title}</h1><div class="sub">{sub}</div><div class="row" style="gap:18px">' + "".join(fig(p, k, c, h=h) for p, k, c in items) + '</div>')
grid("Empty and first-use states", "A new player, nothing booked, no notifications; loading keeps the final layout.",
     [(P("home-in-new"), "P", "Home, new player (area choice, as today)"), (P("my-bookings-empty"), "P", "My bookings, empty"), (C("my-bookings") and f"{O}/current/my-bookings__iphone11.png", "C", "My bookings today"), (P("notifications-empty"), "P", "Notifications, empty"), (P("courts-loading"), "P", "Courts, loading")])
grid("Errors, long content and large prices", "Long club names wrap; many sports fit; four-digit prices keep their alignment; an error says that nothing changed.",
     [(P("courts-error"), "P", "Courts, could not load"), (P("courts-long"), "P", "Long club name, five sports, $1,250"), (P("booking-bigprice"), "P", "Review with a large total"), (P("profile-long"), "P", "Long player name")])
grid("Missing photos and logos, keyboard", "Every screen is designed for clubs without photos or logos and players without photos.",
     [(P("club-info-nophoto"), "P", "Club without photos or logo"), (P("profile"), "P", "Player without a photo (today's default)"), (P("courts"), "P", "Club with monogram (Al Mina Courts)"), (P("chat-keyboard"), "P", "Chat with the keyboard open")])
grid("If profile photos are enabled (pending decision)", "The same screens with one photo per player; every avatar falls back to initials when a photo is missing or fails to load.",
     [(P("game-photos"), "P", "Game detail"), (P("profile-photos"), "P", "Player profile"), (P("chat-photos"), "P", "Game chat")])
grid("Arabic content in the English interface", "MatchSlot is English-only and stays left to right on Arabic-language phones. Arabic club names and messages render right to left inside their own isolated span, without disturbing times, prices or the layout.",
     [(P(k + "-arcontent"), "P", t) for k, t in [("courts", "Courts with Arabic club names"), ("my-bookings", "My bookings"), ("chat", "Chat with an Arabic message")]], h=700)
grid("Large accessibility text (135 %)", "Galaxy A17 width. Text wraps instead of truncating where it carries meaning (times, prices, rules); names may truncate with the full name on the next screen.",
     [(P(k + "-x135", "a17"), "P", t) for k, t in [("home-in", "Home"), ("courts", "Courts"), ("club", "Club"), ("booking", "Review"), ("coach", "Coach"), ("notifications", "Notifications")]], h=700)

WEBP = [("public-home", "Public website", "home-out"), ("player-courts", "Player workspace: courts", "courts"), ("club-overview", "Club overview", None), ("staff-calendar", "Staff calendar", None),
        ("reception", "Reception desk", None), ("court-mgmt", "Court management", None), ("coach-mgmt", "Coach management", None), ("finance", "Financial view", None), ("settings", "Club settings", None)]
for key, title, cur in WEBP:
  pg(f'<h1>{title} · desktop 1440</h1><div class="sub">Same tokens, icons and components as the app; desktop layout of its own. Administrative screens keep every control and stay information-dense.</div><div style="margin-top:16px">{fig(P("web-" + key, "desktop"), "P", "1440 × 900", h=800, maxw=1440).replace("<figure>", "<figure style=\"align-items:center\">")}</div>')
pg('<h1>Narrow website (768)</h1><div class="row">' + fig(P("web-public-home-narrow", "narrow"), "P", "Public home, 768 × 1024", h=800, maxw=900) + fig(P("web-player-courts-narrow", "narrow"), "P", "Courts, 768 × 1024", h=800, maxw=900) + '</div>')

html = f'<!doctype html><html><head><meta charset="utf-8"><title>MatchSlot Direction A+</title><style>{CSS}</style></head><body>{"".join(pages)}</body></html>'
os.makedirs(f"{O}", exist_ok=True); open(f"{O}/proposal.html", "w").write(html)
print(len(pages), "pages")

# ZIP of individual screenshots (PNG originals), organised
with zipfile.ZipFile(f"{O}/MatchSlot-Direction-A-plus-screens.zip", "w", zipfile.ZIP_DEFLATED) as z:
  for f in sorted(os.listdir(f"{O}/png")):
    if "-part" in f: continue
    sub = "website" if f.startswith("web-") else ("boards" if f.startswith("board-") else "app-prototype")
    z.write(f"{O}/png/{f}", f"{sub}/{f}")
  for f in sorted(os.listdir(f"{O}/current")): z.write(f"{O}/current/{f}", f"current-website/{f}")
  z.writestr("README.txt", "MatchSlot 0.9.0 Direction A+ (13 Dec 2026).\napp-prototype/ and website/: browser-rendered HTML prototypes (not app code), synthetic data.\n"
             "current-website/: screenshots of the local build of the integrated 0.9.0 tree (prep/090-final-2), synthetic data.\nboards/: design system and icon board.\n"
             "File names: <screen>[-variant][-x135]__<device>.png (variants include photos and arcontent); devices: iphone11 414x896, a17 412x915, narrow 768x1024, desktop 1440x900 (CSS px).\n"
             "MATCHi reference screenshots are Paul's and are not included.\n")
print("zip", os.path.getsize(f"{O}/MatchSlot-Direction-A-plus-screens.zip") // 1024, "KB")
