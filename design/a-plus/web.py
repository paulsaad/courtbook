# Direction A+ website and club administration (browser-rendered prototypes). Same tokens and icons as the app; desktop
# layouts of their own. Every control shown exists in MatchSlot today; nothing removed.
from kit import *
from screens import CLUBS, COURTS, club_card, dates, EN, X

WCSS = """
.w{min-height:100vh}
.topnav{height:4.25rem;background:var(--surface);border-bottom:1px solid var(--line);display:flex;align-items:center;gap:2rem;padding:0 2.5rem}
.topnav a{font-size:.94rem;font-weight:500;color:var(--ink2);text-decoration:none}
.topnav a.on{color:var(--ink)}
.wrap{max-width:72rem;margin:0 auto;padding:0 2.5rem}
.shell{display:flex;min-height:100vh}
.side{width:15.5rem;flex:none;background:var(--surface);border-inline-end:1px solid var(--line);padding:1.1rem .8rem;display:flex;flex-direction:column;gap:.15rem}
.side .it{display:flex;align-items:center;gap:.7rem;padding:.6rem .7rem;border-radius:10px;font-size:.9rem;font-weight:500;color:var(--ink2)}
.side .it.on{background:var(--emt);color:var(--emi);font-weight:600}
.side .grp{font-size:.75rem;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--ink3);padding:1rem .7rem .35rem}
.main{flex:1;min-width:0;padding:1.6rem 2rem 2rem}
.ttl{display:flex;align-items:center;justify-content:space-between;margin-bottom:1.2rem}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:1rem}
.kpi{padding:1rem 1.1rem}
.kpi .v{font-size:1.65rem;font-weight:600;letter-spacing:-.02em;margin-top:.25rem}
table.t{width:100%;border-collapse:separate;border-spacing:0;font-size:.875rem}
table.t th{font-size:.75rem;font-weight:600;color:var(--ink3);text-align:start;padding:.7rem .9rem;border-bottom:1px solid var(--line);background:var(--surface2)}
table.t td{padding:.75rem .9rem;border-bottom:1px solid var(--line);vertical-align:middle}
table.t tr:last-child td{border-bottom:0}
.inp{height:2.6rem;border-radius:var(--r-ctl);border:1px solid var(--line2);background:var(--surface);display:flex;align-items:center;padding:0 .85rem;font-size:.9rem;color:var(--ink)}
.fl{font-size:.8rem;font-weight:500;color:var(--ink2);margin:0 0 .35rem}
.tog{width:2.4rem;height:1.4rem;border-radius:999px;background:var(--em);position:relative;flex:none}
.tog::after{content:"";position:absolute;top:.2rem;inset-inline-end:.2rem;width:1rem;height:1rem;border-radius:999px;background:#fff}
.tog.off{background:var(--line2)}.tog.off::after{inset-inline-end:auto;inset-inline-start:.2rem}
.cal{display:grid;border:1px solid var(--line);border-radius:var(--r-card);overflow:hidden;background:var(--surface)}
.cal .hd{background:var(--surface2);border-bottom:1px solid var(--line);padding:.6rem .7rem;font-size:.8rem;font-weight:600;display:flex;align-items:center;gap:.45rem}
.cal .tm{font-size:.75rem;color:var(--ink3);padding:.2rem .5rem;border-top:1px solid var(--line);height:2.6rem}
.cal .cell{border-top:1px solid var(--line);border-inline-start:1px solid var(--line);height:2.6rem;position:relative}
.bk{position:absolute;display:block;inset-inline:.25rem;border-radius:8px;padding:.3rem .45rem;font-size:.75rem;line-height:1.25;overflow:hidden;z-index:1}
.bk.pl{background:var(--emt);border:1px solid var(--emt2);color:var(--emi)}
.bk.wi{background:#EEF1F0;border:1px solid var(--line2);color:var(--ink)}
.bk.cl{background:repeating-linear-gradient(135deg,#F1F3F2 0 6px,#E6EAE8 6px 12px);border:1px dashed var(--line2);color:var(--ink2)}
.bk.ar{box-shadow:inset 3px 0 0 var(--ok)}
"""

