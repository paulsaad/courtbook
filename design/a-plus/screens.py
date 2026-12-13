# Direction A+ player screens (browser-rendered prototypes). Content is synthetic; every element maps to an existing
# MatchSlot capability (no invented functionality).
from kit import *
import kit

# ---------------------------------------------------------------- strings (EN, AR)
EN = dict(main="Main", home="Home", courts="Courts", games="Games", bookings="Bookings", profile="Profile", signin="Sign in",
  demo="Fictional demo club", hi="Good evening, {n}", confirmed="Confirmed", ahead="book up to 14 days ahead", date_today="Sunday 13 December", search="Club or town", area="North Lebanon",
  book="Book a court", find="Find a game", coach="Find a coach", next="Your next booking", see_all="See all",
  your_games="Your games", fav="Favourite clubs", next_free="Next free", pay_club="Pay at the club", free_until="Free cancellation until {t}",
  organising="You organise", spots="{n} spots open", spot1="1 spot left", levels="Levels {a}–{b}", courts_title="Courts", list="List", map="Map",
  clubs_on="{n} clubs · {d}", from_="from", more="+{n}", fully="Fully booked today", next_at="Next free {t}", all="All",
  book_tab="Book", games_tab="Games", coaches_tab="Coaches", info_tab="Info", duration="Duration", minutes="{n} min",
  open_rules="Open 08:00–23:00 · Free cancellation until 6 h before · Pay at the desk", booked="Booked", review="Review booking",
  court="Court", date="Date", time="Time", total="Total", court_price="Court, 90 min", service="Booking fee", fee_none="None", payment="Payment",
  pay_desk="Pay the court at the club when you arrive.", cancel_by="Cancel for free until", confirm="Reserve: you pay at the club", terms="Confirmed straight away · nothing is paid through the app · free cancellation until 6 h before",
  upcoming="Upcoming", past="Past and cancelled", later="Later", dec="Dec", sat="Sat", tue="Tue", thu="Thu")
AR = dict(main="الرئيسية", home="الرئيسية", courts="الملاعب", games="المباريات", bookings="حجوزاتي", profile="حسابي", signin="تسجيل الدخول",
  demo="نادٍ تجريبي وهمي", hi="مساء الخير، {n}", confirmed="مؤكَّد", ahead="الحجز حتى 14 يومًا مسبقًا", date_today="الأحد 13 كانون الأول", search="نوادٍ أو بلدات", area="شمال لبنان",
  book="احجز ملعبًا", find="ابحث عن مباراة", coach="ابحث عن مدرّب", next="حجزك القادم", see_all="عرض الكل",
  your_games="مبارياتك", fav="النوادي المفضّلة", next_free="أقرب وقت", pay_club="الدفع في النادي", free_until="إلغاء مجاني حتى {t}",
  organising="أنت المنظّم", spots="{n} أماكن متاحة", spot1="مكان واحد متبقٍّ", levels="المستوى {a}–{b}", courts_title="الملاعب", list="قائمة", map="خريطة",
  clubs_on="{n} نوادٍ · {d}", from_="من", more="+{n}", fully="محجوز بالكامل اليوم", next_at="أقرب وقت {t}", all="الكل",
  book_tab="احجز", games_tab="المباريات", coaches_tab="المدرّبون", info_tab="معلومات", duration="المدة", minutes="{n} دقيقة",
  open_rules="مفتوح 08:00–23:00 · إلغاء مجاني حتى 6 ساعات قبل الموعد · الدفع في الاستقبال", booked="محجوز", review="مراجعة الحجز",
  court="الملعب", date="التاريخ", time="الوقت", total="المجموع", court_price="الملعب، 90 دقيقة", service="رسم الحجز", fee_none="لا يوجد", payment="الدفع",
  pay_desk="ادفع ثمن الملعب في النادي عند وصولك.", cancel_by="إلغاء مجاني حتى", confirm="احجز: الدفع في النادي", terms="تأكيد فوري · لا دفع عبر التطبيق · إلغاء مجاني حتى 6 ساعات قبل الموعد",
  upcoming="القادمة", past="السابقة والملغاة", later="لاحقًا", dec="كانون الأول", sat="السبت", tue="الثلاثاء", thu="الخميس",
  x={"Sun": "أحد", "Mon": "إثنين", "Tue": "ثلاثاء", "Wed": "أربعاء", "Thu": "خميس", "Fri": "جمعة", "Sat": "سبت", "Dec": "ك1", "December": "كانون الأول",
     "Padel": "بادل", "Tennis": "تنس", "Squash": "اسكواش", "Tennis · clay": "تنس · ترابي", "Padel 1": "بادل 1", "Padel 2": "بادل 2", "Tennis 1": "تنس 1", "Squash 1": "اسكواش 1",
     "Wed 16 Dec · 20:00": "أربعاء 16 ك1 · <span class='ltr'>20:00</span>", "Thu 17 Dec · 18:00": "خميس 17 ك1 · <span class='ltr'>18:00</span>",
     "Sun 13 Dec": "الأحد 13 ك1", "Mon 18:00": "الإثنين <span class='ltr'>18:00</span>", "Saturday 19 December": "السبت 19 كانون الأول",
     "20:00–21:30 · 90 min": "<span class='ltr'>20:00–21:30</span> · 90 دقيقة", "Padel 1 · Padel": "بادل 1 · بادل", "Sat 19 Dec, 14:00": "السبت 19 ك1، <span class='ltr'>14:00</span>",
     "Byblos": "جبيل", "Batroun": "البترون", "Tripoli": "طرابلس", "El Mina": "الميناء", "more": "أخرى", "Court": "ملعب", "Game · you organise": "مباراة · أنت المنظّم",
     "km": "كم"})
def X(L, s):
  return L.get("x", {}).get(s, s)

# synthetic club logos (drawn here; real clubs upload theirs through club media)
def L_cedars(): return '<svg viewBox="0 0 48 48" width="100%" height="100%"><rect width="48" height="48" fill="#0F5A3C"/><path d="M24 9l9 13h-5l7 9h-6l6 8H13l6-8h-6l7-9h-5z" fill="#F4F1E6"/><rect x="22.5" y="38" width="3" height="5" fill="#F4F1E6"/></svg>'
def L_batroun(): return '<svg viewBox="0 0 48 48" width="100%" height="100%"><rect width="48" height="48" fill="#E9F2F8"/><circle cx="24" cy="20" r="9" fill="#F2B544"/><path d="M4 32c6-4 10-4 16 0s10 4 16 0 8-4 8-4v20H4z" fill="#1D5F8C"/><path d="M4 38c6-4 10-4 16 0s10 4 16 0 8-4 8-4" stroke="#fff" stroke-width="2" fill="none"/></svg>'
def L_tripoli(): return '<svg viewBox="0 0 48 48" width="100%" height="100%"><rect width="48" height="48" fill="#FFF7EC"/><circle cx="24" cy="24" r="15" fill="none" stroke="#B4441F" stroke-width="3"/><path d="M14 18c7 3 13 3 20 0M14 30c7-3 13-3 20 0" stroke="#B4441F" stroke-width="2.5" fill="none"/></svg>'
CLUBS = [
  dict(id="cedars", name="Cedars Sports Club", town="Byblos", km="4 km", sports=["padel", "tennis", "squash"], price="$24", fav=True, logo=L_cedars(),
       slots=[("14:00", "$24"), ("15:30", "$24"), ("17:00", "$32"), ("18:30", "$32")], more=5),
  dict(id="batroun", name="Batroun Padel & Tennis Club", town="Batroun", km="11 km", sports=["padel", "tennis"], price="$20", fav=True, logo=L_batroun(), demo=True,
       slots=[("16:00", "$20"), ("19:00", "$28")], more=0),
  dict(id="tripoli", name="Tripoli Tennis Centre", town="Tripoli", km="26 km", sports=["tennis"], price="$18", fav=False, logo=L_tripoli(), slots=[], full=True, next_at="Mon 18:00"),
  dict(id="mina", name="Al Mina Courts", town="El Mina", km="27 km", sports=["padel", "football"], price="$30", fav=False, logo=None, mono="AM",
       slots=[("20:00", "$30")], more=0),
]
LONG_CLUB = dict(id="long", name="Al-Mina Grand Padel, Tennis and Squash Sporting Club of Tripoli", town="El Mina, Tripoli", km="27 km",
  sports=["padel", "tennis", "squash", "badminton", "tabletennis"], price="$1,250", fav=False, logo=None, mono="AG",
  slots=[("07:00", "$1,250"), ("21:30", "$1,480")], more=12)

