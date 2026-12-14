import os, sys
from PIL import Image
O = "/home/claude/evidence/day15"; P = f"{O}/png"; J = f"{O}/pdf/jpg"; REV = sys.argv[1]
os.makedirs(J, exist_ok=True)
def jpg(n, maxw=900):
    s = f"{P}/{n}.png"
    if not os.path.exists(s): return None
    im = Image.open(s).convert("RGB")
    if im.width > maxw: im = im.resize((maxw, int(im.height * maxw / im.width)), Image.LANCZOS)
    im.save(f"{J}/{n}.jpg", quality=85); return f"jpg/{n}.jpg"
pages = []; n = [0]
foot = lambda: f'<div class="foot"><span>MatchSlot 0.9.0 · website as built · prep/090-final-6 {REV} · local build, synthetic data (no real club, person or logo)</span><span>{n[0]}</span></div>'
def pg(t, sub, items, h=760):
    n[0] += 1
    figs = "".join(f'<figure><img src="{jpg(x)}" style="height:{h}px"><figcaption>{c}</figcaption></figure>' for x, c in items if os.path.exists(f"{P}/{x}.png"))
    pages.append(f'<section class="pg"><h1>{t}</h1><div class="sub">{sub}</div><div class="row">{figs}</div>{foot()}</section>')
def wide(name, title, sub):
    if not os.path.exists(f"{P}/{name}.png"): return
    n[0] += 1
    pages.append(f'<section class="pg"><h1>{title}</h1><div class="sub">{sub}</div><div style="margin-top:14px;text-align:center"><img src="{jpg(name,1440)}" style="max-height:830px;max-width:1490px;border:1px solid #E1E7E4;border-radius:12px"></div>{foot()}</section>')
n[0] += 1
pages.append(f'''<section class="pg"><div style="display:flex;gap:56px;align-items:center;height:100%"><div style="flex:1">
<h1 style="font-size:44px;line-height:1.1">MatchSlot 0.9.0 website<br><span style="color:#626E69;font-weight:500">integrated revision, populated workflows (15 Dec)</span></h1>
<p class="sub" style="font-size:17px;line-height:1.55;max-width:640px;margin-top:20px">The actual website: a Next.js build of <b>prep/090-final-6 {REV}</b> against a local database with synthetic data: desk bookings today, a court closure, a cash payment, a staff note, and an open proposal from the desk for a player's booking.</p>
<p class="sub" style="font-size:15px;line-height:1.55;max-width:640px">New since 14 Dec: staff notes, shortening, end-of-day staff close, the player's proposal box, "Unavailable" for staff blocks, workspace tabs that wrap on small phones. Viewports: iPhone 11 414, Galaxy A17 412, 135 % and 200 % text, 320, 768, 1024, 1440.</p></div>
<img src="{jpg("home-in__iphone11")}" style="height:820px;border-radius:22px;border:1px solid #D9E0DD"></div>{foot()}</section>''')
pg("Discovery and booking", "Home, courts, the club grid (staff blocks now read Unavailable), the booking panel.",
   [("home-out__iphone11", "Home, signed out"), ("courts__iphone11", "Courts"), ("club-grid__iphone11", "Club availability"), ("booking-panel__iphone11", "Booking panel")])
pg("The club proposes another time (player)", "The original booking stays until the player accepts; the proposal is never shown as the booking's time before the server says accepted.",
   [("me-proposal__iphone11", "My bookings: notice"), ("booking-proposal__iphone11", "Booking: proposal"), ("booking-proposal__a17-x135", "Large text 135 %"), ("me-proposal__390-text200", "200 % text")])
pg("Reception on a phone", "Staff calendar with bookings and a closure; the booking sheet with staff notes; shortening with the server's price; end of day by staff member.",
   [("staff-cal__iphone11", "Calendar"), ("staff-sheet-notes__iphone11", "Booking: notes"), ("staff-shorten__iphone11", "Shorten"), ("staff-close__iphone11", "End of day")])
pg("Large text and small screens", "200 % text with the booking sheet open; the smallest phone (320); the club grid at 135 %; workspace on a tablet.",
   [("staff-sheet-notes__390-text200", "Sheet · 200 % text, from the list view: known limitation, the open sheet widens to 555 px"), ("courts__narrow320", "Courts · 320"), ("club-grid__a17-x135", "Club grid · 135 %"), ("staff-cal__narrow768", "Workspace · 768")], h=740)
pg("Galaxy A17", "Same screens on the second phone.", [("home-in__a17", "Home"), ("club-grid__a17", "Club grid"), ("booking-proposal__a17", "Proposal"), ("play__a17", "Games")])
for name, title, sub in [("web-public-home__desktop", "Public website · 1440", ""), ("web-club__desktop", "Club availability · 1440", "Booked or unavailable"),
    ("web-staff-overview__desktop", "Club overview · 1440", ""), ("web-staff-calendar__desktop", "Staff calendar with bookings and a closure · 1440", ""),
    ("web-staff-sheet__desktop", "Reception: a valid booking, with staff notes · 1440", "Arrived, move, shorten, cancel; notes are staff-only"),
    ("web-staff-shorten__desktop", "Shortening · 1440", "Price from the club's prices; released time shown; money collected is never refunded automatically"),
    ("web-staff-money__desktop", "Money at the desk · 1440", "Recorded payment, drawer open"), ("web-staff-close__desktop", "End of day by staff member · 1440", "Read only; reconciled with the club's report"),
    ("web-staff-bookings__desktop", "Bookings · 1440", ""), ("web-staff-customers__desktop", "Customers · 1440", ""), ("web-staff-team__desktop", "Team · 1440", ""),
    ("web-staff-calendar__laptop1024", "Staff calendar · 1024", ""), ("web-booking-proposal__desktop", "Player booking with a proposal · 1440", ""),
    ("web-not-found__desktop", "Error: an unknown booking · 1440", ""), ("web-no-games-empty__desktop", "Empty state · 1440", "")]:
    wide(name, title, sub)
CSS = """@page{size:1600px 1000px;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif;color:#141E19;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg{width:1600px;height:1000px;padding:40px 50px;page-break-after:always;position:relative;overflow:hidden;background:#fff}.pg h1{font-size:30px;font-weight:600;margin:0;letter-spacing:-.02em}
.sub{font-size:14.5px;color:#4B5752;margin-top:6px}.row{display:flex;gap:22px;margin-top:20px}figure{margin:0;display:flex;flex-direction:column;gap:8px}figure img{border-radius:18px;border:1px solid #D9E0DD}
figcaption{font-size:12.5px;color:#4B5752}.foot{position:absolute;bottom:20px;left:50px;right:50px;display:flex;justify-content:space-between;font-size:11px;color:#626E69}"""
open(f"{O}/pdf/screens.html", "w").write(f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head><body>{"".join(pages)}</body></html>')
print(len(pages), "pages")