def side(active):
  items = [("Overview", "house"), ("Calendar", "calendar-blank"), ("Desk", "cash-register"), ("Find a booking", "magnifying-glass"), ("Customers", "users")]
  items2 = [("Courts and hours", "court-basketball"), ("Prices", "coins"), ("Coaches", "chalkboard-teacher"), ("Photos and logo", "images")]
  items3 = [("Money", "money"), ("Reports", "chart-bar"), ("Team", "user-plus"), ("Settings", "gear")]
  def blk(xs): return "".join(f'<div class="it {"on" if n==active else ""}">{ph(i, 19)}{n}</div>' for n, i in xs)
  return (f'<aside class="side"><div style="padding:.2rem .5rem 1rem">{logo_compact()}</div>'
          f'<div class="row" style="gap:.6rem;padding:.6rem .7rem;border:1px solid var(--line);border-radius:12px;margin-bottom:.4rem">{club_logo(CLUBS[0], 2)}<div class="grow"><div class="lab trunc" style="font-weight:600">Cedars Sports Club</div><div class="cap">Manager</div></div>{ph("caret-down" if False else "caret-right", 16, "var(--ink3)")}</div>'
          f'{blk(items)}<div class="grp">Club</div>{blk(items2)}<div class="grp">Business</div>{blk(items3)}</aside>')

def admin(active, title, actions, content):
  return (f'<div class="shell">{side(active)}<main class="main"><div class="ttl"><div><div class="cap" style="font-weight:500">Cedars Sports Club · Sunday 13 December</div><h1 class="h-title" style="margin-top:.15rem">{title}</h1></div>'
          f'<div class="row" style="gap:.6rem">{actions}</div></div>{content}</main></div>')

def public_home(variant=""):
  narrow = variant == "narrow"
  fn = [(sport("padel", 26), "Book a court", "See every free time at clubs near you, with its price."),
        (ph("users-three", 26), "Find a game", "Join open games at your level, or post your own and let players ask to join."),
        (ph("chalkboard-teacher", 26), "Find a coach", "Browse coaches by sport and club, then message them on WhatsApp.")]
  cards = "".join(f'<div class="card" style="padding:1.4rem"><span style="width:3.2rem;height:3.2rem;border-radius:1rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{i}</span><div class="h-sec" style="margin-top:1rem">{a}</div><p class="body muted" style="margin:.35rem 0 0">{b}</p></div>' for i, a, b in fn)
  clubs = "".join(club_card(EN, c).replace('margin:0 1.25rem .8rem', 'margin:0') for c in CLUBS[:3])
  nav = (f'<header class="topnav">{logo_compact()}{"" if narrow else "<a class=on>Home</a><a>Courts</a><a>Games</a><a>Coaches</a>"}<span class="grow"></span>'
         f'<a class="btn sec" style="height:2.5rem;padding:0 1rem;font-size:.9rem">Sign in</a></header>')
  hero = (f'<section style="background:var(--surface);border-bottom:1px solid var(--line)"><div class="wrap" style="padding-top:{3 if narrow else 4.5}rem;padding-bottom:{2.5 if narrow else 3.5}rem;display:grid;grid-template-columns:{"1fr" if narrow else "1.1fr .9fr"};gap:3rem;align-items:center">'
          f'<div><h1 style="margin:0;font-size:{2.6 if narrow else 3.4}rem;line-height:1.05;font-weight:600;letter-spacing:-.035em">Your game.<br>Your court. Your time.</h1>'
          f'<p class="body muted" style="font-size:1.1rem;margin:1rem 0 1.5rem;max-width:34rem">Discover courts, find players and connect with coaches across Lebanon. Free to browse; sign in to book.</p>'
          f'<div class="search" style="height:3.4rem;max-width:34rem">{ph("magnifying-glass", 21, "var(--ink3)")}<span>Club or town</span><span class="loc">{ph("map-pin", 15, "var(--red)", "fill")}North Lebanon</span></div></div>'
          + ("" if narrow else f'<div class="card" style="padding:1.2rem;box-shadow:var(--sh2)"><div class="cap" style="font-weight:600;text-transform:uppercase;letter-spacing:.06em">Free tonight</div>' + "".join(f'<div class="row" style="padding:.75rem 0;border-top:{"0" if k==0 else "1px solid var(--line)"};gap:.75rem">{club_logo(c, 2.4)}<div class="grow"><div class="lab" style="font-weight:600">{c["name"]}</div><div class="cap">{c["town"]}</div></div>' + "".join(f'<span class="slot" style="min-width:3.8rem;padding:.35rem"><b class="num" style="font-size:.85rem">{t}</b></span>' for t, p in c["slots"][:2]) + '</div>' for k, c in enumerate(CLUBS[:3]) if c["slots"]) + '</div>')
          + '</div></section>')
  body = (nav + hero + f'<section class="wrap" style="padding-top:2.5rem"><div style="display:grid;grid-template-columns:{"1fr" if narrow else "repeat(3,1fr)"};gap:1rem">{cards}</div></section>'
          f'<section class="wrap" style="padding-top:2.5rem;padding-bottom:3rem"><div class="row" style="justify-content:space-between;margin-bottom:1rem"><h2 class="h-title">Clubs</h2><a class="lab" style="color:var(--em)">All clubs</a></div><div style="display:grid;grid-template-columns:{"1fr" if narrow else "repeat(3,1fr)"};gap:1rem">{clubs}</div></section>')
  return f'<div class="w">{body}</div>'