import urllib.parse
def photo_bg(seed):  # a synthetic "photo" (illustrated silhouette), never a real person
  pal = [("#C9A27E", "#7A5A44"), ("#8DB3A0", "#3E6B57"), ("#B9A7D6", "#5B4C82"), ("#E2B48A", "#8C5A33")][seed % 4]
  svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="{pal[0]}"/>'
         f'<circle cx="20" cy="16" r="7" fill="{pal[1]}"/><path d="M6 40c2-9 8-13 14-13s12 4 14 13z" fill="{pal[1]}"/></svg>')
  return "url(&#39;data:image/svg+xml," + urllib.parse.quote(svg) + "&#39;) center/cover"

def header_in(L, unread_n=3, unread_m=2):
  return (f'<div class="pad row" style="justify-content:space-between;margin-top:.35rem">{logo_compact()}'
          f'<div class="row" style="gap:.45rem;flex:none"><span class="iconbtn" aria-label="Notifications, {unread_n} unread">{ph("bell", 22)}<span class="badge num">{unread_n}</span></span>'
          f'<span class="iconbtn" aria-label="Messages, {unread_m} unread">{ph("chat-circle", 22)}<span class="badge num">{unread_m}</span></span></div></div>')

def shortcut(icon_html, label):
  return (f'<div class="card col" style="flex:1;align-items:center;gap:.6rem;padding:1rem .4rem .9rem;min-width:0">'
          f'<span style="width:3.1rem;height:3.1rem;border-radius:1rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{icon_html}</span>'
          f'<span class="lab" style="text-align:center">{label}</span></div>')

def ticket(L, big=False, club=CLUBS[0], d=("Sat", "19", "Dec"), t="20:00–21:30", court="Padel 1", price="$45", cut="14:00", sp="padel"):
  return (f'<div class="ticket"><div class="stub"><small>{X(L, d[0])}</small><strong class="num">{d[1]}</strong><small>{X(L, d[2])}</small></div>'
          f'<span class="notch t"></span><span class="notch b"></span>'
          f'<div class="main"><div class="row" style="gap:.6rem;align-items:flex-start"><div class="grow">'
          f'<div class="num" style="font-size:1.28rem;font-weight:600;letter-spacing:-.015em"><span class="ltr">{t}</span></div>'
          f'<div class="body muted trunc" style="margin-top:.1rem">{X(L, court)} · {club["name"]}</div></div>{club_logo(club, 2.4)}</div>'
          f'<div class="row" style="gap:.45rem;margin-top:.7rem;flex-wrap:wrap"><span class="pill" style="background:var(--okbg);color:var(--ok);border-color:#BFE2CE">{ph("check-circle", 14)}{L.get("confirmed", "Confirmed")}</span><span class="pill">{ph("coins", 14)}{L["pay_club"]} · <span class="num ltr">{price}</span></span>'
          f'<span class="pill em">{ph("clock", 14)}{L["free_until"].format(t=f"<span class='ltr'>{cut}</span>")}</span></div></div></div>')

def home_in(L, rtl=False, variant=""):
  games = [("padel", "Wed 16 Dec · 20:00", "Cedars Sports Club", "4–6", L["organising"], 2, ["LP", None, None, None]),
           ("tennis", "Thu 17 Dec · 18:00", "Tripoli Tennis Centre", "4–6", "Jad Daher", 1, ["JD", "RK", "MS", None])]
  grow = ""
  for s, when, club, lv, org, open_, avs in games:
    stack = "".join(((avatar(a, 1.7, photo_bg(i) if i % 2 == 0 else None) if a else '<div class="av" style="width:1.7rem;height:1.7rem;background:var(--surface2);border:1.5px dashed var(--line2)"></div>')) for i, a in enumerate(avs))
    grow += (f'<div class="li"><span style="width:2.6rem;height:2.6rem;border-radius:.9rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{sport(s, 22)}</span>'
             f'<div class="grow"><div class="lab num" style="font-weight:600">{X(L, when)}</div><div class="cap trunc">{club} · {L["levels"].format(a=lv.split("–")[0], b=lv.split("–")[1])}</div>'
             f'<div class="row" style="gap:.5rem;margin-top:.4rem"><div class="row" style="gap:0">{stack}</div><span class="cap" style="color:{"var(--red)" if open_==1 else "var(--ink2)"};font-weight:500">{L["spot1"] if open_==1 else L["spots"].format(n=open_)}</span></div></div>'
             f'{ph("caret-left" if rtl else "caret-right", 18, "var(--ink3)")}</div>')
  favs = ""
  for c in CLUBS[:2]:
    favs += (f'<div class="card" style="min-width:15.5rem;padding:.85rem"><div class="row" style="gap:.65rem">{club_logo(c, 2.6)}<div class="grow"><div class="lab trunc" style="font-weight:600">{c["name"]}</div><div class="cap">{X(L, c["town"])} · {c["km"].replace(" km", " " + X(L, "km"))}</div></div>{ph("heart", 20, "var(--em)", "fill")}</div>'
             f'<div class="row" style="gap:.4rem;margin-top:.7rem"><span class="cap">{L["next_free"]}</span>{"".join(f"<span class=\'pill em num\'>{s[0]}</span>" for s in c["slots"][:3])}</div></div>')
  body = (statusbar() + header_in(L) +
    f'<div class="pad" style="margin-top:1.15rem"><div class="cap" style="font-weight:500">{L["date_today"]}</div><h1 class="h-display" style="margin-top:.15rem">{L["hi"].format(n="Lara")}</h1></div>'
    f'<div class="pad" style="margin-top:1rem"><div class="search">{ph("magnifying-glass", 20, "var(--ink3)")}<span>{L["search"]}</span><span class="loc">{ph("map-pin", 15, "var(--red)", "fill")}{L["area"]}</span></div></div>'
    f'<div class="pad row" style="gap:.65rem;margin-top:1rem;align-items:stretch">{shortcut(sport("padel", 26), L["book"])}{shortcut(ph("users-three", 26), L["find"])}{shortcut(ph("chalkboard-teacher", 26), L["coach"])}</div>'
    + (f'<div class="card" style="margin:1.6rem 1.25rem 0;padding:1.1rem"><div class="row" style="gap:.75rem;align-items:flex-start"><span style="width:2.6rem;height:2.6rem;border-radius:.9rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{ph("map-pin", 21)}</span><div class="grow"><div class="h-sec">Where do you usually play?</div><p class="cap" style="margin:.25rem 0 .8rem;color:var(--ink2)">Pick one or more areas. We keep them on your account, so they are ready on any device.</p><div class="row" style="gap:.45rem;flex-wrap:wrap"><span class="chip on">Batroun</span><span class="chip">Byblos</span><span class="chip">Tripoli</span><span class="chip">{ph("plus", 15)}More</span></div></div></div></div>'
       f'<div class="sec"><h2 class="h-sec">{L["next"]}</h2></div><div class="card" style="margin:0 1.25rem;padding:1.2rem;text-align:center"><p class="body muted" style="margin:0 0 .8rem">No bookings yet. Free times are waiting at clubs near you.</p><a class="btn pri" style="width:11rem;margin:0 auto">{L["book"]}</a></div>' if variant == "new" else
   f'<div class="sec"><h2 class="h-sec">{L["next"]}</h2><a>{L["see_all"]}</a></div>{ticket(L)}'
   f'<div class="sec"><h2 class="h-sec">{L["your_games"]}</h2><a>{L["see_all"]}</a></div><div class="list">{grow}</div>'
   f'<div class="sec"><h2 class="h-sec">{L["fav"]}</h2></div><div class="row pad" style="gap:.7rem;overflow:hidden;align-items:stretch">{favs}</div>')
    + tabbar("home", L))
  return f'<div class="app">{body}</div>'

