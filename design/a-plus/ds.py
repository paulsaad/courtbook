# Design-system and icon boards (rendered into the PDF).
from kit import *

def lum(h):
  h = h.lstrip("#"); r, g, b = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
  f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
def cr(a, b):
  la, lb = sorted([lum(a), lum(b)], reverse=True); return (la + 0.05) / (lb + 0.05)

DSCSS = """.board{width:1440px;padding:56px 64px;background:#fff;box-sizing:border-box}
.board h1{font-size:34px;font-weight:600;letter-spacing:-.02em;margin:0}
.board h2{font-size:20px;font-weight:600;margin:40px 0 14px;letter-spacing:-.01em}
.grid{display:grid;gap:16px}
.sw{border:1px solid var(--line);border-radius:14px;overflow:hidden}
.sw .c{height:70px}
.sw .m{padding:10px 12px;font-size:12px;line-height:1.45}
.spec td{padding:7px 12px;border-bottom:1px solid var(--line);font-size:13px;vertical-align:top}
.spec th{padding:7px 12px;text-align:start;font-size:12px;color:var(--ink3);border-bottom:1px solid var(--line)}
"""

def design_system():
  sw = [("Emerald (primary)", T["em"], "#FFFFFF"), ("Emerald hover", T["em2"], "#FFFFFF"), ("Emerald tint", T["emTint"], T["emInk"]), ("Red accent", T["red"], "#FFFFFF"),
        ("Background", T["bg"], T["ink"]), ("Surface", T["surface"], T["ink"]), ("Surface 2", T["surface2"], T["ink"]), ("Sunken / disabled bg", T["sunken"], T["disabled"]),
        ("Text primary", T["ink"], "#FFFFFF"), ("Text secondary", T["ink2"], "#FFFFFF"), ("Text tertiary", T["ink3"], "#FFFFFF"), ("Hairline", T["line"], T["ink"]),
        ("Success", T["okBg"], T["okInk"]), ("Warning", T["warnBg"], T["warnInk"]), ("Error", T["errBg"], T["errInk"]), ("Border strong", T["line2"], T["ink"])]
  sws = "".join(f'<div class="sw"><div class="c" style="background:{c};display:flex;align-items:flex-end;padding:8px 10px;color:{fg};font-size:13px;font-weight:600">Aa</div><div class="m"><b style="font-weight:600">{n}</b><br><span class="num">{c}</span> · text {cr(c, fg):.1f}:1</div></div>' for n, c, fg in sw)
  checks = [("Primary text on background", T["ink"], T["bg"]), ("Secondary text on surface", T["ink2"], T["surface"]), ("Tertiary text on surface", T["ink3"], T["surface"]),
            ("Tertiary text on background", T["ink3"], T["bg"]), ("White on emerald (buttons)", "#FFFFFF", T["em"]), ("Emerald ink on emerald tint (chips, slots)", T["emInk"], T["emTint"]),
            ("White on red (badges)", "#FFFFFF", T["red"]), ("Error text on error bg", T["errInk"], T["errBg"]), ("Warning text on warning bg", T["warnInk"], T["warnBg"]),
            ("Card edge: hairline on background", T["line"], T["bg"])]
  ct = "".join(f'<tr><td>{n}</td><td class="num">{cr(a, b):.2f}:1</td><td>{"AA" if cr(a,b) >= 4.5 else ("non-text, with shadow" if "edge" in n else "large text only")}</td></tr>' for n, a, b in checks)
  types = [("Display", "1.72rem / 600 / -0.022em", "Good evening, Lara"), ("Title", "1.38rem / 600 / -0.018em", "Cedars Sports Club"), ("Section", "1.06rem / 600", "Your next booking"),
           ("Body", "0.94rem / 400 / 1.45", "A friendly club by the sea, with two padel courts."), ("Label", "0.875rem / 500", "Book a court"), ("Caption", "0.8rem / 400 (12.8 px; 12 px floor)", "Byblos · 4 km"),
           ("Numbers", "tabular figures, 600 for times and totals", "20:00–21:30 · $45")]
  ty = "".join(f'<tr><td style="width:120px;color:var(--ink3)">{n}</td><td style="width:280px" class="num">{s}</td><td style="font-size:{ {"Display":"27px","Title":"22px","Section":"17px","Body":"15px","Label":"14px","Caption":"13px","Numbers":"18px"}[n]};font-weight:{ {"Display":600,"Title":600,"Section":600,"Body":400,"Label":500,"Caption":400,"Numbers":600}[n]};{"letter-spacing:-.02em;" if n in ("Display","Title") else ""}{"color:var(--ink3);" if n=="Caption" else ""}" class="num">{x}</td></tr>' for n, s, x in types)
  comp = (f'<div class="grid" style="grid-template-columns:repeat(4,1fr);align-items:start">'
          f'<div class="card" style="padding:16px"><div class="cap" style="font-weight:600">Buttons (radius 14)</div><div class="col" style="gap:8px;margin-top:10px"><a class="btn pri">Primary</a><a class="btn sec">Secondary</a><a class="btn ghost">Text</a><a class="btn dan">Destructive</a><a class="btn dis">Disabled</a></div></div>'
          f'<div class="card" style="padding:16px"><div class="cap" style="font-weight:600">Chips (radius 10) and segments</div><div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><span class="chip on">Selected</span><span class="chip">Unselected</span><span class="chip" style="color:var(--dis);background:var(--sunken)">Disabled</span></div><div class="seg" style="margin-top:12px"><span class="on">Upcoming</span><span>Past and cancelled</span></div>'
          f'<div class="cap" style="font-weight:600;margin-top:14px">Badges and indicators</div><div class="row" style="gap:12px;margin-top:8px"><span class="iconbtn">{ph("bell", 22)}<span class="badge">3</span></span><span class="iconbtn">{ph("chat-circle", 22)}<span class="badge">12</span></span><span class="dot"></span><span class="pill em">Levels 4–6</span></div></div>'
          f'<div class="card" style="padding:16px"><div class="cap" style="font-weight:600">Time slots (radius 12)</div><div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><span class="slot"><b class="num">18:30</b><i class="num">$32</i></span><span class="slot sel"><b class="num">20:00</b><i class="num">$32</i></span><span class="slot off"><b class="num">17:00</b><i>Booked</i></span></div>'
          f'<div class="cap" style="font-weight:600;margin-top:14px">Date strip</div><div style="margin-top:8px">{dates_board()}</div></div>'
          f'<div class="card" style="padding:16px"><div class="cap" style="font-weight:600">States</div><div class="col" style="gap:8px;margin-top:10px"><span class="pill" style="background:var(--okbg);color:var(--ok);border-color:#BFE2CE">{ph("check-circle", 14)}Booked</span><span class="pill warn">{ph("warning", 14)}Payment due at the desk</span><span class="pill" style="background:var(--errbg);color:var(--err);border-color:#F3C7C2">{ph("x-circle", 14)}Couldn\'t book: the time was just taken</span>'
          f'<div class="sk" style="height:12px;width:80%"></div><div class="sk" style="height:12px;width:55%"></div></div></div></div>')
  spec = [("Font", "Inter (variable), 400 / 500 / 600; 700 only for the name MatchSlot beside the emblem and for badge numbers (standards v1.2). Arabic content typed by players and clubs: Noto Sans Arabic (app: system Arabic), inside the English left-to-right layout."),
          ("Minimum text size", "12 px for every piece of interface text (captions, tab labels, slot prices, ticket and date-strip labels); 11 px Bold only for numbers in badges (standards v1.2). Large text scales everything; meaning-carrying text wraps instead of truncating."),
          ("Weights rule", "600 only for titles, the one key number per card (time, total) and selected tabs; 500 for labels and buttons; 400 for everything else."),
          ("Spacing", "4-point scale: 4, 8, 12, 16, 20, 24, 32, 40. Page margin 20 (phone), 40 (desktop). Section gap 28. Card padding 16."),
          ("Radii", "Card 18 · button and input 14 · tile 16 · slot 12 · chip 10 · pill 7 · avatar round. One radius per role, never mixed in one component."),
          ("Elevation", "Cards: 1px hairline #E1E7E4 plus shadow 0 1 2 / 0 2 10 at 4–5 % — visible on the cool background (hairline alone is 1.1:1). Floating (ticket, sheets): 0 10 28 at 8 %."),
          ("Icons", "Phosphor 2.1 (MIT): regular 1.5-px-at-24 strokes inactive, fill for the selected tab; sizes 16 / 20 / 22 / 25. Sports: in-house set on the same 256 grid and stroke."),
          ("Selection", "Emerald fill (dates, primary), emerald tint + emerald ink (chips, filters), never black. Active tab: filled emerald icon and emerald label, no red bar. Red is reserved: unread badges, slogan dots, today marker, last spot, destructive."),
          ("Unread", "Red numeric badge (white 2-px ring) on the bell and chat icons and in the inbox; red 8-px dot on unread notification rows."),
          ("Empty / loading / error", "Empty: tinted icon tile, one sentence, one or two actions. Loading: skeleton blocks in the final layout. Error: what happened, that nothing changed, and Try again."),
          ("Brand", "Canonical emblem (unaltered) + MatchSlot in text (Inter Bold) + the official slogan FIND • BOOK • PLAY with #FF0000 separators. Phone Home and website header: emblem 64 px, name 24 px, slogan 12 px at 0.18 em. Full approved logo stays on sign-in, email code, age screens, splash and stores."),
          ("Limited amendment to standards v1.2 (for approval)", "1 Background #F7F8F5 → #F0F3F2. 2 Card edge: hairline + soft shadow (v1.2: lines for dividers only). 3 Notification red #CC0000 → #D9252A for badges, unread dots and urgency text (white on it 4.9:1; red text only on white surfaces); #FF0000 kept for slogan separators and brand graphics. 4 Active navigation: filled emerald icon, no red indicator bar (v1.2 listed the red tab-bar indicator). 5 Headings 600 instead of Bold (the name MatchSlot stays Bold). 6 Header identity sizes: emblem 100 → 64 and name 30 → 24 on the phone Home; desktop emblem 78 → 64. Unchanged: the slogan text, size (12) and separators, the emblem artwork, the full logo screens, every colour role not listed.")]
  sp = "".join(f'<tr><td style="width:200px;font-weight:600">{a}</td><td>{b}</td></tr>' for a, b in spec)
  return (f'<div class="board"><div class="row" style="justify-content:space-between"><div><div class="cap" style="font-weight:600;text-transform:uppercase;letter-spacing:.08em">MatchSlot 0.9.0 · Direction A+</div><h1>Shared visual system (website and app)</h1></div>{logo_compact()}</div>'
          f'<h2>Colour</h2><div class="grid" style="grid-template-columns:repeat(8,1fr)">{sws}</div>'
          f'<h2>Rules</h2><table class="spec" style="width:100%;border-collapse:collapse">{sp}</table>'
          f'<div class="grid" style="grid-template-columns:1.25fr 1fr;gap:32px"><div><h2>Type</h2><table class="spec" style="width:100%;border-collapse:collapse">{ty}</table></div><div><h2>Contrast (WCAG 2.1)</h2><table class="spec" style="width:100%;border-collapse:collapse"><tr><th>Pair</th><th>Ratio</th><th>Use</th></tr>{ct}</table></div></div>'
          f'<h2>Components</h2>{comp}</div>')