def player_courts(variant=""):
  narrow = variant == "narrow"
  filt = (f'<aside class="card" style="padding:1.1rem;align-self:start"><div class="fl">Date</div>{dates(EN).replace("padding:0 1rem", "padding:0")}'
          f'<div class="fl" style="margin-top:1.2rem">Sport</div><div class="col" style="gap:.4rem"><span class="chip on">All sports</span><span class="chip">{sport("padel", 16)}Padel</span><span class="chip">{sport("tennis", 16)}Tennis</span><span class="chip">{sport("squash", 16)}Squash</span></div>'
          f'<div class="fl" style="margin-top:1.2rem">Area</div><div class="inp">{ph("map-pin", 16, "var(--red)", "fill")}&nbsp;North Lebanon</div></aside>')
  res = "".join(club_card(EN, c).replace('margin:0 1.25rem .8rem', 'margin:0 0 .9rem') for c in CLUBS)
  nav = f'<header class="topnav">{logo_compact()}<a>Home</a><a class="on">Courts</a><a>Games</a><a>Coaches</a><span class="grow"></span><span class="iconbtn">{ph("bell", 21)}<span class="badge">3</span></span><span class="iconbtn">{ph("chat-circle", 21)}<span class="badge">2</span></span>{avatar("LH", 2.5, None)}</header>'
  if narrow:
    nav = f'<header class="topnav" style="padding:0 1.5rem">{logo_compact()}<span class="grow"></span><span class="iconbtn">{ph("bell", 21)}<span class="badge">3</span></span><span class="iconbtn">{ph("chat-circle", 21)}<span class="badge">2</span></span></header>'
    return f'<div class="w">{nav}<div style="padding:1.5rem"><div class="row" style="justify-content:space-between"><h1 class="h-title">Courts</h1><div class="seg" style="width:10rem"><span class="on">{ph("list-bullets", 15)}List</span><span>{ph("map-trifold", 15)}Map</span></div></div><div style="margin:1rem 0">{dates(EN).replace("padding:0 1rem", "padding:0")}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:.9rem">{res.replace("margin:0 0 .9rem", "margin:0")}</div></div></div>'
  return (f'<div class="w">{nav}<div class="wrap" style="padding-top:1.8rem;max-width:80rem"><div class="row" style="justify-content:space-between;margin-bottom:1.2rem"><h1 class="h-title">Courts · Sunday 13 December</h1><div class="seg" style="width:11rem"><span class="on">{ph("list-bullets", 15)}List</span><span>{ph("map-trifold", 15)}Map</span></div></div>'
          f'<div style="display:grid;grid-template-columns:18rem 1fr;gap:1.5rem">{filt}<div>{res}</div></div></div></div>')