def home_out(L, rtl=False, variant=""):
  fn = [(sport("padel", 24), "Book a court", "See free times and prices at clubs near you."),
        (ph("users-three", 24), "Find a game", "Join open games at your level, or post your own."),
        (ph("chalkboard-teacher", 24), "Find a coach", "Browse coaches by sport and club, then message them.")]
  rows = "".join(f'<div class="li" style="padding:1rem"><span style="width:2.9rem;height:2.9rem;border-radius:1rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{i}</span><div class="grow"><div class="lab" style="font-weight:600;font-size:.95rem">{a}</div><div class="cap" style="margin-top:.1rem">{b}</div></div>{ph("caret-right", 18, "var(--ink3)")}</div>' for i, a, b in fn)
  clubs = "".join(f'<div class="li">{club_logo(c, 2.6)}<div class="grow"><div class="lab trunc" style="font-weight:600">{c["name"]}</div><div class="cap">{c["town"]} · {L["from_"]} <span class="num">{c["price"]}</span>/h</div></div>{ph("caret-right", 18, "var(--ink3)")}</div>' for c in CLUBS[:3])
  body = (statusbar() +
    f'<div class="pad row" style="justify-content:space-between;margin-top:.35rem">{logo_compact()}<a class="btn sec" style="height:2.4rem;padding:0 .95rem;font-size:.875rem">Sign in</a></div>'
    f'<div class="pad" style="margin-top:1.6rem"><h1 style="margin:0;font-size:2.05rem;line-height:1.12;font-weight:600;letter-spacing:-.028em">Your game. Your court. Your time.</h1>'
    f'<p class="body muted" style="margin:.55rem 0 0;max-width:22rem">Discover courts, find players and connect with coaches across Lebanon. Free to browse; sign in to book.</p></div>'
    f'<div class="pad" style="margin-top:1.1rem"><div class="search">{ph("magnifying-glass", 20, "var(--ink3)")}<span>{L["search"]}</span></div></div>'
    f'<div style="margin-top:1.1rem" class="list">{rows}</div>'
    f'<div class="sec"><h2 class="h-sec">Clubs</h2><a>See all</a></div><div class="list">{clubs}</div>'
    + tabbar("home", L, signed_in=False))
  return f'<div class="app">{body}</div>'

def dates(L, sel=0, labels=None):
  days = labels or [("Sun", "13"), ("Mon", "14"), ("Tue", "15"), ("Wed", "16"), ("Thu", "17"), ("Fri", "18"), ("Sat", "19")]
  return '<div class="dates">' + "".join(f'<div class="d {"on" if i==sel else ""} {"today" if i==0 else ""}"><small>{X(L, d)}</small><b class="num">{n}</b><span class="tick"></span></div>' for i, (d, n) in enumerate(days)) + '</div>'

def club_card(L, c, rtl=False):
  icons = "".join(f'<span title="{SPORT_NAME[s]}" style="color:var(--ink2)">{sport(s, 16, label=SPORT_NAME[s])}</span>' for s in c["sports"])
  if c.get("full"):
    avail = f'<div class="row" style="gap:.5rem"><span class="pill">{ph("prohibit", 14)}{L["fully"]}</span><span class="cap">{L["next_at"].format(t=X(L, c["next_at"]))}</span></div>'
  else:
    tiles = "".join(f'<span class="slot"><b class="num">{t}</b><i class="num">{p}</i></span>' for t, p in c["slots"][:3])
    extra = c.get("more", 0) + max(0, len(c["slots"]) - 3)
    if extra: tiles += f'<span class="slot" style="border-style:solid;border-color:var(--line);background:var(--surface);min-width:3.2rem"><b style="color:var(--ink2)">{L["more"].format(n=extra)}</b><i>{X(L, "more")}</i></span>'
    avail = f'<div class="row" style="gap:.5rem;overflow:hidden">{tiles}</div>'
  return (f'<div class="card" style="margin:0 1.25rem .8rem;overflow:hidden"><div class="row" style="padding:.95rem 1rem .85rem;gap:.75rem;align-items:flex-start">{club_logo(c, 3)}'
          f'<div class="grow"><div class="lab" style="font-weight:600;font-size:.98rem;line-height:1.3">{c["name"]}</div><div class="cap" style="margin-top:.1rem">{X(L, c["town"])} · {c["km"].replace(" km", " " + X(L, "km"))}</div>'
          f'<div class="row" style="gap:.45rem;margin-top:.45rem">{icons}{"<span class=\'pill warn\' style=\'margin-inline-start:.2rem\'>" + L.get("demo", "Fictional demo club") + "</span>" if c.get("demo") else ""}</div></div>'
          f'<div class="col" style="align-items:flex-end;gap:.55rem">{ph("heart", 21, "var(--em)" if c["fav"] else "var(--ink3)", "fill" if c["fav"] else "regular")}<span class="cap" style="white-space:nowrap">{L["from_"]} <b class="num ltr" style="color:var(--ink);font-weight:600">{c["price"]}/h</b></span></div></div>'
          f'<div style="background:var(--surface2);border-top:1px solid var(--line);padding:.75rem 1rem">{avail}</div></div>')

def courts(L, rtl=False, variant=""):
  clubs = CLUBS if variant != "long" else [LONG_CLUB, CLUBS[2], CLUBS[3]]
  if variant == "loading":
    cards = "".join(f'<div class="card" style="margin:0 1.25rem .8rem;padding:1rem"><div class="row"><div class="sk" style="width:3rem;height:3rem;border-radius:12px"></div><div class="grow col" style="gap:.45rem"><div class="sk" style="height:.9rem;width:70%"></div><div class="sk" style="height:.7rem;width:40%"></div></div></div><div class="row" style="gap:.5rem;margin-top:1rem"><div class="sk" style="height:2.6rem;width:4.4rem"></div><div class="sk" style="height:2.6rem;width:4.4rem"></div><div class="sk" style="height:2.6rem;width:4.4rem"></div></div></div>' for _ in range(3))
    count = '<div class="sk" style="height:.8rem;width:9rem"></div>'
  elif variant == "error":
    cards = (f'<div class="card" style="margin:1rem 1.25rem;padding:1.6rem 1.2rem;text-align:center"><div style="display:flex;justify-content:center;color:var(--err)">{ph("wifi-slash", 34)}</div>'
             f'<div class="h-sec" style="margin-top:.7rem">Couldn\'t load clubs</div><p class="body muted" style="margin:.35rem 0 1rem">Check your connection and try again. Nothing was booked.</p><a class="btn sec" style="width:9rem;margin:0 auto">{ph("arrow-clockwise", 18)}Try again</a></div>')
    count = ""
  else:
    cards = "".join(club_card(L, c, rtl) for c in clubs)
    count = f'<span class="cap" style="font-weight:500">{L["clubs_on"].format(n=len(clubs), d=X(L, "Sun 13 Dec"))}</span>'
  body = (statusbar() +
    f'<div class="pad row" style="justify-content:space-between;margin-top:.5rem"><h1 class="h-title">{L["courts_title"]}</h1>'
    f'<div class="row" style="gap:.5rem"><span class="iconbtn">{ph("magnifying-glass", 21)}</span><span class="iconbtn">{ph("sliders-horizontal", 21)}</span></div></div>'
    f'<div class="pad row" style="margin-top:.55rem;justify-content:space-between"><span class="lab">{X(L, "December")} <span class="cap" style="font-weight:400">· {L.get("ahead", "book up to 14 days ahead")}</span></span><span class="row" style="gap:.3rem;font-size:.85rem;font-weight:500">{ph("map-pin", 15, "var(--red)", "fill")}{L["area"]}</span></div>'
    f'<div style="margin-top:.6rem">{dates(L)}</div>'
    f'<div style="margin-top:.9rem" class="chips"><span class="chip on">{L["all"]}</span><span class="chip">{sport("padel", 16)}{X(L, "Padel")}</span><span class="chip">{sport("tennis", 16)}{X(L, "Tennis")}</span><span class="chip">{sport("squash", 16)}{X(L, "Squash")}</span></div>'
    f'<div class="pad row" style="justify-content:space-between;margin:1rem 0 .7rem">{count}<div class="seg" style="width:9.5rem"><span class="on">{ph("list-bullets", 15)}{L["list"]}</span><span>{ph("map-trifold", 15)}{L["map"]}</span></div></div>'
    + cards + tabbar("courts", L))
  return f'<div class="app">{body}</div>'