def dates_board():
  return '<div class="dates" style="padding:0;gap:4px">' + "".join(f'<div class="d {"on" if i==1 else ""} {"today" if i==0 else ""}" style="width:auto"><small>{d}</small><b class="num" style="width:2.3rem;height:2.3rem">{n}</b><span class="tick"></span></div>' for i, (d, n) in enumerate([("Sun", "13"), ("Mon", "14"), ("Tue", "15"), ("Wed", "16")])) + '</div>'

UIICONS = [("Home", "house", True), ("Courts", "court-basketball", True), ("Games", "users-three", True), ("Bookings", "calendar-blank", True), ("Profile", "user-circle", True),
           ("Notifications", "bell", True), ("Messages", "chat-circle", True), ("Search", "magnifying-glass", False), ("Filters", "sliders-horizontal", False), ("Favourite", "heart", True),
           ("Location", "map-pin", True), ("Map", "map-trifold", False), ("List", "list-bullets", False), ("Settings", "gear", False), ("Calendar", "calendar-dots", False),
           ("Book", "calendar-check", False), ("Cancel booking", "calendar-x", False), ("Coach", "chalkboard-teacher", False), ("WhatsApp", "whatsapp-logo", False), ("Report", "flag", False),
           ("Moderation", "shield-warning", False), ("Block player", "prohibit", False), ("Back", "caret-left", False), ("Forward", "caret-right", False), ("Share", "share-network", False),
           ("Time", "clock", False), ("Payment", "coins", False), ("Photo", "camera", False), ("Add", "plus", False), ("Send", "paper-plane-right", True)]