def overview(variant=""):
  k = [("Bookings today", "38", "+6 vs last Sunday"), ("Courts in use now", "3 of 4", "until 21:30"), ("To collect today", "$412", "9 bookings unpaid"), ("Walk-ins today", "7", "2 not yet arrived")]
  kp = "".join(f'<div class="card kpi"><div class="cap" style="font-weight:500">{a}</div><div class="v num">{b}</div><div class="cap">{c}</div></div>' for a, b, c in k)
  rows = [("18:00", "Padel 1", "Rania Haddad", "Player", "Arrived", "$32 paid"), ("18:30", "Tennis 1", "Walk-in · Sami", "Desk", "Due", "$22 due"), ("19:00", "Padel 2", "Jad Daher", "Player", "Due", "$32 due"),
          ("19:30", "Squash 1", "Closed · maintenance", "Block", "—", "—"), ("20:00", "Padel 1", "Lara Haddad", "Player", "Due", "$45 due")]
  tr = "".join(f'<tr><td class="num">{t}</td><td>{c}</td><td style="font-weight:500">{n}</td><td><span class="pill">{s}</span></td><td>{"<span class=\'pill em\'>"+st+"</span>" if st=="Arrived" else ("<span class=\'pill warn\'>"+st+"</span>" if st=="Due" else st)}</td><td class="num">{m}</td></tr>' for t, c, n, s, st, m in rows)
  content = (f'<div class="kpis">{kp}</div><div style="display:grid;grid-template-columns:1.6fr 1fr;gap:1rem;margin-top:1rem">'
             f'<div class="card" style="overflow:hidden"><div class="row" style="justify-content:space-between;padding:1rem 1.1rem"><h2 class="h-sec">Next arrivals</h2><a class="lab" style="color:var(--em)">Open calendar</a></div><table class="t"><tr><th>Time</th><th>Court</th><th>Customer</th><th>Source</th><th>Status</th><th>Money</th></tr>{tr}</table></div>'
             f'<div class="col" style="gap:1rem"><div class="card" style="padding:1.1rem"><h2 class="h-sec">Needs attention</h2>'
             f'<div class="li" style="padding:.75rem 0;border-top:0">{ph("user-plus", 19, "var(--em)")}<div class="grow"><div class="lab">2 coach requests</div><div class="cap">Approve or decline</div></div>{ph("caret-right", 16, "var(--ink3)")}</div>'
             f'<div class="li" style="padding:.75rem 0">{ph("calendar-x", 19, "var(--err)")}<div class="grow"><div class="lab">1 late cancellation</div><div class="cap">Padel 2 · decide the charge</div></div>{ph("caret-right", 16, "var(--ink3)")}</div>'
             f'<div class="li" style="padding:.75rem 0">{ph("clock", 19, "var(--warn)")}<div class="grow"><div class="lab">Drawer not closed</div><div class="cap">Saturday 12 Dec</div></div>{ph("caret-right", 16, "var(--ink3)")}</div></div>'
             f'<div class="card" style="padding:1.1rem"><h2 class="h-sec">Opening today</h2><p class="body muted" style="margin:.4rem 0 0" class="num">08:00–23:00 · 4 courts · Squash 1 closed 19:30–21:00</p></div></div></div>')
  return admin("Overview", "Overview", f'<a class="btn sec" style="height:2.5rem;padding:0 1rem">{ph("plus", 17)}Walk-in</a><a class="btn pri" style="height:2.5rem;padding:0 1rem">{ph("calendar-blank", 17)}Calendar</a>', content)