COURTS = [("padel", "Padel 1", "Padel", [("14:00", "$24", 1), ("15:30", "$24", 1), ("17:00", "$32", 0), ("18:30", "$32", 1), ("20:00", "$32", 1)]),
          ("padel", "Padel 2", "Padel", [("14:00", "$24", 0), ("15:30", "$24", 0), ("17:00", "$32", 1), ("18:30", "$32", 0), ("20:00", "$32", 1)]),
          ("tennis", "Tennis 1", "Tennis · clay", [("16:00", "$18", 1), ("17:30", "$22", 1), ("19:00", "$22", 0)]),
          ("squash", "Squash 1", "Squash", [("18:00", "$15", 0), ("19:30", "$15", 0)])]

def club_head(L, c, active="book", rtl=False):
  tabs = [("book", L["book_tab"]), ("games", L["games_tab"]), ("coaches", L["coaches_tab"]), ("info", L["info_tab"])]
  t = "".join(f'<span style="padding:.7rem 0 .65rem;font-size:.9rem;font-weight:{600 if k==active else 500};color:{"var(--ink)" if k==active else "var(--ink3)"};border-bottom:2px solid {"var(--em)" if k==active else "transparent"}">{v}</span>' for k, v in tabs)
  return (f'<div style="background:var(--surface);border-bottom:1px solid var(--line)">{statusbar()}'
          f'<div class="pad row" style="gap:.7rem;margin-top:.3rem"><span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("caret-right" if rtl else "caret-left", 20)}</span>{club_logo(c, 2.5)}'
          f'<div class="grow"><div class="lab trunc" style="font-weight:600;font-size:1rem">{c["name"]}</div><div class="cap">{X(L, c["town"])} · <span class="ltr">08:00–23:00</span></div></div>'
          f'<span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("heart", 21, "var(--em)", "fill")}</span></div>'
          f'<div class="pad row" style="gap:1.4rem;margin-top:.5rem">{t}</div></div>')

def club(L, rtl=False, variant=""):
  c = CLUBS[0]
  durs = "".join(f'<span class="chip {"on" if m==90 else ""} num">{L["minutes"].format(n=m)}</span>' for m in (60, 90, 120, 150, 180))
  rows = ""
  for s, name, kind, slots in COURTS:
    tiles = "".join(f'<span class="slot {"" if ok else "off"}" aria-label="{t} {"available" if ok else L["booked"]}"><b class="num">{t}</b><i class="num">{p if ok else L["booked"]}</i></span>' for t, p, ok in slots)
    rows += (f'<div class="card" style="margin:0 1.25rem .7rem;padding:.85rem 1rem"><div class="row" style="gap:.65rem"><span style="width:2.4rem;height:2.4rem;border-radius:.8rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{sport(s, 20, label=SPORT_NAME[s])}</span>'
             f'<div class="grow"><div class="lab" style="font-weight:600">{X(L, name)}</div><div class="cap">{X(L, kind)}</div></div></div>'
             f'<div class="row" style="gap:.45rem;flex-wrap:wrap;margin-top:.75rem">{tiles}</div></div>')
  body = (club_head(L, c, "book", rtl) +
    f'<div style="margin-top:.9rem">{dates(L)}</div>'
    f'<div class="pad" style="margin-top:.9rem"><div class="cap" style="font-weight:500;margin-bottom:.4rem">{L["duration"]}</div></div><div class="chips">{durs}</div>'
    f'<div class="pad" style="margin:.9rem 0 .7rem"><div class="row" style="gap:.5rem;padding:.6rem .8rem;border-radius:12px;background:var(--surface);border:1px solid var(--line)">{ph("info", 17, "var(--ink2)")}<span class="cap" style="color:var(--ink2)">{L["open_rules"]}</span></div></div>'
    + rows + tabbar("courts", L))
  return f'<div class="app">{body}</div>'

def club_info(L, rtl=False, variant=""):
  c = CLUBS[1] if variant != "nophoto" else dict(CLUBS[3])
  photo = variant != "nophoto"
  if photo:
    hero = ('<div style="height:12.5rem;position:relative;background:linear-gradient(160deg,#2F6F8F,#1D4E66);overflow:hidden">'
            '<svg viewBox="0 0 400 200" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%"><path d="M40 200 L120 60 H280 L360 200 Z" fill="#3C86A8"/><path d="M40 200 L120 60 H280 L360 200 Z M200 60 V200 M80 130 H320" stroke="#E8F2F7" stroke-width="3" fill="none"/><rect x="0" y="0" width="400" height="56" fill="#8EC1D8" opacity=".5"/></svg>'
            f'<span class="pill" style="position:absolute;bottom:.7rem;inset-inline-end:.8rem;background:rgba(255,255,255,.92)">{ph("images", 14)}1 / 4</span>'
            '<span style="position:absolute;top:.6rem;inset-inline-start:.8rem;font-size:.75rem;color:#fff;opacity:.85">Synthetic club photo</span></div>')
    head = (f'{statusbar()}{hero}<div style="background:var(--surface);border-bottom:1px solid var(--line);padding:0 1.25rem">'
            f'<div class="row" style="gap:.75rem;margin-top:-1.8rem;align-items:flex-end;position:relative;z-index:2">{club_logo(c, 3.6, "box-shadow:var(--sh2);border:2px solid #fff")}<div class="grow" style="padding-bottom:.1rem"></div></div>'
            f'<h1 class="h-title" style="margin-top:.6rem">{c["name"]}</h1><div class="cap" style="margin-top:.15rem">{c["town"]} · 08:00–23:00 · {L["from_"]} $15/h</div>'
            f'<div class="row" style="gap:1.4rem;margin-top:.6rem">' + "".join(f'<span style="padding:.7rem 0 .65rem;font-size:.9rem;font-weight:{600 if k=="info" else 500};color:{"var(--ink)" if k=="info" else "var(--ink3)"};border-bottom:2px solid {"var(--em)" if k=="info" else "transparent"}">{v}</span>' for k, v in [("book", "Book"), ("games", "Games"), ("coaches", "Coaches"), ("info", "Info")]) + '</div></div>')
  else:
    head = club_head(L, c, "info", rtl)
  fac = "".join(f'<span class="pill">{x}</span>' for x in ["Parking", "Changing rooms", "Floodlights", "Drinking water"])
  ob = [("Open", "08:00–23:00, every day"), ("Booking length", "1 h to 3 h, 30-min steps"), ("Book ahead", "up to 14 days"), ("Cancellation", "Free until 6 h before; later, the club decides")]
  body = (head +
    f'<div class="pad" style="margin-top:1.2rem"><h2 class="h-sec">About</h2><p class="body muted" style="margin:.35rem 0 0">A friendly club by the sea, with two padel courts and one tennis court.</p></div>'
    f'<div class="sec" style="margin-top:1.4rem"><h2 class="h-sec">Getting there</h2></div><div class="list"><div class="li">{ph("map-pin", 20, "var(--em)")}<div class="grow"><div class="lab">Main road, Batroun</div><div class="cap">Gate on the main road</div></div><span class="lab" style="color:var(--em)">Directions</span></div>'
    f'<div class="li">{ph("phone", 20, "var(--em)")}<div class="grow"><div class="lab num">+961 6 740 120</div><div class="cap">Call the desk</div></div></div></div>'
    f'<div class="sec" style="margin-top:1.4rem"><h2 class="h-sec">Facilities</h2></div><div class="pad row" style="gap:.45rem;flex-wrap:wrap">{fac}</div><div class="pad cap" style="margin-top:.5rem">No equipment rental.</div>'
    f'<div class="sec" style="margin-top:1.4rem"><h2 class="h-sec">Opening and booking</h2></div><div class="list">' + "".join(f'<div class="li" style="justify-content:space-between;align-items:flex-start"><span class="cap" style="font-size:.85rem">{a}</span><span class="lab" style="text-align:end;font-weight:500;max-width:60%">{b}</span></div>' for a, b in ob) + '</div>'
    + tabbar("courts", L))
  return f'<div class="app">{body}</div>'