def icons_board():
  cells = "".join(f'<div class="col" style="align-items:center;gap:8px;padding:14px 6px;border:1px solid var(--line);border-radius:14px"><div class="row" style="gap:10px;color:var(--ink)">{ph(i, 28)}{ph(i, 28, "var(--em)", "fill") if f else ""}</div><span class="cap" style="text-align:center">{n}</span><span class="cap num" style="font-size:11px;color:var(--ink3)">{i}</span></div>' for n, i, f in UIICONS)
  sizes = [32, 24, 20, 16]
  srows = "".join(f'<tr><td style="font-weight:600">{SPORT_NAME[k]}</td>' + "".join(f'<td style="color:var(--em)">{sport(k, z)}</td>' for z in sizes) + f'<td style="color:var(--ink)">{sport(k, 24)}</td><td><span class="chip" style="height:30px">{sport(k, 16)}{SPORT_NAME[k]}</span></td><td class="cap">aria-label="{SPORT_NAME[k]}"</td></tr>' for k in SPORTS)
  notes = [("Licence", "Phosphor Icons 2.1, MIT. In-house sports set: MatchSlot's own, drawn for 0.9.0."),
           ("Bundle", "Website: import only the icons used (@phosphor-icons/react, tree-shaken; about 30 icons × 2 weights, a few KB). App: phosphor-react-native per icon, same names. Sports: one small component, both platforms."),
           ("Accessibility", "Decorative icons hidden from screen readers; the control carries the label. A sport shown alone carries its name (aria-label / accessibilityLabel). Never colour alone: selected tabs change shape (fill) and weight."),
           ("Compatibility", "Same SVG paths on web (inline SVG) and app (react-native-svg). MatchSlot is English-only and stays left-to-right on Arabic-language phones, so no icon is mirrored."),
           ("Navigation", "Five tabs unchanged: Home, Courts, Games, Bookings, Profile (signed out: Home, Courts, Games, Sign in). Outline when inactive; filled emerald icon and emerald label when selected; no red bar.")]
  nt = "".join(f'<tr><td style="width:180px;font-weight:600">{a}</td><td>{b}</td></tr>' for a, b in notes)
  return (f'<div class="board"><div class="cap" style="font-weight:600;text-transform:uppercase;letter-spacing:.08em">MatchSlot 0.9.0 · Direction A+</div><h1>Icon system: Phosphor for the interface, in-house equipment icons for sports</h1>'
          f'<h2>Interface (regular, and fill where it marks a selected state)</h2><div class="grid" style="grid-template-columns:repeat(10,1fr)">{cells}</div>'
          f'<h2>Sports, on Phosphor\'s grid and stroke (distinguishable down to 16 px)</h2><table class="spec" style="border-collapse:collapse"><tr><th>Sport</th><th>32</th><th>24</th><th>20</th><th>16</th><th>On text</th><th>In a chip</th><th>Label</th></tr>{srows}</table>'
          f'<h2>Review</h2><table class="spec" style="width:100%;border-collapse:collapse">{nt}</table></div>')