def calendar(variant=""):
  courts = [("padel", "Padel 1"), ("padel", "Padel 2"), ("tennis", "Tennis 1"), ("squash", "Squash 1")]
  hours = ["16:00", "16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30"]
  blocks = {0: [(4, 3, "pl ar", "Rania Haddad", "18:00–19:30 · paid"), (8, 3, "pl", "Lara Haddad", "20:00–21:30 · $45 due")], 1: [(0, 2, "wi", "Walk-in · Karim", "16:00–17:00 · paid"), (6, 3, "pl", "Jad Daher", "19:00–20:30 · due")],
            2: [(5, 2, "wi", "Walk-in · Sami", "18:30–19:30 · $22 due"), (9, 2, "pl", "Maya Saad", "20:30–21:30")], 3: [(7, 3, "cl", "Closed", "Maintenance 19:30–21:00")]}
  grid = f'<div class="cal" style="grid-template-columns:4.2rem repeat(4,1fr)"><div class="hd"></div>' + "".join(f'<div class="hd" style="border-inline-start:1px solid var(--line)">{sport(s, 16)}{n}</div>' for s, n in courts)
  for r, h in enumerate(hours):
    grid += f'<div class="tm num">{h}</div>'
    for ci in range(4):
      inner = "".join(f'<div class="bk {cls}" style="top:.2rem;height:calc({span*2.6}rem - .4rem)"><b style="font-weight:600">{who}</b><br><span class="num">{sub}</span></div>' for start, span, cls, who, sub in blocks.get(ci, []) if start == r)
      grid += f'<div class="cell">{inner}</div>'
  grid += '</div>'
  legend = '<div class="row" style="gap:1rem;margin-top:.8rem">' + "".join(f'<span class="row cap" style="gap:.4rem"><span class="bk {c}" style="position:static;width:1rem;height:.8rem;padding:0"></span>{t}</span>' for c, t in [("pl", "Player booking"), ("wi", "Walk-in"), ("cl", "Closed or blocked"), ("pl ar", "Arrived")]) + '</div>'
  head = f'<div class="row" style="justify-content:space-between;margin-bottom:1rem"><div class="row" style="gap:.5rem"><span class="iconbtn">{ph("caret-left", 18)}</span><span class="lab" style="font-size:1rem;font-weight:600">Sunday 13 December</span><span class="iconbtn">{ph("caret-right", 18)}</span><span class="chip">Today</span></div><div class="seg" style="width:14rem"><span class="on">Day</span><span>Week</span><span>Courts</span></div></div>'
  return admin("Calendar", "Calendar", f'<a class="btn sec" style="height:2.5rem;padding:0 1rem">{ph("prohibit", 17)}Close a court</a><a class="btn pri" style="height:2.5rem;padding:0 1rem">{ph("plus", 17)}Walk-in</a>', head + grid + legend)