def booking(L, rtl=False, variant=""):
  big = variant == "bigprice"
  c = CLUBS[0]
  # the active pricing contract (13 Dec): every pilot club is payment_mode at_desk, so booking_quote answers platform_fee 0
  # and total = court price, all paid at the club; the $1 platform fee applies only once online payment is activated
  p_court, p_tot = ("$1,250", "$1,250") if big else ("$45", "$45")
  rows = [(ph("calendar-blank", 19, "var(--ink2)"), L["date"], "Saturday 19 December"), (ph("clock", 19, "var(--ink2)"), L["time"], "20:00–21:30 · 90 min"),
          (sport("padel", 19, "var(--ink2)"), L["court"], "Padel 1 · Padel")]
  body = (statusbar() +
    f'<div class="pad row" style="gap:.7rem;margin-top:.3rem"><span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("caret-right" if rtl else "caret-left", 20)}</span><h1 class="h-sec grow" style="font-size:1.12rem">{L["review"]}</h1></div>'
    f'<div class="card" style="margin:1rem 1.25rem 0;padding:1rem"><div class="row" style="gap:.75rem">{club_logo(c, 3)}<div class="grow"><div class="lab" style="font-weight:600;font-size:1rem">{c["name"]}</div><div class="cap">{X(L, c["town"])}</div></div></div>'
    + "".join(f'<div class="row" style="gap:.75rem;padding:.8rem 0 .1rem;border-top:1px solid var(--line);margin-top:.8rem">{i}<span class="cap grow" style="font-size:.85rem">{a}</span><span class="lab num" style="text-align:end">{X(L, b)}</span></div>' for i, a, b in rows) +
    '</div>'
    f'<div class="card" style="margin:.8rem 1.25rem 0;padding:1rem"><div class="row" style="justify-content:space-between"><span class="body muted">{L["court_price"]}</span><span class="body num ltr">{p_court}</span></div>'
    f'<div class="row" style="justify-content:space-between;margin-top:.45rem"><span class="body muted">{L["service"]}</span><span class="body">{L["fee_none"]}</span></div>'
    f'<div class="row" style="justify-content:space-between;margin-top:.75rem;padding-top:.75rem;border-top:1px solid var(--line)"><span class="lab" style="font-weight:600;font-size:1rem">{L["total"]}</span><span class="num ltr" style="font-size:1.35rem;font-weight:600;letter-spacing:-.015em">{p_tot}</span></div></div>'
    f'<div class="list" style="margin-top:.8rem"><div class="li">{ph("coins", 20, "var(--em)")}<div class="grow"><div class="cap">{L["payment"]}</div><div class="lab">{L["pay_desk"]}</div></div></div>'
    f'<div class="li">{ph("calendar-x", 20, "var(--em)")}<div class="grow"><div class="cap">{L["cancel_by"]}</div><div class="lab num">{X(L, "Sat 19 Dec, 14:00")}</div></div></div></div>'
    f'<div style="position:fixed;left:0;right:0;bottom:0;z-index:5;background:var(--surface);border-top:1px solid var(--line);padding:.85rem 1.25rem 1.6rem">'
    f'<a class="btn pri num" style="width:100%">{L["confirm"]}</a><div class="cap" style="text-align:center;margin-top:.55rem">{L["terms"]}</div></div>')
  return f'<div class="app">{body}</div>'

def confirmed(L, rtl=False, variant=""):
  body = (statusbar() +
    f'<div class="pad" style="margin-top:1.6rem;text-align:center"><div style="width:4rem;height:4rem;margin:0 auto;border-radius:999px;background:var(--okbg);color:var(--ok);display:flex;align-items:center;justify-content:center">{ph("check-circle", 36, "currentColor", "fill")}</div>'
    f'<h1 class="h-title" style="margin-top:.9rem">You\'re booked</h1><p class="body muted" style="margin:.35rem 0 0">Booking confirmed by Cedars Sports Club. We\'ll remind you before free cancellation ends.</p></div>'
    f'<div style="margin-top:1.4rem">{ticket(L)}</div>'
    f'<div class="list" style="margin-top:1rem"><div class="li">{ph("users-three", 20, "var(--em)")}<div class="grow"><div class="lab">Open to players</div><div class="cap">Post this booking as a game so others can join</div></div>{ph("caret-right", 18, "var(--ink3)")}</div>'
    f'<div class="li">{ph("share-network", 20, "var(--em)")}<div class="grow"><div class="lab">Share booking</div><div class="cap">Send the details to your partners</div></div>{ph("caret-right", 18, "var(--ink3)")}</div>'
    f'<div class="li">{ph("calendar-x", 20, "var(--err)")}<div class="grow"><div class="lab" style="color:var(--err)">Cancel booking</div><div class="cap">Free until Sat 19 Dec, 14:00</div></div>{ph("caret-right", 18, "var(--ink3)")}</div></div>'
    + tabbar("bookings", L))
  return f'<div class="app">{body}</div>'

def my_bookings(L, rtl=False, variant=""):
  empty = variant == "empty"
  head = (statusbar() + f'<div class="pad row" style="justify-content:space-between;margin-top:.5rem"><h1 class="h-title">{L["bookings"]}</h1><a class="btn pri" style="height:2.4rem;padding:0 .9rem;font-size:.875rem">{ph("plus", 17)}{L["book"]}</a></div>'
          f'<div class="pad" style="margin-top:.9rem"><div class="seg"><span class="on">{L["upcoming"]}</span><span>{L["past"]}</span></div></div>'
          f'<div class="chips" style="margin-top:.8rem"><span class="chip on">{L["all"]}</span><span class="chip">{L["courts"]}</span><span class="chip">{L["games"]}</span></div>')
  if empty:
    content = (f'<div class="card" style="margin:1.2rem 1.25rem;padding:1.8rem 1.2rem;text-align:center"><div style="width:3.6rem;height:3.6rem;margin:0 auto;border-radius:1.1rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{ph("calendar-blank", 30)}</div>'
               f'<div class="h-sec" style="margin-top:.85rem">Nothing booked yet</div><p class="body muted" style="margin:.35rem 0 1.1rem">Your courts and games appear here, in date order.</p>'
               f'<a class="btn pri" style="width:12rem;margin:0 auto">{L["book"]}</a><a class="btn ghost" style="width:12rem;margin:.3rem auto 0">{L["find"]}</a></div>')
  else:
    later = [(("Tue", "22", "Dec"), "18:00–19:00", "Tennis 1", CLUBS[2], "$20", "tennis", "Court"), (("Thu", "24", "Dec"), "19:30–21:00", "Padel 2", CLUBS[1], "$40", "padel", "Game · you organise"),
             (("Sat", "26", "Dec"), "10:00–11:00", "Squash 1", CLUBS[0], "$15", "squash", "Court")]
    lr = "".join(f'<div class="li"><div class="col" style="align-items:center;width:2.8rem;padding:.25rem 0;border-radius:.8rem;background:var(--surface2);border:1px solid var(--line)"><span class="cap" style="font-size:.75rem;text-transform:uppercase;letter-spacing:.05em">{X(L, d[0])}</span><span class="num" style="font-weight:600;font-size:1.1rem;line-height:1.1">{d[1]}</span></div>'
                 f'<div class="grow"><div class="lab num" style="font-weight:600"><span class="ltr">{t}</span> · {X(L, ct)}</div><div class="cap trunc">{c["name"]}</div><div class="row" style="gap:.35rem;margin-top:.35rem"><span class="pill">{sport(s, 13)}{X(L, kind)}</span><span class="pill num ltr">{p}</span></div></div>{ph("caret-right", 18, "var(--ink3)")}</div>' for d, t, ct, c, p, s, kind in later)
    content = f'<div class="sec"><h2 class="h-sec">{L["next"]}</h2></div>{ticket(L)}<div class="sec"><h2 class="h-sec">{L["later"]}</h2></div><div class="list">{lr}</div>'
  return f'<div class="app">{head}{content}{tabbar("bookings", L)}</div>'