def desk(variant=""):
  arr = [("19:00", "Padel 2", "Jad Daher", "$32 due", False), ("18:30", "Tennis 1", "Walk-in · Sami", "$22 due", False), ("18:00", "Padel 1", "Rania Haddad", "Paid", True), ("20:00", "Padel 1", "Lara Haddad", "$45 due", False)]
  lst = "".join(f'<div class="li" style="{"background:var(--emt)" if n=="Jad Daher" else ""}"><span class="num lab" style="width:3rem">{t}</span><div class="grow"><div class="lab" style="font-weight:600">{n}</div><div class="cap">{c}</div></div>{"<span class=\'pill em\'>Arrived</span>" if a else "<span class=\'pill warn num\'>"+m+"</span>"}</div>' for t, c, n, m, a in arr)
  detail = (f'<div class="card" style="padding:1.3rem"><div class="row" style="justify-content:space-between"><div><div class="cap">Booking · Padel 2</div><h2 class="h-title" style="margin-top:.15rem">Jad Daher</h2><div class="body muted num">Sunday 13 Dec · 19:00–20:30 · 90 min</div></div><span class="pill warn">Not arrived</span></div>'
            f'<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:.8rem;margin-top:1.2rem">' + "".join(f'<div style="padding:.85rem;border:1px solid var(--line);border-radius:12px;background:var(--surface2)"><div class="cap">{a}</div><div class="num" style="font-size:1.3rem;font-weight:600;margin-top:.2rem">{b}</div></div>' for a, b in [("Price", "$32"), ("Paid", "$0"), ("To collect", "$32")]) + '</div>'
            f'<div class="fl" style="margin-top:1.3rem">Record a payment</div><div class="row" style="gap:.6rem"><div class="inp num" style="width:8rem">$32.00</div><div class="seg" style="width:14rem"><span class="on">Cash</span><span>Card</span><span>Other</span></div><a class="btn pri" style="height:2.6rem;padding:0 1.1rem">Record $32</a></div>'
            f'<div class="row" style="gap:.6rem;margin-top:1.2rem;padding-top:1.1rem;border-top:1px solid var(--line)"><a class="btn sec" style="height:2.5rem;padding:0 1rem">{ph("check-circle", 17)}Mark arrived</a><a class="btn sec" style="height:2.5rem;padding:0 1rem">{ph("clock", 17)}Late arrival</a><a class="btn sec" style="height:2.5rem;padding:0 1rem">{ph("pencil-simple", 17)}Move or shorten</a><a class="btn dan" style="height:2.5rem;padding:0 1rem">{ph("calendar-x", 17)}Cancel</a></div>'
            f'<div class="fl" style="margin-top:1.3rem">Notes</div><div class="inp" style="height:3.2rem;color:var(--ink3)">Add a note for the desk (visible to staff only)</div></div>')
  content = f'<div style="display:grid;grid-template-columns:22rem 1fr;gap:1rem"><div class="list" style="margin:0"><div class="li" style="justify-content:space-between"><span class="h-sec">Today at the desk</span><span class="cap">12 left</span></div>{lst}</div>{detail}</div>'
  return admin("Desk", "Desk", f'<div class="inp" style="width:16rem;color:var(--ink3)">{ph("magnifying-glass", 17)}&nbsp;Name or phone</div><a class="btn pri" style="height:2.5rem;padding:0 1rem">{ph("plus", 17)}Walk-in</a>', content)

def courts_admin(variant=""):
  cr = [("padel", "Padel 1", "Padel", True), ("padel", "Padel 2", "Padel", True), ("tennis", "Tennis 1", "Tennis · clay", True), ("squash", "Squash 1", "Squash", False)]
  tr = "".join(f'<tr><td><div class="row" style="gap:.6rem">{sport(s, 18, "var(--em)")}<b style="font-weight:600">{n}</b></div></td><td>{k}</td><td><div class="tog {"" if a else "off"}"></div></td><td class="cap">{"Bookable" if a else "Hidden from players"}</td><td style="text-align:end"><a class="lab" style="color:var(--em)">Edit</a></td></tr>' for s, n, k, a in cr)
  hrs = "".join(f'<tr><td>{d}</td><td class="num">{h}</td><td style="text-align:end"><a class="lab" style="color:var(--em)">Change</a></td></tr>' for d, h in [("Monday–Friday", "08:00–23:00"), ("Saturday", "08:00–24:00"), ("Sunday", "09:00–22:00")])
  cl = "".join(f'<div class="li">{ph("prohibit", 18, "var(--err)")}<div class="grow"><div class="lab">{a}</div><div class="cap">{b}</div></div><a class="lab" style="color:var(--em)">Remove</a></div>' for a, b in [("Squash 1 · maintenance", "Sun 13 Dec, 19:30–21:00"), ("Whole club · holiday", "Fri 25 Dec, all day")])
  content = (f'<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:1rem"><div class="card" style="overflow:hidden"><div class="row" style="justify-content:space-between;padding:1rem 1.1rem"><h2 class="h-sec">Courts</h2><a class="btn sec" style="height:2.3rem;padding:0 .9rem;font-size:.85rem">{ph("plus", 16)}Add court</a></div><table class="t"><tr><th>Court</th><th>Sport</th><th>Active</th><th></th><th></th></tr>{tr}</table></div>'
             f'<div class="col" style="gap:1rem"><div class="card" style="overflow:hidden"><div style="padding:1rem 1.1rem"><h2 class="h-sec">Weekly hours</h2></div><table class="t">{hrs}</table></div>'
             f'<div class="list" style="margin:0"><div class="li" style="justify-content:space-between"><span class="h-sec">Closures</span><a class="lab" style="color:var(--em)">Close a court</a></div>{cl}</div></div></div>'
             f'<div class="card" style="padding:1.1rem;margin-top:1rem"><h2 class="h-sec">Booking rules</h2><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:1rem;margin-top:.9rem">'
             + "".join(f'<div><div class="fl">{a}</div><div class="inp num">{b}</div></div>' for a, b in [("Shortest booking", "60 min"), ("Longest booking", "180 min"), ("Steps", "30 min"), ("Free cancellation until", "6 h before")]) + '</div></div>')
  return admin("Courts and hours", "Courts and hours", "", content)

def coaches_admin(variant=""):
  req = [("Rami Khoury", "RK", "Padel, Tennis · levels 3–7", "$40/h", "Requested 2 days ago")]
  rq = "".join(f'<div class="li">{avatar(i, 2.6, None)}<div class="grow"><div class="lab" style="font-weight:600">{n}</div><div class="cap">{s} · {p} · {w}</div></div><a class="btn sec" style="height:2.3rem;padding:0 .9rem;font-size:.85rem">Decline</a><a class="btn pri" style="height:2.3rem;padding:0 .9rem;font-size:.85rem">Approve</a></div>' for n, i, s, p, w in req)
  ap = [("Ali Fares", "AF", "Padel · all levels", "$35/h", "Listed"), ("Nour Aoun", "NA", "Tennis · beginners, juniors", "$30/h", "Paused by the coach")]
  tr = "".join(f'<tr><td><div class="row" style="gap:.6rem">{avatar(i, 2.1, None)}<b style="font-weight:600">{n}</b></div></td><td>{s}</td><td class="num">{p}</td><td><span class="pill {"em" if st=="Listed" else ""}">{st}</span></td><td style="text-align:end"><a class="lab" style="color:var(--err)">Remove from club</a></td></tr>' for n, i, s, p, st in ap)
  content = (f'<div class="list" style="margin:0 0 1rem"><div class="li"><span class="h-sec">Requests</span><span class="pill warn">1 waiting</span></div>{rq}</div>'
             f'<div class="card" style="overflow:hidden"><div style="padding:1rem 1.1rem"><h2 class="h-sec">Coaches at your club</h2><p class="cap" style="margin:.25rem 0 0">Coaches arrange sessions with players directly; MatchSlot takes no booking or payment for coaching.</p></div><table class="t"><tr><th>Coach</th><th>Sports and levels</th><th>Price</th><th>Status</th><th></th></tr>{tr}</table></div>')
  return admin("Coaches", "Coaches", "", content)

def money(variant=""):
  k = [("Collected today", "$286", "Cash $214 · card $72"), ("Still to collect", "$412", "9 bookings"), ("Refunds and corrections", "$0", "none today"), ("Drawer", "Open", "since 08:02 · Rania")]
  kp = "".join(f'<div class="card kpi"><div class="cap" style="font-weight:500">{a}</div><div class="v num">{b}</div><div class="cap">{c}</div></div>' for a, b, c in k)
  rows = [("18:04", "Rania Haddad", "Padel 1 · 18:00", "Cash", "$32", "Desk · Maya"), ("17:12", "Walk-in · Karim", "Padel 2 · 16:00", "Card", "$24", "Desk · Maya"), ("16:40", "Omar Saad", "Tennis 1 · 16:00", "Cash", "$18", "Desk · Maya"),
          ("15:58", "Correction", "Squash 1 · 14:00 · reason: entered twice", "Cash", "−$15", "Manager · Rania")]
  tr = "".join(f'<tr><td class="num">{t}</td><td style="font-weight:500">{n}</td><td class="cap" style="font-size:.85rem">{b}</td><td><span class="pill">{m}</span></td><td class="num" style="font-weight:600;{"color:var(--err)" if a.startswith("−") else ""}">{a}</td><td class="cap">{w}</td></tr>' for t, n, b, m, a, w in rows)
  content = (f'<div class="kpis">{kp}</div><div class="card" style="overflow:hidden;margin-top:1rem"><div class="row" style="justify-content:space-between;padding:1rem 1.1rem"><h2 class="h-sec">Payments · Sunday 13 December</h2><div class="row" style="gap:.5rem"><span class="chip on">All</span><span class="chip">Cash</span><span class="chip">Card</span><a class="btn sec" style="height:2.3rem;padding:0 .9rem;font-size:.85rem">{ph("receipt", 16)}Day report</a></div></div>'
             f'<table class="t"><tr><th>Time</th><th>Customer</th><th>Booking</th><th>Method</th><th>Amount</th><th>Recorded by</th></tr>{tr}</table></div>')
  return admin("Money", "Money", f'<a class="btn sec" style="height:2.5rem;padding:0 1rem">{ph("door-open", 17)}Close drawer</a>', content)