GAMES = [("tennis", "Thu 17 Dec · 18:00–19:30", "Tripoli Tennis Centre", (4, 6), ("Jad Daher", 1), 1, 4, "Organiser approves", False),
         ("padel", "Wed 16 Dec · 20:00–21:30", "Cedars Sports Club", (5, 7), ("Rania Khoury", 0), 2, 4, "Open to join", False),
         ("padel", "Fri 18 Dec · 19:00–20:30", "Batroun Padel & Tennis Club", (3, 5), ("You", 2), 3, 4, "Open to join", True)]

def spots(filled, total):
  return '<span class="row" style="gap:.2rem">' + "".join(f'<span style="width:.6rem;height:.6rem;border-radius:3px;background:{"var(--em)" if i < filled else "transparent"};border:1.5px solid {"var(--em)" if i < filled else "var(--line2)"}"></span>' for i in range(total)) + '</span>'

def games(L, rtl=False, variant=""):
  cards = ""
  for s, when, club_, lv, org, joined, total, mode, mine in GAMES:
    left = total - joined
    cards += (f'<div class="card" style="margin:0 1.25rem .75rem;padding:.95rem 1rem"><div class="row" style="gap:.75rem;align-items:flex-start">'
              f'<span style="width:2.7rem;height:2.7rem;border-radius:.9rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{sport(s, 23, label=SPORT_NAME[s])}</span>'
              f'<div class="grow"><div class="lab num" style="font-weight:600;font-size:.95rem">{when}</div><div class="cap trunc" style="margin-top:.1rem">{SPORT_NAME[s]} · {club_}</div>'
              f'<div class="row" style="gap:.4rem;margin-top:.5rem;flex-wrap:wrap"><span class="pill em">Levels {lv[0]}–{lv[1]}</span><span class="pill">{mode}</span>{"<span class=\'pill\'>Private · invited</span>" if mine else ""}</div></div></div>'
              f'<div class="row" style="margin-top:.8rem;padding-top:.75rem;border-top:1px solid var(--line);gap:.6rem">{avatar(org[0][:1] + (org[0].split()[-1][:1] if " " in org[0] else ""), 1.9, photo_bg(org[1]) if org[1] != 1 else None)}'
              f'<div class="grow"><div class="cap" style="color:var(--ink2)">{"You organise" if mine else "by " + org[0]}</div><div class="row" style="gap:.45rem;margin-top:.15rem">{spots(joined, total)}<span class="cap num" style="font-weight:500;color:{"var(--red)" if left==1 else "var(--ink2)"}">{"1 spot left" if left==1 else str(left)+" spots open"}</span></div></div>'
              f'{"<a class=\'btn sec\' style=\'height:2.3rem;padding:0 .9rem;font-size:.85rem\'>Manage</a>" if mine else "<a class=\'btn pri\' style=\'height:2.3rem;padding:0 1rem;font-size:.85rem\'>Join</a>"}</div></div>')
  body = (statusbar() + f'<div class="pad row" style="justify-content:space-between;margin-top:.5rem"><h1 class="h-title">Games</h1><a class="btn pri" style="height:2.4rem;padding:0 .9rem;font-size:.875rem">{ph("plus", 17)}Post a game</a></div>'
    f'<div class="pad" style="margin-top:.9rem"><div class="seg"><span class="on">Open games</span><span>My games</span></div></div>'
    f'<div class="chips" style="margin-top:.8rem"><span class="chip on">All sports</span><span class="chip">Any day</span><span class="chip">My level</span><span class="chip">{ph("map-pin", 15, "var(--red)", "fill")}North Lebanon</span></div>'
    f'<div style="height:.9rem"></div>{cards}' + tabbar("games", L))
  return f'<div class="app">{body}</div>'

def game_detail(L, rtl=False, variant=""):
  players = [("Jad Daher", "Organiser · level 5", 1, True), ("Rami Khoury", "Level 4", 0, False), ("Maya Saad", "Level 6", 2, False)]
  pl = "".join(f'<div class="li">{avatar(n.split()[0][0]+n.split()[1][0], 2.4, photo_bg(i) if ph_ else None)}<div class="grow"><div class="lab" style="font-weight:600">{n}</div><div class="cap">{r}</div></div></div>' for n, r, i, ph_ in [(a, b, c, d) for a, b, c, d in players])
  pl += f'<div class="li"><div class="av" style="width:2.4rem;height:2.4rem;background:var(--surface2);border:1.5px dashed var(--line2);color:var(--ink3)">{ph("plus", 16)}</div><div class="grow"><div class="lab" style="color:var(--ink2)">1 spot open</div><div class="cap">Levels 4–6 · the organiser approves requests</div></div></div>'
  body = (statusbar() + f'<div class="pad row" style="gap:.7rem;margin-top:.3rem"><span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("caret-left", 20)}</span><h1 class="h-sec grow" style="font-size:1.1rem">Tennis game</h1><span class="iconbtn" style="width:2.5rem;height:2.5rem" aria-label="Share">{ph("share-network", 19)}</span><span class="iconbtn" style="width:2.5rem;height:2.5rem" aria-label="Report this game">{ph("flag", 19)}</span></div>'
    f'<div class="card" style="margin:1rem 1.25rem 0;padding:1rem"><div class="row" style="gap:.75rem"><span style="width:3rem;height:3rem;border-radius:1rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{sport("tennis", 26)}</span>'
    f'<div class="grow"><div class="num" style="font-weight:600;font-size:1.12rem;letter-spacing:-.01em">Thu 17 Dec · 18:00–19:30</div><div class="cap">Tennis 1 · Tripoli Tennis Centre</div></div></div>'
    f'<div class="row" style="gap:.4rem;margin-top:.8rem;flex-wrap:wrap"><span class="pill em">Levels 4–6</span><span class="pill">Organiser approves</span><span class="pill">Public</span></div></div>'
    f'<div class="sec"><h2 class="h-sec">Players · 3 of 4</h2></div><div class="list">{pl}</div>'
    f'<div class="pad" style="margin-top:1.1rem"><a class="btn pri" style="width:100%">Ask to join</a><a class="btn ghost" style="width:100%;margin-top:.25rem">{ph("chat-circle", 18)}Game chat</a></div>'
    f'<div class="list" style="margin-top:.9rem"><div class="li">{ph("flag", 20, "var(--ink2)")}<div class="grow"><div class="lab">Report this game</div><div class="cap">Spam, abuse, inappropriate content or a threat</div></div>{ph("caret-right", 18, "var(--ink3)")}</div></div>' + tabbar("games", L))
  return f'<div class="app">{body}</div>'

COACHES = [("Ali Fares", "AF", ["padel"], "All levels", "Cedars Sports Club", "$35", 0), ("Nour Aoun", "NA", ["tennis"], "Beginners, juniors", "Tripoli Tennis Centre", "$30", None),
           ("Rami Khoury", "RK", ["padel", "tennis"], "Levels 3–7", "Batroun Padel & Tennis Club", "$40", 2)]
def coaches(L, rtl=False, variant=""):
  rows = "".join(f'<div class="li" style="padding:.95rem 1rem">{avatar(i, 3.1, photo_bg(p) if p is not None else None)}<div class="grow"><div class="lab" style="font-weight:600;font-size:.95rem">{n}</div>'
                 f'<div class="row" style="gap:.35rem;margin-top:.2rem;color:var(--ink2)">{"".join(sport(s, 15) for s in sp)}<span class="cap">{", ".join(SPORT_NAME[s] for s in sp)} · {lv}</span></div><div class="cap trunc" style="margin-top:.15rem">{club_}</div></div>'
                 f'<div class="col" style="align-items:flex-end"><span class="num" style="font-weight:600">{pr}</span><span class="cap">per hour</span></div></div>' for n, i, sp, lv, club_, pr, p in COACHES)
  body = (statusbar() + f'<div class="pad row" style="gap:.7rem;margin-top:.3rem"><span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("caret-left", 20)}</span><h1 class="h-title grow">Coaches</h1></div>'
    f'<div class="chips" style="margin-top:.9rem"><span class="chip on">All sports</span><span class="chip">{sport("padel", 16)}Padel</span><span class="chip">{sport("tennis", 16)}Tennis</span><span class="chip">{ph("map-pin", 15, "var(--red)", "fill")}North Lebanon</span></div>'
    f'<div style="height:.9rem"></div><div class="list">{rows}</div>'
    f'<div class="pad row" style="gap:.5rem;margin-top:.9rem;align-items:flex-start">{ph("info", 17, "var(--ink3)")}<span class="cap">Coaches arrange sessions with you directly, usually on WhatsApp. Court booking is separate; MatchSlot takes no payment for coaching.</span></div>'
    + tabbar("home", L))
  return f'<div class="app">{body}</div>'

def coach_profile(L, rtl=False, variant=""):
  wk = [("Mon", "14", "17–21"), ("Tue", "15", "17–21"), ("Wed", "16", "17–21"), ("Thu", "17", "17–21"), ("Fri", "18", "17–21"), ("Sat", "19", None), ("Sun", "20", None)]
  days = "".join(f'<div class="col" style="flex:1;align-items:center;gap:.15rem;padding:.55rem 0;border-radius:.8rem;background:{"var(--emt)" if t else "var(--surface2)"};border:1px solid {"var(--emt2)" if t else "var(--line)"}"><span class="cap" style="font-size:.75rem;text-transform:uppercase;letter-spacing:.04em">{d}</span><span class="num" style="font-weight:600">{n}</span><span class="num" style="font-size:.75rem;color:{"var(--emi)" if t else "var(--dis)"}">{t or "—"}</span></div>' for d, n, t in wk)
  body = (statusbar() + f'<div class="pad row" style="gap:.7rem;margin-top:.3rem"><span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("caret-left", 20)}</span><span class="grow"></span></div>'
    f'<div class="pad row" style="gap:1rem;margin-top:.6rem">{avatar("AF", 5, photo_bg(0))}<div class="grow"><h1 class="h-title">Ali Fares</h1><div class="row" style="gap:.35rem;margin-top:.25rem;color:var(--ink2)">{sport("padel", 16)}<span class="cap">Padel · all levels</span></div>'
    f'<div class="num" style="margin-top:.35rem;font-weight:600;font-size:1.05rem">$35 <span class="cap" style="font-weight:400">per hour</span></div></div></div>'
    f'<p class="body muted pad" style="margin:1rem 0 0">Former national padel player. Technique, positioning and match play for all levels, in Arabic, English or French.</p>'
    f'<div class="pad row" style="gap:.4rem;margin-top:.75rem;flex-wrap:wrap"><span class="pill em">{ph("storefront", 13)}Cedars Sports Club</span><span class="pill">{ph("storefront", 13)}Batroun Padel &amp; Tennis Club</span></div>'
    f'<div class="sec"><h2 class="h-sec">Next 7 days at Cedars</h2></div><div class="pad row" style="gap:.35rem">{days}</div>'
    f'<div class="pad row" style="gap:.5rem;margin-top:.8rem;align-items:flex-start">{ph("info", 17, "var(--ink3)")}<span class="cap">Times the coach says they are free. You arrange the session directly with the coach; court booking is separate.</span></div>'
    f'<div class="list" style="margin-top:.9rem"><div class="li">{ph("flag", 20, "var(--ink2)")}<div class="grow"><div class="lab">Report this coach</div><div class="cap">Spam, abuse, inappropriate content or a threat</div></div>{ph("caret-right", 18, "var(--ink3)")}</div></div>'
    f'<div style="position:fixed;z-index:4;left:0;right:0;bottom:4.55rem;padding:.75rem 1.25rem;background:linear-gradient(180deg,rgba(240,243,242,0),var(--bg) 35%)"><a class="btn wa" style="width:100%">{ph("whatsapp-logo", 21, "currentColor", "fill")}Message on WhatsApp</a></div>'
    + tabbar("home", L))
  return f'<div class="app">{body}</div>'

def profile(L, rtl=False, variant=""):
  nophoto = not kit.PLAYER_PHOTOS
  name = "Alexandra Khoury-Haddad" if variant == "long" else "Lara Haddad"
  av = avatar("LH" if not variant == "long" else "AK", 5.2, None if nophoto else photo_bg(2))
  sec = lambda title, items: f'<div class="sec" style="margin-top:1.5rem"><h2 class="h-sec">{title}</h2></div><div class="list">' + "".join(f'<div class="li">{ph(i, 20, "var(--ink2)")}<div class="grow"><div class="lab">{a}</div>{f"<div class=\'cap\'>{b}</div>" if b else ""}</div>{ph("caret-right", 18, "var(--ink3)")}</div>' for i, a, b in items) + '</div>'
  body = (statusbar() + f'<div class="pad row" style="justify-content:space-between;margin-top:.5rem"><h1 class="h-title">Profile</h1></div>'
    f'<div class="pad row" style="gap:1rem;margin-top:1rem"><div style="position:relative">{av}<span style="position:absolute;bottom:0;inset-inline-end:0;width:1.8rem;height:1.8rem;border-radius:999px;background:var(--em);color:#fff;display:flex;align-items:center;justify-content:center;border:2px solid var(--bg)">{ph("camera", 14)}</span></div>'
    f'<div class="grow"><div class="h-sec" style="font-size:1.25rem;line-height:1.25">{name}</div><div class="cap" style="margin-top:.2rem">Batroun · member since November</div><a class="lab" style="color:var(--em);display:inline-block;margin-top:.45rem">Edit profile</a></div></div>'
    f'<div class="pad row" style="gap:.6rem;margin-top:1.2rem">' + "".join(f'<div class="card" style="flex:1;padding:.85rem .9rem"><div class="row" style="gap:.5rem;color:var(--em)">{sport(s, 20)}<span class="lab" style="color:var(--ink);font-weight:600">{SPORT_NAME[s]}</span></div><div class="row" style="margin-top:.5rem;gap:.4rem;align-items:baseline"><span class="num" style="font-size:1.5rem;font-weight:600;letter-spacing:-.02em">{lv}</span><span class="cap">{t}</span></div></div>' for s, lv, t in [("padel", "5", "Intermediate"), ("tennis", "3", "Improver")]) + '</div>'
    + f'<div class="pad row" style="justify-content:space-between;margin-top:.7rem"><a class="lab row" style="gap:.3rem;color:var(--em)">{ph("plus", 15)}Add a sport</a><a class="lab" style="color:var(--em)">Find your playing level</a></div>'
    + sec("Account", [("user", "Name and photo", "Add a photo" if nophoto else None), ("envelope-simple", "Signed in as", "lara@example.test"), ("phone", "Contact phone", "+961 70 ··· 002"), ("map-pin", "Where you usually play", "Batroun, Byblos")])
    + sec("Notifications and privacy", [("bell", "Notifications", "Bookings, games and messages"), ("prohibit", "Blocked players", "None"), ("lock-key", "Privacy and data", None)])
    + f'<div class="pad" style="margin-top:1.2rem"><a class="btn sec" style="width:100%">{ph("sign-out", 18)}Sign out</a></div>' + tabbar("profile", L))
  return f'<div class="app">{body}</div>'

NOTES = [("Today", [("calendar-check", "Booking confirmed", "Padel 1 at Cedars Sports Club, Sat 19 Dec 20:00", "2 h", True),
                    ("user-plus", "Jad wants to join your game", "Padel · Wed 16 Dec 20:00 · open the game to answer", "5 h", True)]),
         ("Earlier", [("clock", "Free cancellation ends at 14:00", "Sat 19 Dec · Padel 1", "Yesterday", False),
                      ("chat-circle", "New message in your padel game", "Omar: I can bring balls", "2 days", False),
                      ("calendar-x", "Booking cancelled by the club", "Tennis 1, Fri 11 Dec · not charged", "4 days", False)])]