def settings(variant=""):
  f = lambda a, b, w="1fr": f'<div><div class="fl">{a}</div><div class="inp">{b}</div></div>'
  content = (f'<div style="display:grid;grid-template-columns:1.3fr 1fr;gap:1rem"><div class="card" style="padding:1.3rem"><h2 class="h-sec">Club details</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-top:1rem">'
             f'{f("Club name", "Cedars Sports Club")}{f("Phone", "+961 9 540 120")}{f("Town", "Byblos")}{f("Map link", "maps.app.goo.gl/…")}</div>'
             f'<div style="margin-top:1rem"><div class="fl">About the club</div><div class="inp" style="height:5rem;align-items:flex-start;padding-top:.7rem">Padel, tennis and squash in the heart of Byblos.</div></div>'
             f'<div style="margin-top:1rem"><div class="fl">Facilities</div><div class="row" style="gap:.45rem;flex-wrap:wrap">' + "".join(f'<span class="chip {"on" if on else ""}">{x}</span>' for x, on in [("Parking", 1), ("Changing rooms", 1), ("Floodlights", 1), ("Drinking water", 1), ("Café", 0), ("Equipment rental", 0)]) + '</div></div>'
             f'<div class="row" style="justify-content:flex-end;gap:.6rem;margin-top:1.3rem"><a class="btn sec" style="height:2.5rem;padding:0 1rem">Cancel</a><a class="btn pri" style="height:2.5rem;padding:0 1.1rem">Save changes</a></div></div>'
             f'<div class="col" style="gap:1rem"><div class="card" style="padding:1.3rem"><h2 class="h-sec">Payments</h2><div class="li" style="padding:.8rem 0 0;border:0"><div class="grow"><div class="lab">Players pay at the club desk</div><div class="cap">Online payment is not active</div></div><div class="tog"></div></div>'
             f'<p class="cap" style="margin:.8rem 0 0">MatchSlot charges no fee on bookings paid at the club.</p></div>'
             f'<div class="card" style="padding:1.3rem"><h2 class="h-sec">Logo and photos</h2><div class="row" style="gap:.6rem;margin-top:.9rem">{club_logo(CLUBS[0], 4)}' + "".join(f'<div style="width:4rem;height:4rem;border-radius:12px;background:linear-gradient(160deg,#3C86A8,#1D4E66)"></div>' for _ in range(2)) + f'<div style="width:4rem;height:4rem;border-radius:12px;border:1.5px dashed var(--line2);display:flex;align-items:center;justify-content:center;color:var(--ink3)">{ph("plus", 20)}</div></div><p class="cap" style="margin:.7rem 0 0">Photos appear on the club page after MatchSlot screening.</p></div></div></div>')
  return admin("Settings", "Settings", "", content)

WEB = {"public-home": (public_home, "Public website, home"), "player-courts": (player_courts, "Player workspace, courts"), "club-overview": (overview, "Club overview"),
       "staff-calendar": (calendar, "Staff calendar"), "reception": (desk, "Reception desk"), "court-mgmt": (courts_admin, "Court management"),
       "coach-mgmt": (coaches_admin, "Coach management"), "finance": (money, "Financial view"), "settings": (settings, "Club settings")}