def notifications(L, rtl=False, variant=""):
  if variant == "empty":
    content = (f'<div class="card" style="margin:1.2rem 1.25rem;padding:1.8rem 1.2rem;text-align:center"><div style="width:3.6rem;height:3.6rem;margin:0 auto;border-radius:1.1rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{ph("bell", 30)}</div>'
               f'<div class="h-sec" style="margin-top:.85rem">No notifications</div><p class="body muted" style="margin:.35rem 0 0">Booking changes, game requests and reminders will appear here.</p></div>')
  else:
    content = ""
    for g, items in NOTES:
      content += f'<div class="sec" style="margin-top:1.3rem"><h2 class="cap" style="margin:0;font-weight:600;text-transform:uppercase;letter-spacing:.06em">{g}</h2></div><div class="list">'
      for icon, t, d, w, new in items:
        tone = "var(--err)" if icon == "calendar-x" else "var(--em)"
        content += (f'<div class="li" style="align-items:flex-start;{"background:linear-gradient(90deg,rgba(6,61,48,.035),transparent)" if new else ""}"><span style="width:2.4rem;height:2.4rem;border-radius:.8rem;background:{"var(--errbg)" if icon=="calendar-x" else "var(--emt)"};color:{tone};display:flex;align-items:center;justify-content:center;flex:none">{ph(icon, 19)}</span>'
                    f'<div class="grow"><div class="row" style="gap:.5rem;justify-content:space-between"><span class="lab" style="font-weight:{600 if new else 500}">{t}</span><span class="cap" style="white-space:nowrap">{w}</span></div><div class="cap" style="margin-top:.15rem;color:var(--ink2)">{d}</div></div>'
                    f'<div class="col" style="align-items:center;gap:.55rem">{"<span class=\'dot\' aria-label=\'unread\'></span>" if new else "<span style=\'height:.5rem\'></span>"}<span aria-label="Dismiss" style="color:var(--ink3)">{ph("x", 15)}</span></div></div>')
      content += '</div>'
  body = (statusbar() + f'<div class="pad row" style="gap:.7rem;margin-top:.3rem"><span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("caret-left", 20)}</span><h1 class="h-title grow">Notifications</h1>{"" if variant=="empty" else "<a class=\'lab\' style=\'color:var(--em)\'>Clear all</a>"}</div>'
          + content + tabbar("home", L))
  return f'<div class="app">{body}</div>'

CHATS = [("padel", "Padel · Wed 16 Dec, 20:00", "Omar: I can bring balls", "18:42", 2), ("tennis", "Tennis · Thu 17 Dec, 18:00", "Jad: See you at 6", "Yesterday", 0),
         ("padel", "Padel · Sat 12 Dec, 19:00", "You: Thanks all, good game", "Sat", 0)]
def messages(L, rtl=False, variant=""):
  rows = "".join(f'<div class="li" style="padding:.95rem 1rem"><span style="width:2.9rem;height:2.9rem;border-radius:1rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{sport(s, 23)}</span>'
                 f'<div class="grow"><div class="row" style="justify-content:space-between;gap:.5rem"><span class="lab trunc" style="font-weight:{600 if u else 500}">{t}</span><span class="cap num" style="white-space:nowrap;{"color:var(--red);font-weight:600" if u else ""}">{w}</span></div>'
                 f'<div class="row" style="justify-content:space-between;gap:.5rem;margin-top:.2rem"><span class="cap trunc" style="color:{"var(--ink)" if u else "var(--ink3)"}">{m}</span>{f"<span class=\'num\' style=\'min-width:1.3rem;height:1.3rem;padding:0 .35rem;border-radius:999px;background:var(--red);color:#fff;font-size:.75rem;font-weight:600;display:flex;align-items:center;justify-content:center\'>{u}</span>" if u else ""}</div></div></div>' for s, t, m, w, u in CHATS)
  body = (statusbar() + f'<div class="pad row" style="gap:.7rem;margin-top:.3rem"><span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("caret-left", 20)}</span><h1 class="h-title grow">Messages</h1></div>'
          f'<div style="height:1rem"></div><div class="list">{rows}</div><div class="pad cap" style="margin-top:.8rem">Each game has its own chat for its players. Notifications are separate.</div>' + tabbar("home", L))
  return f'<div class="app">{body}</div>'

def chat(L, rtl=False, variant=""):
  kb = variant == "keyboard"
  msgs = [("Omar Saad", "Who's bringing balls on Wednesday?", "18:30", False), ("You", "I have two new tubes 👍", "18:35", True), ("Omar Saad", "Great. I can bring balls next time.", "18:42", False),
          ("Rania Khoury", "Running 5 minutes late, start without me", "18:44", False)]
  if variant == "arcontent":   # an English interface showing what players type in Arabic (isolated, right-to-left inside its bubble)
    msgs = msgs + [("Rania Khoury", "<span dir='rtl' lang='ar' style='unicode-bidi:isolate'>وصلت، الملعب رقم ٢</span>", "18:51", False)]
  bub = ""
  for who, txt, t, me in msgs:
    if me:
      bub += f'<div class="row" style="justify-content:flex-end;margin:.35rem 1.25rem"><div style="max-width:78%;background:var(--em);color:#fff;padding:.6rem .8rem;border-radius:1rem 1rem .3rem 1rem"><div class="body">{txt}</div><div class="num" style="font-size:.75rem;opacity:.75;text-align:end;margin-top:.15rem">{t}</div></div></div>'
    else:
      bub += f'<div class="row" style="align-items:flex-end;gap:.45rem;margin:.35rem 1.25rem">{avatar(who.split()[0][0]+who.split()[1][0], 1.8)}<div style="max-width:74%;background:var(--surface);border:1px solid var(--line);padding:.55rem .8rem;border-radius:1rem 1rem 1rem .3rem"><div class="cap" style="font-weight:600;color:var(--emi)">{who}</div><div class="body">{txt}</div><div class="num cap" style="font-size:.75rem;text-align:end">{t}</div></div></div>'
  comp_bottom = "18.2rem" if kb else "0"
  body = (f'<div style="background:var(--surface);border-bottom:1px solid var(--line)">{statusbar()}<div class="pad row" style="gap:.7rem;padding-bottom:.75rem;margin-top:.3rem"><span class="iconbtn" style="width:2.5rem;height:2.5rem">{ph("caret-left", 20)}</span>'
          f'<span style="width:2.5rem;height:2.5rem;border-radius:.85rem;background:var(--emt);color:var(--em);display:flex;align-items:center;justify-content:center">{sport("padel", 20)}</span>'
          f'<div class="grow"><div class="lab trunc" style="font-weight:600">Padel · Wed 16 Dec, 20:00</div><div class="cap">4 players · Cedars Sports Club</div></div>{ph("dots-three", 22, "var(--ink2)")}</div></div>'
          f'<div class="row" style="justify-content:center;margin:.9rem 0 .4rem"><span class="pill">Today</span></div>{bub}'
          f'<div style="position:fixed;z-index:5;left:0;right:0;bottom:{comp_bottom};background:var(--surface);border-top:1px solid var(--line);padding:.6rem 1rem {".6rem" if kb else "1.5rem"}" class="row">'
          f'<div class="grow" style="height:2.6rem;border-radius:var(--r-ctl);background:var(--surface2);border:1px solid var(--line);display:flex;align-items:center;padding:0 .9rem;color:var(--ink3);font-size:.94rem">{"Message" if not kb else "<span style=\'color:var(--ink)\'>See you there</span><span style=\'width:1.5px;height:1.1rem;background:var(--em);margin-inline-start:2px\'></span>"}</div>'
          f'<span style="width:2.6rem;height:2.6rem;border-radius:var(--r-ctl);background:{"var(--em)" if kb else "var(--sunken)"};color:{"#fff" if kb else "var(--dis)"};display:flex;align-items:center;justify-content:center">{ph("paper-plane-right", 19, "currentColor", "fill")}</span></div>'
          + (f'<div class="kbd">System keyboard (simulated): the composer stays above it</div>' if kb else ''))
  return f'<div class="app" style="padding-bottom:0">{body}</div>'

SCREENS = {
  "home-in": (home_in, "Home, signed in"), "home-out": (home_out, "Home, signed out"), "courts": (courts, "Court discovery"), "club": (club, "Club availability"),
  "club-info": (club_info, "Club information"), "booking": (booking, "Booking review"), "confirmed": (confirmed, "Booking confirmed"),
  "my-bookings": (my_bookings, "My bookings"), "games": (games, "Games"), "game": (game_detail, "Game detail"), "coaches": (coaches, "Coach directory"),
  "coach": (coach_profile, "Coach profile"), "profile": (profile, "Player profile"), "notifications": (notifications, "Notifications"),
  "messages": (messages, "Messages"), "chat": (chat, "Game chat"),
}
